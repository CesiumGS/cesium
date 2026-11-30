// Cesium IR's types: the program structure. A program is typed inputs with a
// rate, typed single-assignment equations in dependency order, and named
// outputs. Types are glTF KHR_interactivity's (matrices come later).

// The program structure's version, and the JSON form's (`json.ts`): `cesium-ir/<major>.<minor>`.
// Experimental at 0.x: any 0.x release may change the format (`FORMAT.md`).
export const IR_VERSION = "cesium-ir/0.1";
export const VOCABULARY = "KHR_interactivity";

/**
 * `column` is one named float column of a constant table (CS-56): an input
 * only, at the uniform rate, read by `cesium/search` and `cesium/tableGet`.
 * Its value is the column's rows, as a list of numbers. Its name is
 * `<table>.<column>`, and the columns of one table have one row count.
 */
export type Type =
  "bool" | "int" | "float" | "float2" | "float3" | "float4" | "column";
export type Rate = "uniform" | "feature" | "vertex" | "fragment";
export const RATES: readonly Rate[] = [
  "uniform",
  "feature",
  "vertex",
  "fragment",
];

/** An equation's index in its program. */
export type Id = number;

export interface Input {
  readonly name: string;
  readonly type: Type;
  readonly rate: Rate;
}

/** A value: a number, a vector, a boolean, or a column's rows. */
export type Value = number | readonly number[] | boolean;

export interface Eqn {
  readonly op: string;
  readonly args: readonly Id[];
  readonly type: Type;
  /** `const`: its value. `literal`: its value, and `slot` names its place. */
  readonly value?: Value;
  readonly slot?: string;
  /**
   * `input`: the input's index. `math/extract*`: the component.
   * `cesium/tableGet`: the row offset from its row operand (absent is 0).
   */
  readonly index?: number;
}

export interface Program {
  readonly version: string;
  readonly inputs: readonly Input[];
  readonly eqns: readonly Eqn[];
  readonly outputs: readonly { readonly name: string; readonly id: Id }[];
}

/** Lanes in a type. */
export function width(type: Type): number {
  switch (type) {
    case "float2":
      return 2;
    case "float3":
      return 3;
    case "float4":
      return 4;
    default:
      return 1;
  }
}

/** The float type of `n` lanes. */
export function floatOf(n: number): Type {
  const t = (["float", "float2", "float3", "float4"] as const)[n - 1];
  if (!t) {
    throw new Error(`no float type of width ${n}`);
  }
  return t;
}

export const isFloat = (t: Type): boolean => t.startsWith("float");
