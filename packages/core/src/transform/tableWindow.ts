// The residual pass's row window (CS-56; the overall plan for Cesium IR,
// decision 7): how a table-driven function reaches a vertex shader as a
// fixed program over per-draw data, with no search per vertex.
//
// A draw stores, per search, its center's row and the `window` rows either
// side. For each of those 2 · window + 1 slots, the rest of the function is
// evaluated with that slot's row: its table reads are per-draw constants
// (center values, with no change at the vertex), and the residual rules read
// the center values of what follows them as for any other branch. A vertex
// picks its slot by comparing its key with the slots' first keys, which
// `math/lt` does by the residual rule: the key's change against the center's
// distance to the breakpoint, in float64 on the CPU. The crossing term of a
// slot other than the center's, v_i(c) - v_ic(c), is the select's center
// difference, also from float64.
//
// The lowered program is the original one, pointwise, in float64: at any
// point the search finds that point's own row, which is the middle slot, and
// the comparisons pick it. It differs only in what the residual pass makes
// of it: `cesium/search` and the table reads that follow it are frozen at
// the draw's center (`frozen`).
//
// The window has to cover the draw: a vertex whose key lies past the outer
// slots' rows reads the outer slot's row, extended (`tableWindow` is the
// rule for choosing it). The window is part of the compiled program's shape;
// the row count isn't.
//
// The other reach is "all": a slot per row, addressed from row 0, so a draw
// of any size is covered. The table's values are then per-view uniforms,
// and each draw stores the center values the rules read per row, as an
// unrolled program would: the row count is part of the shape.

import { Builder } from "../ir/builder.ts";
import { evaluate as cirEvaluate } from "../ir/evaluate.ts";
import { searchRows } from "../ir/tableOps.ts";
import type { Id, Program } from "../ir/types.ts";
import { columnRows, type TableValues } from "./evaluate.ts";
import { opOf } from "./program.ts";

/** The program reads a table. */
export const readsTables = (p: Program): boolean =>
  p.eqns.some((e) => e.op === "cesium/search");

/**
 * Equation `id` is frozen at a draw's center by the row window: a search,
 * or a table read whose row is one. The residual pass gives it no change.
 */
export function frozen(p: Program, id: Id): boolean {
  const op = p.eqns[id]!.op;
  return op === "cesium/search" || op === "cesium/tableGet";
}

/**
 * The rows either side of the center's that a draw reaching `radius` from
 * its center along the search key can need. A draw whose key ranges over
 * [k - radius, k + radius] reads rows search(k - radius) to
 * search(k + radius). Going up from search(k) it crosses the rows that
 * start in (k, k + radius], and k may sit just below a row's start, so the
 * rule is the most rows that start within any span of `radius` beginning
 * at a row's start, both ends included: at most one more than a draw can
 * need, never fewer. Going down is the same count. Never more than the
 * table's other rows.
 */
export function tableWindow(rows: ArrayLike<number>, radius: number): number {
  if (!(radius > 0) || rows.length < 2) {
    return 0;
  }
  let most = 0;
  for (let i = 0; i < rows.length; i++) {
    most = Math.max(most, searchRows(rows, rows[i]! + radius) - i + 1);
  }
  return Math.min(most, rows.length - 1);
}

/**
 * How a compiled program reaches a table's rows: `window` rows either side
 * of a draw's center row (a number), or every row of the table, addressed
 * from the first ("all", with each searched column's row count).
 */
export type RowReach = number | { readonly all: (column: string) => number };

/**
 * `program` (scalarized) with each search written out over the rows it can
 * reach. With a window, the rows are the `window` either side of the draw
 * center's, frozen per draw. With "all", each row is a slot of its own,
 * addressed from row 0: the table's values are per-view uniforms and a
 * draw of any size is covered, at a cost that grows with the row count
 * (the row count is then part of the shape). Refuses a table read whose
 * row isn't a search (a row chosen by a branch, say).
 */
export function lowerTableWindow(program: Program, reach: RowReach): Program {
  const window = typeof reach === "number" ? reach : 0;
  if (!Number.isInteger(window) || window < 0) {
    throw new RangeError(
      `a row window is a whole number of rows, not ${window}`,
    );
  }
  for (const e of program.eqns) {
    if (
      e.op === "cesium/tableGet" &&
      program.eqns[e.args[1]!]!.op !== "cesium/search"
    ) {
      throw new Error(
        "a table read's row has to be a search's (plus a constant) for the row window",
      );
    }
  }
  let p = program;
  // One search at a time, first to last; each pass leaves the later ones
  // (and copies of them, in each slot) for the next. A search keeps no id
  // from one program to the next, so the lowered ones are known by their
  // text, which a search and its copies share.
  const done = new Set<string>();
  for (;;) {
    const search = nextSearch(p, done);
    if (search < 0) {
      return p;
    }
    done.add(key(p, search));
    p = lowerOne(p, search, reach);
  }
}

