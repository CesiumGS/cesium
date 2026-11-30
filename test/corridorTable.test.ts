// The corridor as one program over a plan table (CS-56): the 39-line road
// and a 3-element alignment compile to the same program, with only the
// table differing; the per-draw record is what the row window needs, by a
// rule written down here; and the corridor baseline holds on the compiled
// route: the map within 10⁻⁸ m and the Jacobian within 10⁻⁹ of the float64
// descriptor, and the float32 change from a draw's center under 0.1 mm, at
// offsets out to ±1.5 km.
import { describe, expect, it } from "vitest";
import { ROAD } from "../examples/transform-graph/data/road.ts";
import { Builder, shapeKey } from "../packages/core/src/ir/builder.ts";
import { evaluate as cirEvaluate } from "../packages/core/src/ir/evaluate.ts";
import { searchRows } from "../packages/core/src/ir/tableOps.ts";
import type { Id, Program } from "../packages/core/src/ir/types.ts";
import { fromFixParts } from "../packages/core/src/transform/centerTerm.ts";
import {
  clearCompileCache,
  compileRoute,
  type CompiledRoute,
} from "../packages/core/src/transform/compile.ts";
import {
  affine,
  routeBetween,
  TransformGraph,
} from "../packages/core/src/transform/index.ts";
import {
  evaluate,
  type TableValues,
} from "../packages/core/src/transform/evaluate.ts";
import { parseTransform } from "../packages/core/src/transform/parse.ts";
import { paramsOf } from "../packages/core/src/transform/program.ts";
import {
  tableJoinGap,
  tableWindow,
} from "../packages/core/src/transform/tableWindow.ts";
import { stepIr } from "../packages/core/src/transform/stepIr.ts";
import { curvilinear } from "../packages/core/src/transform/graph.ts";
import {
  CORRIDOR_SOURCE,
  corridorUnrollTableDescriptor,
  type CorridorElement,
  type CorridorOptions,
} from "../packages/core/src/transforms/corridorUnroll.ts";
import { edgeOf } from "../packages/core/src/transforms/descriptor.ts";

interface Naga {
  parseWgsl(source: string): unknown;
  validate(module: unknown): unknown;
}

// naga-wasm is a devDependency; a missing package skips the naga cases (as in irWgsl.test.ts).
const naga: Naga | undefined = await import("naga-wasm").then(
  (m) => m as unknown as Naga,
  (error: unknown) => {
    if ((error as { code?: string }).code === "ERR_MODULE_NOT_FOUND") {
      return undefined;
    }
    throw error;
  },
);

/** The road in plan meters about its middle (as corridorUnrollCompiled.test.ts has it). */
const road: CorridorOptions = {
  polyline: ROAD.map(
    ([lon, lat]) => [(lon - 7.765) * 77_000, (lat - 46.045) * 111_000] as const,
  ),
};

/** Three elements: a line, an arc and a line. */
const threeElements: CorridorElement[] = [
  { kind: "line", length: 400 },
  { kind: "arc", length: 380, radius: 650 },
  { kind: "line", length: 250 },
];
const three: CorridorOptions = {
  start: [100, -50],
  heading: 0.3,
  station: 1000,
  elements: threeElements,
};

/** Lines and arcs, as corridorUnrollCompiled.test.ts has them. */
const mixed: CorridorOptions = {
  start: [100, -50],
  heading: 0.3,
  station: 1000,
  elements: [
    ...threeElements,
    { kind: "arc", length: 600, radius: -900 },
    { kind: "line", length: 1400 },
    { kind: "arc", length: 500, radius: 1500 },
    { kind: "line", length: 40 },
  ],
};

const IDENTITY = Float64Array.of(
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  0,
  0,
  0,
  1,
);

function compiled(options: CorridorOptions, window: number): CompiledRoute {
  const graph = new TransformGraph();
  const world = graph.root("world");
  const unroll = graph.add(
    "corridor",
    world,
    edgeOf(corridorUnrollTableDescriptor(options)),
  );
  const content = graph.add("content", unroll, affine({ matrix: IDENTITY }));
  const c = compileRoute(routeBetween(content, world), { window });
  if (!c.ok) {
    throw new Error(c.reason);
  }
  return c;
}

/**
 * `program` with each search's key replaced by the uniform `frozen`: the
 * search at a draw's center, as the row window holds it per draw.
 */
