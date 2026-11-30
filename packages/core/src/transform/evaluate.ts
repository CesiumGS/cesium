import { evaluate as cirEvaluate } from "../ir/evaluate.ts";
import type { Program, Value } from "../ir/types.ts";
import { POSITION } from "./program.ts";

/** Parameter values by name. */
export type ParamValues = Readonly<Record<string, number>>;

/** Table data (CS-56): each table's columns by name, each column's rows. */
export type TableValues = Readonly<
  Record<string, Readonly<Record<string, ArrayLike<number>>>>
>;

/** The rows of column `<table>.<column>`, or undefined. */
export function columnRows(
  tables: TableValues | undefined,
  name: string,
): ArrayLike<number> | undefined {
  const dot = name.indexOf(".");
  return tables?.[name.slice(0, dot)]?.[name.slice(dot + 1)];
}

/**
 * The program's outputs at position `p`, in float64: the same arithmetic as
 * the function the program was parsed from, for cross-checking a parse.
 * Cesium IR's evaluator does the arithmetic; a bool output is 0 or 1.
 * `tables` holds the data of the columns the program reads.
 */
export function evaluate(
  program: Program,
  p: ArrayLike<number>,
  params: ParamValues = {},
  tables?: TableValues,
): number[] {
  const inputs: Record<string, Value> = { [POSITION]: [p[0]!, p[1]!, p[2]!] };
  for (const e of program.eqns) {
    if (e.op === "input") {
      const name = program.inputs[e.index!]!.name;
      if (e.type === "column") {
        const rows = columnRows(tables, name);
        if (rows === undefined) {
          throw new Error(`table column '${name}' has no rows`);
        }
        // The evaluator reads a column by index and length: an array-like is enough.
        inputs[name] = rows as readonly number[];
      } else if (name !== POSITION) {
        const value = params[name];
        if (value === undefined) {
          throw new Error(`parameter '${name}' has no value`);
        }
        inputs[name] = value;
      }
    }
  }
  const values = cirEvaluate(program, inputs);
  return program.outputs.map((o) => {
    const v = values[o.name];
    return typeof v === "boolean" ? (v ? 1 : 0) : (v as number);
  });
}
