// The route compiler's table ops (CS-56), internal to its builder: no
// format names them, and no file carries them (the JSON form refuses a
// program that uses one, as it refuses any op outside its vocabulary).
// A table is named float columns of one row count, each column an input of
// type `column` (`types.ts`):
//
// - `cesium/search(column, key)`: the last row whose value in `column` is at
//   most `key`, an int. A key below the first row's value, or NaN, gives
//   row 0, so the result is always a row. The column is sorted, ascending.
// - `cesium/tableGet(column, row)`: the column's value at `row + index`
//   (`index` absent is 0), the row clamped to the table, so every read is
//   in bounds.
// - `cesium/tableAt(column)`: the column's value at row `index`, a constant,
//   clamped. A polygon's vertices are read this way, every row of a table
//   of a known row count, with no search.
//
// Each has its type rule and its float64 meaning here, which the builder's
// folding and the evaluator share (`ops.ts`).

import type { Type, Value } from "./types.ts";

export interface TableOp {
  readonly arity: number;
  /** The result type of the op on operand types, or an error naming what's wrong. */
  readonly typeOf: (args: readonly Type[], index?: number) => Type;
  /** The op on values, in float64. */
  readonly apply: (args: readonly Value[], index?: number) => Value;
}

/** A column's rows as the evaluator holds them. */
function rowsOf(v: Value, op: string): ArrayLike<number> {
  if (typeof v !== "object" || v === null) {
    throw new Error(`${op}: its first operand isn't a column`);
  }
  if (v.length === 0) {
    throw new Error(`${op}: the column has no rows`);
  }
  return v;
}

/** The last row of `rows` (sorted ascending) at most `key`; row 0 below the first or for NaN. */
export function searchRows(rows: ArrayLike<number>, key: number): number {
  let lo = 0;
  let hi = rows.length - 1;
  if (!(key >= rows[0]!)) {
    return 0;
  }
  // Invariant: rows[lo] <= key, and every row past hi is above it.
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (rows[mid]! <= key) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

/** `row + offset`, clamped to a table of `count` rows. */
export function clampRow(row: number, offset: number, count: number): number {
  return Math.min(Math.max(row + offset, 0), count - 1);
}

/** The table ops, by name. */
export const TABLE_OPS: Readonly<Record<string, TableOp>> = {
  "cesium/search": {
    arity: 2,
    typeOf(args) {
      if (args[0] !== "column" || args[1] !== "float") {
        throw new Error(
          `cesium/search needs (column, float), got ${args.join(",")}`,
        );
      }
      return "int";
    },
    apply(args) {
      return searchRows(rowsOf(args[0]!, "cesium/search"), args[1] as number);
    },
  },
  "cesium/tableGet": {
    arity: 2,
    typeOf(args, index) {
      if (args[0] !== "column" || args[1] !== "int") {
        throw new Error(
          `cesium/tableGet needs (column, int), got ${args.join(",")}`,
        );
      }
      if (index !== undefined && !Number.isInteger(index)) {
        throw new Error("cesium/tableGet's row offset is an integer");
      }
      return "float";
    },
    apply(args, index) {
      const rows = rowsOf(args[0]!, "cesium/tableGet");
      return rows[clampRow(args[1] as number, index ?? 0, rows.length)]!;
    },
  },
  "cesium/tableAt": {
    arity: 1,
    typeOf(args, index) {
      if (args[0] !== "column") {
        throw new Error(`cesium/tableAt needs a column, got ${args.join(",")}`);
      }
      if (index === undefined || !Number.isInteger(index) || index < 0) {
        throw new Error("cesium/tableAt's row is a whole number");
      }
      return "float";
    },
    apply(args, index) {
      const rows = rowsOf(args[0]!, "cesium/tableAt");
      return rows[clampRow(index!, 0, rows.length)]!;
    },
  },
};