function frozenAt(program: Program): Program {
  const b = new Builder();
  const map: Id[] = [];
  program.eqns.forEach((e, id) => {
    if (e.op === "input") {
      const input = program.inputs[e.index!]!;
      map[id] = b.input(input.name, input.type, input.rate);
    } else if (e.op === "const") {
      map[id] = b.const(e.value!);
    } else if (e.op === "literal") {
      map[id] = b.literal(e.slot!, e.value!);
    } else if (
      e.op === "cesium/search" &&
      program.eqns[e.args[1]!]!.op !== "const"
    ) {
      map[id] = b.search(
        map[e.args[0]!]!,
        b.input("frozen", "float", "uniform"),
      );
    } else {
      map[id] = b.op(
        e.op,
        e.args.map((a) => map[a]!),
        e.index,
      );
    }
  });
  return b.program(
    Object.fromEntries(program.outputs.map((o) => [o.name, map[o.id]!])),
  );
}

/** The program's outputs at `p` with the rows frozen at station `center`, in float64. */
function atFrozen(
  program: Program,
  p: readonly number[],
  center: number,
  plan: Readonly<Record<string, ArrayLike<number>>>,
): number[] {
  const inputs: Record<string, number | readonly number[]> = {
    p: p,
    frozen: center,
  };
  for (const [column, rows] of Object.entries(plan)) {
    inputs[`plan.${column}`] = rows as readonly number[];
  }
  const out = cirEvaluate(program, inputs);
  return program.outputs.map((o) => out[o.name] as number);
}

describe("the corridor's table form", () => {
  it("every alignment has one source, so the road and three elements parse to one program", () => {
    const a = corridorUnrollTableDescriptor(road);
    const b = corridorUnrollTableDescriptor(three);
    expect(a.source).toBe(CORRIDOR_SOURCE);
    expect(b.source).toBe(CORRIDOR_SOURCE);
    expect(a.params).toEqual({});
    // Only the tables differ: 40 rows against 4.
    expect(a.tables!.plan!.s!.length).toBe(40);
    expect(b.tables!.plan!.s!.length).toBe(4);
    expect(shapeKey(parseTransform(a.source))).toBe(
      shapeKey(parseTransform(b.source)),
    );
  });

  it("the 39-line road compiles to the same program as a 3-element alignment: same equations and shader", () => {
    for (const window of [0, 1, 2]) {
      clearCompileCache();
      const r = compiled(road, window);
      clearCompileCache();
      const t = compiled(three, window);
      expect(r.key).toBe(t.key);
      expect(r.wgsl).toBe(t.wgsl);
      expect(r.positionWgsl).toBe(t.positionWgsl);
      expect(r.glsl).toBe(t.glsl);
      expect(r.perDrawLayout).toEqual(t.perDrawLayout);
      expect(r.uniformsLayout).toEqual(t.uniformsLayout);
      expect(shapeKey(r.steps[0]!.value)).toBe(shapeKey(t.steps[0]!.value));
      expect(shapeKey(r.steps[0]!.jacobian!)).toBe(
        shapeKey(t.steps[0]!.jacobian!),
      );
      // And one compile serves both: the second is the cache's.
      const again = compiled(road, window);
      expect(again.wgsl).toBe(t.wgsl);
    }
  });

  it("the window rule: the rows a draw can reach either side of its center's row", () => {
    // tableWindow(rows, reach) is the most rows that start within any span
    // of `reach` along the station. Check it against draws: a draw centered
    // at k reaching `reach` either way reads rows search(k - reach) to
    // search(k + reach); neither is further from search(k) than the rule
    // says, and some draw needs all of it.
    const stations = corridorUnrollTableDescriptor(road).tables!.plan!.s!;
    const first = stations[0]!;
    const last = stations[stations.length - 1]!;
    for (const reach of [10, 60, 150, 400, 1200]) {
      const h = tableWindow(stations, reach);
      let most = 0;
      // Centers on a grid, and just below and above every row's start.
      const ks: number[] = [];
      for (let k = first - 50; k <= last + 50; k += 0.5) {
        ks.push(k);
      }
      for (let i = 0; i < stations.length; i++) {
        ks.push(stations[i]! - 1e-6, stations[i]! + 1e-6);
      }
      for (const k of ks) {
        const center = searchRows(stations, k);
        most = Math.max(
          most,
          center - searchRows(stations, k - reach),
          searchRows(stations, k + reach) - center,
        );
      }
      // Never fewer rows than a draw needs, and at most one more.
      expect(most, `reach ${reach} m`).toBeLessThanOrEqual(h);
      expect(most, `reach ${reach} m`).toBeGreaterThanOrEqual(h - 1);
    }
  });

  it("the road's per-draw floats are what a window covering its largest draw needs, not what its row count needs", () => {
    clearCompileCache();
    const floats = (o: CorridorOptions, w: number) =>
      compiled(o, w).perDrawLayout.floats;
    // A window of w rows either side is 2w + 1 slots: the record depends
    // on the window alone, the same for every table, and grows with it.
    let before = 0;
    for (const w of [0, 1, 2, 3]) {
      const n = floats(road, w);
      expect(floats(three, w)).toBe(n);
      expect(n).toBeGreaterThan(before);
      before = n;
    }
    // The road's draws: the largest reaches 60 m along the station (the
    // spans corridorUnrollCompiled.test.ts draws), which the rule covers
    // with this window.
    const stations = corridorUnrollTableDescriptor(road).tables!.plan!.s!;
    const window = tableWindow(stations, 60);
    expect(window).toBe(2);
    const record = floats(road, window);
    // Today's unrolled road stores 416 floats a draw (corridorUnrollCompiled.test.ts).
    expect(record).toBeLessThan(416);
  });
});