/** The first search of `p` not lowered yet; a search of a constant key is "all"'s first row, with nothing to lower. */
function nextSearch(p: Program, done: ReadonlySet<string>): Id {
  return p.eqns.findIndex(
    (e, id) =>
      e.op === "cesium/search" &&
      p.eqns[e.args[1]!]!.op !== "const" &&
      !done.has(key(p, id)),
  );
}

/** A search's text: its column and its key's equation, written out. */
const key = (p: Program, id: Id): string => {
  const e = p.eqns[id]!;
  return `${p.inputs[p.eqns[e.args[0]!]!.index!]!.name}|${describeArgs(p, e.args[1]!)}`;
};
// A key's equation, written out, so a search and its copies compare equal.
function describeArgs(p: Program, id: Id): string {
  const e = p.eqns[id]!;
  if (e.op === "input") {
    return `in:${p.inputs[e.index!]!.name}`;
  }
  if (e.op === "const" || e.op === "literal") {
    return `${e.op}:${String(e.value)}:${e.slot ?? ""}`;
  }
  return `${e.op}[${e.index ?? ""}](${e.args.map((a) => describeArgs(p, a)).join(",")})`;
}

function lowerOne(p: Program, search: Id, reach: RowReach): Program {
  const b = new Builder();
  const map: Id[] = new Array(p.eqns.length);
  // Which equations read the search, directly or not: they're copied per slot.
  const after = new Uint8Array(p.eqns.length);
  after[search] = 1;
  p.eqns.forEach((e, id) => {
    if (id > search && e.args.some((a) => after[a])) {
      after[id] = 1;
    }
  });
  const searched = p.inputs[p.eqns[p.eqns[search]!.args[0]!]!.index!]!.name;
  const all = typeof reach === "number" ? undefined : reach.all(searched);
  // Slot s reads row base + first + s.
  const slots = all ?? 2 * (reach as number) + 1;
  const first = all === undefined ? -(reach as number) : 0;
  let base = -1;
  // slot[s][id]: equation `id`'s copy in slot s, for the equations after the search.
  const slot: Id[][] = Array.from({ length: slots }, () => []);
  p.eqns.forEach((e, id) => {
    if (id === search) {
      const column = map[e.args[0]!]!;
      // The center's row (frozen per draw), or row 0 for "all": the search
      // of a key below every row.
      const k =
        all === undefined ? map[e.args[1]!]! : b.const(-Number.MAX_VALUE);
      map[id] = b.search(column, k);
      base = map[id];
      return;
    }
    if (!after[id]) {
      map[id] = copy(b, p, id, (a) => map[a]!);
      return;
    }
    for (let s = 0; s < slots; s++) {
      if (e.op === "cesium/tableGet" && e.args[1] === search) {
        slot[s]![id] = b.tableGet(
          map[e.args[0]!]!,
          base,
          (e.index ?? 0) + first + s,
        );
      } else {
        slot[s]![id] = copy(b, p, id, (a) =>
          after[a] ? slot[s]![a]! : map[a]!,
        );
      }
    }
  });
  // The vertex's slot: the last whose first key is at most its key.
  const e = p.eqns[search]!;
  const column = map[e.args[0]!]!;
  const k = map[e.args[1]!]!;
  const pick = (id: Id): Id => {
    let out = slot[slots - 1]![id]!;
    for (let s = slots - 2; s >= 0; s--) {
      const below = opOf(b, "math/lt", [
        k,
        b.tableGet(column, base, first + s + 1),
      ]);
      out = opOf(b, "math/select", [below, slot[s]![id]!, out]);
    }
    return out;
  };
  const outputs: Record<string, Id> = {};
  for (const o of p.outputs) {
    outputs[o.name] = after[o.id] ? pick(o.id) : map[o.id]!;
  }
  return b.program(outputs);
}

/** Equation `id` of `p` in `b`, its operands through `arg`. */
function copy(b: Builder, p: Program, id: Id, arg: (a: Id) => Id): Id {
  const e = p.eqns[id]!;
  switch (e.op) {
    case "const":
      return b.const(e.value!);
    case "literal":
      return b.literal(e.slot!, e.value!);
    case "input": {
      const input = p.inputs[e.index!]!;
      return b.input(input.name, input.type, input.rate);
    }
    default:
      return opOf(b, e.op, e.args.map(arg), e.index);
  }
}

/**
 * Why `tables` can't serve `program`, or undefined: every column it reads
 * has rows, every value is finite, the columns of one table have one row
 * count (`types.ts`), and a column a search reads is sorted ascending. The
 * text names the table and the rule.
 */