describe("the corridor baseline on the compiled table route", () => {
  const offsets = [-1500, -600, -35, 0, 35, 600, 1500];
  for (const [name, options, reach] of [
    ["the 39-line road", road, 60],
    ["lines and arcs", mixed, 60],
  ] as const) {
    const descriptor = corridorUnrollTableDescriptor(options);
    const plan = descriptor.tables!.plan!;
    const stations = plan.s!;
    const window = tableWindow(stations, reach);
    // Draw centers: every join and a hair either side, past both ends, and a sweep.
    const first = stations[0]!;
    const last = stations[stations.length - 1]!;
    const centers: number[] = [];
    for (const s of Array.from(stations)) {
      centers.push(s - 1e-6, s, s + 1e-6);
    }
    centers.push(first - 300, last + 300);
    for (let i = 0; i <= 60; i++) {
      centers.push(first + ((last - first) * i) / 60 + 0.137);
    }
    // Vertices about each center, within the draw's reach.
    const deltas = [
      [0, 0],
      [3, 0.5],
      [-8, -2],
      [25, 40],
      [-60, 90],
      [reach, -reach],
      [-reach, reach],
    ] as const;

    it(`${name}: the CPU's center constants within 10⁻⁸ m, and the map with the rows frozen at the center within 10⁻⁸ m`, () => {
      clearCompileCache();
      const c = compiled(options, window);
      const step = c.steps[0]!;
      const value = frozenAt(step.value);
      const want = new Float64Array(3);
      let record = 0;
      let map = 0;
      for (const s of centers) {
        for (const o of offsets) {
          const center = [s, o, 12.5];
          descriptor.forward(center, {}, want);
          const r = c.centerConstants(center);
          for (let a = 0; a < 3; a++) {
            const got = fromFixParts(r, c.perDrawLayout.fields.out! + 4 * a);
            record = Math.max(record, Math.abs(got - want[a]!));
          }
          for (const [ds, dOff] of deltas) {
            const p = [s + ds, o + dOff, 12.5];
            descriptor.forward(p, {}, want);
            const q = atFrozen(value, p, s, plan);
            for (let a = 0; a < 3; a++) {
              map = Math.max(map, Math.abs(q[a]! - want[a]!));
            }
          }
        }
      }
      expect(record, `the record's map is ${record} m off`).toBeLessThan(1e-8);
      expect(map, `the frozen map is ${map} m off`).toBeLessThan(1e-8);
    });

    it(`${name}: the Jacobian, with the rows frozen at the center, within 10⁻⁹`, () => {
      clearCompileCache();
      const c = compiled(options, window);
      const jacobian = frozenAt(c.steps[0]!.jacobian!);
      const out = new Float64Array(3);
      const analytic = new Float64Array(9);
      let worst = 0;
      for (const s of centers) {
        for (const o of offsets) {
          for (const [ds, dOff] of deltas) {
            const p = [s + ds, o + dOff, 3];
            descriptor.forward(p, {}, out, analytic);
            const j = atFrozen(jacobian, p, s, plan);
            for (let r = 0; r < 3; r++) {
              for (let k = 0; k < 3; k++) {
                worst = Math.max(
                  worst,
                  Math.abs(j[3 * r + k]! - analytic[3 * k + r]!),
                );
              }
            }
          }
        }
      }
      expect(worst).toBeLessThan(1e-9);
    });

    it(`${name}: the change from the draw's center, through float32, under 0.1 mm`, () => {
      clearCompileCache();
      const c = compiled(options, window);
      const value = frozenAt(c.steps[0]!.value);
      const f32 = Math.fround;
      const center = new Float64Array(3);
      const out = new Float64Array(3);
      let worst = 0;
      for (const s of centers) {
        for (const o of offsets) {
          descriptor.forward([s, o, 0], {}, center);
          for (const [ds, dOff] of deltas) {
            const p = [s + ds, o + dOff, 0];
            descriptor.forward(p, {}, out);
            const q = atFrozen(value, p, s, plan);
            for (let a = 0; a < 2; a++) {
              const exact = out[a]! - center[a]!;
              worst = Math.max(
                worst,
                Math.abs(f32(q[a]! - center[a]!) - exact),
              );
            }
          }
        }
      }
      expect(worst).toBeLessThan(1e-4);
    });
  }

  it("a window that doesn't cover the draw is wrong past its rows: the rule matters", () => {
    clearCompileCache();
    const descriptor = corridorUnrollTableDescriptor(road);
    const plan = descriptor.tables!.plan!;
    const c = compiled(road, 0);
    const value = frozenAt(c.steps[0]!.value);
    // A draw centered just before a corner, reaching past it.
    const corner = plan.s![10]!;
    const p = [corner + 40, 600, 0];
    const want = new Float64Array(3);
    descriptor.forward(p, {}, want);
    const q = atFrozen(value, p, corner - 20, plan);
    expect(Math.hypot(q[0]! - want[0]!, q[1]! - want[1]!)).toBeGreaterThan(
      0.01,
    );
  });
});

describe("the restricted-JS table syntax", () => {
  const tables = {
    t: { s: [0, 10, 30], v: [1, 2, 4] },
  };

  it("reads params.<table>.<column>, search(column, key) and column[row ± k]", () => {
    const program = parseTransform(
      `(p, params) => {
        const i = search(params.t.s, p[0]);
        const v = params.t.v;
        return [v[i], v[i + 1] - v[i - 1], params.t.s[i]];
      }`,
    );
    // Columns aren't parameters.
    expect(paramsOf(program)).toEqual([]);
    for (const [x, want] of [
      [-5, [1, 2 - 1, 0]],
      [12, [2, 4 - 1, 10]],
      [99, [4, 4 - 2, 30]],
    ] as const) {
      expect(evaluate(program, [x, 0, 0], {}, tables)).toEqual(want);
    }
  });

  it("refuses a column read by anything but a row, and arithmetic on a row", () => {
    expect(() =>
      parseTransform(`(p, params) => [params.t.v[p[0]], 0, 0]`),
    ).toThrow("a column indexed by a number");
    // A constant whole number is a row of its own.
    expect(
      evaluate(
        parseTransform(`(p, params) => [params.t.v[2], params.t.v[9], 0]`),
        [0, 0, 0],
        {},
        tables,
      ),
    ).toEqual([4, 4, 0]);
    expect(() =>
      parseTransform(
        `(p, params) => { const i = search(params.t.s, p[0]); return [params.t.v[i * 2], 0, 0]; }`,
      ),
    ).toThrow("a table row used as a number");
    expect(() =>
      parseTransform(
        `(p, params) => { const i = search(params.t.s, p[0]); return [params.t.v[i + p[1]], 0, 0]; }`,
      ),
    ).toThrow("a row moves only by a constant integer");
    expect(() => parseTransform(`(p, params) => [search(p, 1), 0, 0]`)).toThrow(
      "search over an array",
    );
  });
});

/** A route through one curvilinear step with a source and tables of its own. */
function customRoute(
  source: string,
  tables: TableValues,
  forward: (p: ArrayLike<number>, out: Float64Array) => void,
) {
  const graph = new TransformGraph();
  const world = graph.root("world");
  const step = graph.add(
    "step",
    world,
    curvilinear({
      id: "custom",
      params: {},
      source,
      tables,
      forward: (p, _v, out) => forward(p, out as Float64Array),
    }),
  );
  const content = graph.add("content", step, affine({ matrix: IDENTITY }));
  return routeBetween(content, world);
}