export function tableProblem(
  program: Program,
  tables: TableValues | undefined,
): string | undefined {
  const searched = new Set(
    program.eqns
      .filter((e) => e.op === "cesium/search")
      .map((e) => program.inputs[program.eqns[e.args[0]!]!.index!]!.name),
  );
  const counts = new Map<string, { column: string; rows: number }>();
  for (const input of program.inputs) {
    if (input.type !== "column") {
      continue;
    }
    const dot = input.name.indexOf(".");
    const table = input.name.slice(0, dot);
    const column = input.name.slice(dot + 1);
    const rows = columnRows(tables, input.name);
    if (rows === undefined || rows.length === 0) {
      return `table '${table}': column '${column}' has no rows`;
    }
    const seen = counts.get(table);
    if (seen && seen.rows !== rows.length) {
      return `table '${table}': its columns have one row count ('${seen.column}' has ${seen.rows}, '${column}' has ${rows.length})`;
    }
    counts.set(table, { column, rows: rows.length });
    for (let r = 0; r < rows.length; r++) {
      if (!Number.isFinite(rows[r]!)) {
        return `table '${table}': every value is finite ('${column}', row ${r})`;
      }
      if (searched.has(input.name) && r > 0 && rows[r]! < rows[r - 1]!) {
        return `table '${table}': column '${column}' is searched, so its rows are sorted ascending (row ${r})`;
      }
    }
  }
  return undefined;
}

/** A declared check that a table-driven function is continuous where its rows join. */
export interface RowContinuity {
  /** The largest jump allowed at a join, in the output's units (meters for a map to plan). */
  readonly tolerance: number;
  /** Positions to check at, in the function's input; a search's key lane is set to each join. */
  readonly probes: readonly ArrayLike<number>[];
}

/**
 * The largest jump of `program`'s outputs where a search's rows join: at
 * each row's first key, the outputs with the row below (extended to the
 * join) against the row itself, at each probe. A search whose key isn't a
 * lane of the position `p` can't be checked: Infinity.
 */
export function tableJoinGap(
  program: Program,
  tables: TableValues | undefined,
  probes: readonly ArrayLike<number>[],
): number {
  let worst = 0;
  program.eqns.forEach((e, id) => {
    if (e.op !== "cesium/search") {
      return;
    }
    const key = program.eqns[e.args[1]!]!;
    const source =
      key.op === "math/extract3" ? program.eqns[key.args[0]!] : undefined;
    if (
      !source ||
      source.op !== "input" ||
      program.inputs[source.index!]!.name !== "p"
    ) {
      worst = Infinity;
      return;
    }
    const lane = key.index!;
    const name = program.inputs[program.eqns[e.args[0]!]!.index!]!.name;
    const rows = columnRows(tables, name)!;
    // The program with this search's key a uniform: the row is then chosen
    // apart from the position.
    const b = new Builder();
    const map: Id[] = [];
    program.eqns.forEach((f, at) => {
      if (at === id) {
        map[at] = b.search(
          map[f.args[0]!]!,
          b.input("__row", "float", "uniform"),
        );
      } else if (f.op === "input") {
        const input = program.inputs[f.index!]!;
        map[at] = b.input(input.name, input.type, input.rate);
      } else if (f.op === "const") {
        map[at] = b.const(f.value!);
      } else if (f.op === "literal") {
        map[at] = b.literal(f.slot!, f.value!);
      } else {
        map[at] = b.op(
          f.op,
          f.args.map((a) => map[a]!),
          f.index,
        );
      }
    });
    const frozen = b.program(
      Object.fromEntries(program.outputs.map((o) => [o.name, map[o.id]!])),
    );
    const inputs: Record<string, number | readonly number[]> = {};
    for (const input of frozen.inputs) {
      if (input.type === "column") {
        inputs[input.name] = columnRows(
          tables,
          input.name,
        ) as readonly number[];
      }
    }
    for (let r = 1; r < rows.length; r++) {
      const join = rows[r]!;
      if (!(join > rows[r - 1]!)) {
        continue;
      }
      for (const probe of probes) {
        const p = [probe[0]!, probe[1]!, probe[2]!];
        p[lane] = join;
        const below = cirEvaluate(frozen, {
          ...inputs,
          p,
          __row: rows[r - 1]!,
        });
        const at = cirEvaluate(frozen, { ...inputs, p, __row: join });
        for (const o of frozen.outputs) {
          worst = Math.max(
            worst,
            Math.abs((below[o.name] as number) - (at[o.name] as number)),
          );
        }
      }
    }
  });
  return worst;
}

/**
 * The function's searches may count as kinks: it declares a continuity
 * check (`RowContinuity`) and its rows join within the tolerance. Without
 * one, or past it, a search is a step (`ir/kinks.ts`).
 */
export function rowsContinuous(
  program: Program,
  tables: TableValues | undefined,
  continuity: RowContinuity | undefined,
): boolean {
  if (!continuity || !readsTables(program)) {
    return false;
  }
  return (
    tableProblem(program, tables) === undefined &&
    tableJoinGap(program, tables, continuity.probes) <= continuity.tolerance
  );
}