describe("a branch on a table value", () => {
  // The condition reads only frozen table values: no change at the vertex.
  const source = `(p, params) => {
    const i = search(params.t.s, p[0]);
    const k = params.t.k[i];
    const u = p[0] - params.t.s[i];
    return [k > 0.5 ? 2 * u : u, p[1], p[2]];
  }`;
  const tables = { t: { s: [0, 10, 30, 45], k: [0, 1, 0, 1] } };

  for (const window of [0, 1, 2, "all"] as const) {
    it.skipIf(!naga)(
      `under window ${window}: every change it reads is declared, and naga accepts the module`,
      () => {
        clearCompileCache();
        const c = compileRoute(
          customRoute(source, tables, () => undefined),
          { window },
        );
        if (!c.ok) {
          throw new Error(c.reason);
        }
        for (const code of [c.wgsl, c.positionWgsl]) {
          const declared = new Set(
            [...code.matchAll(/let (d\d+)\b/g)].map((m) => m[1]!),
          );
          const read = [...code.matchAll(/\b(d\d+)\b/g)].map((m) => m[1]!);
          expect(read.filter((d) => !declared.has(d))).toEqual([]);
          naga!.validate(naga!.parseWgsl(code));
        }
      },
    );
  }
});

describe("table checks", () => {
  const source = `(p, params) => {
    const i = search(params.t.s, p[0]);
    return [params.t.v[i] + p[0], p[1], p[2]];
  }`;
  const refusal = (tables: TableValues): string => {
    clearCompileCache();
    const c = compileRoute(
      customRoute(source, tables, () => undefined),
      {
        window: 1,
      },
    );
    return c.ok ? "" : c.reason;
  };

  it("refuses a table whose searched column isn't sorted, a value that isn't finite, or columns of two row counts", () => {
    expect(refusal({ t: { s: [0, 20, 10], v: [1, 2, 3] } })).toBe(
      `curvilinear step "custom": table 't': column 's' is searched, so its rows are sorted ascending (row 2)`,
    );
    expect(refusal({ t: { s: [0, 10, 20], v: [1, NaN, 3] } })).toBe(
      `curvilinear step "custom": table 't': every value is finite ('v', row 1)`,
    );
    expect(refusal({ t: { s: [0, 10, 20], v: [1, 2] } })).toBe(
      `curvilinear step "custom": table 't': its columns have one row count ('s' has 3, 'v' has 2)`,
    );
    expect(refusal({ t: { s: [0, 10, 20], v: [1, 2, 3] } })).toBe("");
  });

  it("says when a draw reaches past the row window, and not when it doesn't", () => {
    clearCompileCache();
    const stations = corridorUnrollTableDescriptor(road).tables!.plan!.s!;
    const join = stations[10]!;
    const narrow = compiled(road, 0);
    // A draw 30 m either side of a join needs the row on each side.
    expect(narrow.rowWindowShort([join - 1, 0, 0], 30)).toMatch(
      /^curvilinear step "corridorUnroll:table": the draw reaches 1 rows of 'plan.s' either side of its center's, past the row window of 0$/,
    );
    const wide = compiled(road, tableWindow(stations, 30));
    expect(wide.rowWindowShort([join - 1, 0, 0], 30)).toBeUndefined();
  });
});

describe("a table search in the bounds: a step unless the rows are checked continuous", () => {
  it("the road's polyline jumps at its corners, so its search is a step", () => {
    const d = corridorUnrollTableDescriptor(road);
    const program = parseTransform(d.source);
    const gap = tableJoinGap(program, d.tables, d.continuousRows!.probes);
    // At a 1,500 m offset a corner opens by kilometers.
    expect(gap).toBeGreaterThan(1000);
    const ir = stepIr(edgeOf(d).spec)!;
    expect(ir.continuousSearch).toBe(false);
    expect(ir.discontinuous).toBe(true);
  });

  it("lines and arcs join with one point and tangent, so the check passes and the search is a kink", () => {
    const d = corridorUnrollTableDescriptor(mixed);
    const program = parseTransform(d.source);
    expect(
      tableJoinGap(program, d.tables, d.continuousRows!.probes),
    ).toBeLessThan(d.continuousRows!.tolerance);
    const ir = stepIr(edgeOf(d).spec)!;
    expect(ir.continuousSearch).toBe(true);
    expect(ir.discontinuous).toBe(false);
    expect(ir.kinked).toBe(true);
  });
});
