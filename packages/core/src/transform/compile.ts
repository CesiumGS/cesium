// The transform graph's compiler (plan 2026-11-12, task 4, part a): a route's
// shape to one fused WGSL function, `transformPoint(pLocal, c, u)`, with a
// float64 path for the data it reads. Vertices are offsets δ from a draw's
// center c (the content's local frame), so the route is
//   F(c + δ) = F(c) + [F(c + δ) - F(c)],
// the first term per draw as integer and fixed-point float32 parts
// (centerTerm.ts; from float64 on the CPU, or a df64 compute pass), the second per vertex in float32 and relative to
// itself, by the residual rules of residual.ts: each curvilinear step's IR is
// evaluated as (center value, change) pairs, so a position 6.4e6 m from the
// origin or a UTM coordinate keeps its millimeters. Affine runs collapse to
// a float32 3×3 on δ (the translation is in F(c)); the output is
// `F(c) - eye + residual`, relative to the camera as the engine's RTC is.
//
// Per-draw data (`DrawCenter`): F(c) as the center term's parts
// (centerTerm.ts: whole units and a fixed-point rest, which the shader sums
// as integers, so relaxed math can't drop the low parts), the center values
// the rules read, and the derivative of each of those with respect to the
// separable parameters. Per-view data (`RouteUniforms`): the eye as parts,
// the affine 3×3s, the parameter values, and values derived from the
// parameters alone (float64 on the CPU). A parameter that enters affinely at
// the last curvilinear step and declares itself `separable` is a uniform for
// good: the shader forms the center values from it, with no per-frame work.
// Any other parameter that the center values depend on is "dynamic": a
// change recomputes every draw's center constants, on the CPU
// (`centerConstants`) or in a compute pass in df64 (`centerConstantsWgsl`).
// The center constants also depend on the route's affine matrices: recompute
// them when `route.revision` changes.
//
// Normals are the cofactor of the route's Jacobian at the vertex: each
// curvilinear step's J (autodiff, ad.ts) is evaluated by the same residual rules
// and the steps' and affine runs' 3×3s are multiplied; `transformNormalTangent`
// orthogonalizes against the transformed tangent.
//
// The same module is written in GLSL ES 3.00 for WebGL 2 (CS-54): `glsl` and
// `positionGlsl` have the same structs, functions and slots, with the residual
// rules spelled in GLSL (residual.ts) and the helpers in GLSL beside them. The
// df64 compute pass stays WebGPU's: on WebGL 2 the center constants come from
// the CPU in float64 (`centerConstants`). The normals' modes are the same on
// both. `prefix` puts a prefix before every name either module declares, so
// two compiled routes can share one shader.
//
// A route is refused (`ok: false`, with the reason) when a curvilinear step has no
// restricted-JS source, the source does not parse, or the step is an inverse:
// the caller falls back to fitted lattices. Programs are cached by `key`.
//
// There is no Taylor truncation to choose by draw radius and error budget:
// the residual rules are exact algebra, so a draw of any size is as accurate
// as float32 allows relative to its own offsets (spikes/transformGraph.ts:
// 2.6 to 9 mm for ×10 exaggeration at 1 to 8 km, under 1.2 mm elsewhere, and
// the blend band's kink included). A Taylor form (center J, H, third
// derivatives in float64) would cost less per vertex for a curvilinear step
// with no kinks and stays an option for the normals, whose exact Jacobian
// is the expensive part of a nested route.
import { KINK_OPS as IR_KINK_OPS, STEP_OPS } from "../ir/kinks.ts";
import { scalarize } from "../ir/scalarize.ts";
import type { Id, Program } from "../ir/types.ts";
import { hessianProgram, jacobianProgram } from "./ad.ts";
import {
  CENTER_PARTS_WGSL,
  CENTER_TERM_GLSL,
  CENTER_TERM_WGSL,
  fixParts,
} from "./centerTerm.ts";
import {
  DF64_WGSL,
  emitDf64,
  splitDouble,
  withDf64MathHelpers,
} from "./df64Wgsl.ts";
import { columnRows, evaluate, type TableValues } from "./evaluate.ts";
import type { CurvilinearSpec } from "./graph.ts";
import { parseTransform } from "./parse.ts";
import { columnsOf, opOf, paramsOf, valueCount } from "./program.ts";
import {
  lowerComposites,
  RESIDUAL_GLSL,
  RESIDUAL_WGSL,
  withMathHelpers,
  ResidualPass,
  type PassHost,
  type PassOutput,
} from "./residual.ts";
import type { AffineStep, Route, CurvilinearStep } from "./route.ts";
import {
  lowerTableWindow,
  readsTables,
  tableProblem,
  type RowReach,
} from "./tableWindow.ts";
import { Builder } from "../ir/builder.ts";
import { searchRows } from "../ir/tableOps.ts";
import { evaluateInterval } from "./interval.ts";

export interface CompileOptions {
  /**
   * The normals' Jacobian (default "exact", as `true`; `false` is "none"):
   * - "exact": each step's J, evaluated at the vertex by the residual rules;
   * - "linear": J at the draw's center and its first-order change in the
   *   offset (the center's J and Hessian are per-draw data, from the CPU
   *   only, so the route has no center compute pass), for each step whose
   *   function has no kink (min, max, abs, clamp, select, floor, fract: a
   *   Jacobian that jumps); a step with one stays exact;
   * - "auto": "linear" when the route's exact Jacobian costs a lot (the
   *   steps' Jacobian programs together past `AUTO_LINEAR_NODES` nodes), else
   *   "exact": the nested projections' normals cost about as much as their
   *   positions' three Jacobian columns, which a linear model skips.
   */
  normals?: boolean | "exact" | "linear" | "auto" | "none";
  /** Emit `centerConstantsWgsl`, the df64 compute pass for dynamic parameters (default true; never for a route with a linear step). */
  centerCompute?: boolean;
  /**
   * The compute pass writes draw `i`'s record at float index `rows[i]` of
   * `records` (a read-only `array<u32>` at binding 3, `centerBindings.rows`)
   * rather than `i * perDrawLayout.floats`: the records sit inside a larger
   * buffer (the engine's placements buffer).
   */
  centerRows?: boolean;
  /**
   * Put before every name the vertex modules declare (`wgsl`, `positionWgsl`,
   * `glsl`, `positionGlsl`): their structs, the helpers and the entry
   * functions, so `<prefix>transformPoint` of two routes can share one shader.
   * Default "". A letter, then letters, digits and single underscores. The
   * center compute pass is a module of its own and keeps its names.
   */
  prefix?: string;
  /**
   * How a step that reads a table reaches its rows (CS-56):
   * - a number: the row window, the rows either side of a draw's center row
   *   that each draw stores. The program is then the same for any table of
   *   the same columns: only the data differs. The window has to cover the
   *   largest draw (`tableWindow(rows, reach)` is the rule, for the draw's
   *   reach along the search key): a vertex past it reads the outer row,
   *   extended.
   * - "all" (the default): every row, as an unrolled program has it, so a
   *   draw of any size is covered; the row count is part of the shape.
   * Routes that read no table ignore it.
   */
  window?: number | "all";
}

/**
 * The most rows of a table a compiled route unrolls: every row read as a
 * constant (a polygon's edges), or every row of a table with no window. The
 * shader grows with the rows (5.6 MB of WGSL at 1,024 a polygon's edges),
 * and past this the compiler's own recursion runs out of stack.
 */
export const MAX_UNROLLED_ROWS = 1024;

/** WebGPU's default `maxUniformBufferBindingSize`, bytes: a uniform buffer past it can't be bound. */
const MAX_UNIFORM_BYTES = 65536;

/** Keys whose df64 center pass needs a uniform buffer past `MAX_UNIFORM_BYTES`: they compile without it, their center values from the CPU. */
const bigCenterPass = new Set<string>();

/** "auto" normals go linear for a route whose steps' Jacobian programs have more nodes than this together. */
export const AUTO_LINEAR_NODES = 400;

/**
 * Ops whose Jacobian jumps (a kink) or whose value does (a step): a step with
 * one never takes linear normals. Cesium IR's own lists (`ir/kinks.ts`), so
 * `sign`, `ceil`, `trunc`, `round` and `rem` count as `floor` does.
 */
const KINK_OPS: ReadonlySet<string> = new Set([...IR_KINK_OPS, ...STEP_OPS]);

/** A packed record: float offsets of named fields, and its length in floats (a multiple of 4). */
export interface RecordLayout {
  readonly floats: number;
  readonly fields: Readonly<Record<string, number>>;
}

export type ParamRecord = Readonly<Record<string, number>>;

/** A curvilinear step's IR, for what reads it besides the shader (bounds: intervals over a box). */
export interface CompiledStep {
  /** Index among the route's collapsed steps (`route.steps`). */
  readonly stepIndex: number;
  readonly id: string;
  /** Parameter names the step's function reads. */
  readonly locals: readonly string[];
  /** Each local's key in `paramValues`. */
  readonly keys: ReadonlyMap<string, string>;
  /** The value program (Cesium IR, scalarized), composites lowered: 3 outputs. */
  readonly value: Program;
  /** J, row-major (`3 * i + j`): 9 outputs; undefined when compiled without normals. */
  readonly jacobian: Program | undefined;
}

export interface CompiledRoute {
  readonly ok: true;
  /** The route's `shapeKey`, a hash of the curvilinear steps' sources, and the options. */
  readonly key: string;
  /**
   * A WGSL module fragment: `DrawCenter`, `RouteUniforms`, the helpers, and
   * `transformPoint(pLocal, c, u) -> vec3f`, `transformNormal(nLocal, pLocal,
   * c, u) -> vec3f`, `transformNormalTangent(nLocal, tLocal, pLocal, c, u)`,
   * `routeJacobian(pLocal, c, u) -> mat3x3f` and `transformVertex(pLocal,
   * nLocal, c, u) -> TransformedVertex`. Positions come out relative to the eye.
   */
  readonly wgsl: string;
  /**
   * The same module for the passes that draw positions and not shading
   * (depth, shadows, picks, lines): the same `DrawCenter`, `RouteUniforms`,
   * `tgStep<j>` and `tgRoute`, whose Jacobian is the identity and which has
   * no Jacobian code, no normals. A pipeline's compile time grows with the
   * code its vertex stage reaches, and a nested or exact route's Jacobian
   * is several times its positions' (exaggeration: 49 of 58 KB).
   */
  readonly positionWgsl: string;
  /**
   * `wgsl` in GLSL ES 3.00, for WebGL 2: the same structs (`DrawCenter` and
   * `RouteUniforms`, `vec4` members `v0…`), helpers and functions, with
   * `tgRoute`'s Jacobian an `out mat3`. No `#version` or `precision` line: the
   * shader that holds it has them. Made on first read.
   */
  readonly glsl: string;
  /** `positionWgsl` in GLSL ES 3.00. Made on first read. */
  readonly positionGlsl: string;
  /** The prefix before every name the vertex modules declare ("" by default). */
  readonly prefix: string;
  /** The per-view uniforms (`RouteUniforms`, vec4f members `v0…`): `eye` (one vec4 an axis, as the center term's parts, centerTerm.ts), `affine<i>` (3 columns of vec4), `param:<key>`, `paramParts:<key>` (a separable parameter as parts), derived values. */
  readonly uniformsLayout: RecordLayout;
  /** The per-draw record (`DrawCenter`, vec4f members `v0…`): `out` and `outG:<key>` (F(c) and its derivatives, one vec4 an axis, as the center term's parts), and each center value as `s<step>.<v|j><n>` (then its derivatives). */
  readonly perDrawLayout: RecordLayout;
  /** Parameters (as `<id>.<name>`) whose change needs the center constants recomputed. */
  readonly dynamicParams: readonly string[];
  /** Parameters that are plain uniforms: affine at the last curvilinear step, so no center work. */
  readonly separableParams: readonly string[];
  /** Parameters read by the route that no center value depends on: uniforms with no center work either. */
  readonly uniformParams: readonly string[];
  /** Ops whose residual rule is float32 on whole values (less accurate), if any. */
  readonly approximations: readonly string[];
  /** A compute shader (`centerConstants`) for every draw's record in df64; bindings in `centerBindings`. */
  readonly centerConstantsWgsl: string | undefined;
  readonly centerBindings: {
    /** group 0, binding 0 (uniform): `centerUniforms(...)`. */
    readonly uniforms: 0;
    /** group 0, binding 1 (read-only storage array<f32>): `packCenters(...)`. */
    readonly centers: 1;
    /** group 0, binding 2 (storage array<f32>): `perDrawLayout.floats` per draw, or at `rows` (`centerRows`). */
    readonly records: 2;
    /** group 0, binding 3 (read-only storage array<u32>), with `centerRows`: each draw's record's first float. */
    readonly rows: 3;
  };
  /** How each curvilinear step's normals are made, in route order ("none" without normals). */
  readonly normalModes: readonly ("exact" | "linear" | "none")[];
  /** The route's parameter values by `<id>.<name>`. */
  paramValues(route: Route): ParamRecord;
  /** The curvilinear steps' IR in route order. */
  readonly steps: readonly CompiledStep[];
  /** Fills the per-view uniforms for the route's current matrices and parameters; `eye` is in the route's output frame. */
  fillUniforms(
    route: Route,
    out?: Float32Array,
    eye?: ArrayLike<number>,
  ): Float32Array;
  /**
   * One draw's record, in float64: the route's value at the draw center
   * (local coordinates) as the center term's parts, and the center values. `route`
   * defaults to the one `compileRoute` was given.
   */
  centerConstants(
    drawCenterLocal: ArrayLike<number>,
    paramValues?: ParamRecord,
    route?: Route,
    out?: Float32Array,
  ): Float32Array;
  /** The compute pass's uniform buffer for `count` draws. */
  centerUniforms(
    route: Route,
    count: number,
    paramValues?: ParamRecord,
    out?: Float32Array,
  ): Float32Array;
  /** Draw centers as the compute pass reads them: 8 floats each, hi then lo. */
  packCenters(centers: readonly ArrayLike<number>[]): Float32Array;
  /**
   * Why a draw (its center and radius in local coordinates) reaches past a
   * row window, or undefined: the rows its search key can reach, from
   * intervals over the draw's box carried through the route, against the
   * window either side of its center's row. Only a route compiled with a
   * numeric `window` can fall short; a vertex past the window reads the
   * outer row, extended, so a caller that draws through one checks each
   * draw (the engine compiles with "all" and needn't).
   */
  rowWindowShort(
    drawCenterLocal: ArrayLike<number>,
    radius: number,
    route?: Route,
  ): string | undefined;
}

export interface Refusal {
  readonly ok: false;
  /** Why the route cannot be compiled, naming the curvilinear step. */
  readonly reason: string;
}

export type CompileResult = CompiledRoute | Refusal;

type Core = Omit<
  CompiledRoute,
  "centerConstants" | "glsl" | "positionGlsl" | "rowWindowShort"
> & {
  rowWindowShort(
    drawCenterLocal: ArrayLike<number>,
    radius: number,
    route: Route,
  ): string | undefined;
  /** The GLSL ES module, with Jacobians (`glsl`) or positions only. */
  glslText(positionsOnly: boolean): string;
  centerConstants(
    drawCenterLocal: ArrayLike<number>,
    paramValues: ParamRecord | undefined,
    route: Route,
    out?: Float32Array,
  ): Float32Array;
};

const cache = new Map<string, Core>();

/** Forgets every cached program (tests). */
export function clearCompileCache(): void {
  cache.clear();
}

class Records {
  floats = 0;
  readonly fields: Record<string, number> = {};
  alloc(count: number, name?: string, align = 1): number {
    this.floats = Math.ceil(this.floats / align) * align;
    const offset = this.floats;
    this.floats += count;
    if (name !== undefined) {
      this.fields[name] = offset;
    }
    return offset;
  }
  layout(): RecordLayout {
    return {
      floats: Math.max(4, Math.ceil(this.floats / 4) * 4),
      fields: this.fields,
    };
  }
}

const COMPONENT = "xyzw";
const slot = (base: string, offset: number) =>
  `${base}.v${offset >> 2}.${COMPONENT[offset & 3]}`;
const slot3 = (base: string, offset: number) => `${base}.v${offset >> 2}.xyz`;
/** A struct's members `v0 … v<n-1>: vec4f`: named fields, not an array, so a shader loads only the fields it reads. */
const members = (floats: number) =>
  Array.from({ length: floats / 4 }, (_, i) => `  v${i}: vec4f,`);

interface CurvilinearInfo {
  /** Ordinal among the route's curvilinear steps. */
  readonly j: number;
  readonly stepIndex: number;
  readonly id: string;
  /** Parameter names the step's function reads, in the spec's order. */
  readonly locals: readonly string[];
  readonly keys: ReadonlyMap<string, string>;
  readonly spec: CurvilinearSpec;
  readonly value: Program;
  readonly jacobian: Program | undefined;
  /** The step reads a table: its value and Jacobian have the row window written out. */
  readonly tables: boolean;
  /** How it reaches the rows, for the key: the window, or "all" and the row counts. */
  readonly reach: string;
  /** The row window, when the step reads a table through one. */
  readonly window: number | undefined;
  /** How the step's Jacobian is made in the shader; set once the route's modes are chosen. */
  normal: "exact" | "linear" | "none";
}

interface AffineLink {
  readonly kind: "affine";
  readonly index: number;
  readonly uniform: number;
}

/** A linear step's per-draw floats: J at the center (row-major) and the Hessian (`9 i + 3 j + k`, the same order). */
interface LinearFields {
  readonly j0: number;
  readonly h0: number;
}

interface CurvilinearLink {
  readonly kind: "curvilinear";
  readonly info: CurvilinearInfo;
  readonly value: ResidualPass;
  readonly valueOut: PassOutput[];
  readonly jac: ResidualPass | undefined;
  readonly jacOut: PassOutput[] | undefined;
  readonly linear: LinearFields | undefined;
}

type Link = AffineLink | CurvilinearLink;

interface Plan {
  readonly uniforms: Records;
  readonly draw: Records;
  readonly paramOffsets: ReadonlyMap<string, number>;
  readonly links: readonly Link[];
  /** Separable parameters kept as uniforms: local names, at the last curvilinear step. */
  readonly separable: readonly string[];
  /** The eye, as the center term's parts (centerTerm.ts): one vec4 per axis. */
  readonly eye: number;
  /** F(c), the route's value at the draw center (separable parameters at 0), the same way. */
  readonly out: number;
  /** Each separable parameter's derivative of F(c), the same way. */
  readonly outG: ReadonlyMap<string, number>;
  /** Each separable parameter (by key) as the center term's parts: one vec4. */
  readonly paramParts: ReadonlyMap<string, number>;
}

const parsed = new Map<string, Program>();

/**
 * A table read of a constant row (`cesium/tableAt`, a polygon's vertices) as
 * a parameter named `<table>.<column>#<row>`: from the residual pass on it
 * is a per-view uniform like any parameter, the df64 pass reads it as one,
 * and its value comes from the route's own tables (`rowParamValue`). The
 * program, and so the shader, is then the same for every table of the row
 * count.
 */
function rowParams(program: Program): Program {
  if (!program.eqns.some((e) => e.op === "cesium/tableAt")) {
    return program;
  }
  // A column that only constant rows read doesn't stay an input.
  const searched = new Set<Id>();
  for (const e of program.eqns) {
    if (e.op !== "cesium/tableAt") {
      for (const a of e.args) {
        searched.add(a);
      }
    }
  }
  const b = new Builder();
  const map: Id[] = [];
  program.eqns.forEach((e, id) => {
    if (e.op === "input" && e.type === "column" && !searched.has(id)) {
      return;
    }
    if (e.op === "cesium/tableAt") {
      const column = program.inputs[program.eqns[e.args[0]!]!.index!]!.name;
      map[id] = b.input(`${column}#${e.index!}`, "float", "uniform");
    } else if (e.op === "input") {
      const input = program.inputs[e.index!]!;
      map[id] = b.input(input.name, input.type, input.rate);
    } else if (e.op === "const") {
      map[id] = b.const(e.value!);
    } else if (e.op === "literal") {
      map[id] = b.literal(e.slot!, e.value!);
    } else {
      map[id] = opOf(
        b,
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

/** The tables of the route's own spec for a step (the compiled program is shared). */
function tablesOfStep(
  route: Route,
  info: { readonly stepIndex: number },
): TableValues | undefined {
  return curvilinearSpecOf(
    route,
    route.steps[info.stepIndex] as CurvilinearStep,
  ).tables;
}

const rowParamPrograms = new WeakMap<Program, Program>();
function rowParamsOf(program: Program): Program {
  let found = rowParamPrograms.get(program);
  if (!found) {
    found = rowParams(program);
    rowParamPrograms.set(program, found);
  }
  return found;
}

/**
 * Why a spec's tables are too big to unroll, or undefined: a table past
 * `MAX_UNROLLED_ROWS` rows that the source reads by constant rows
 * (`column[3]`), or that has no window (`all`), since both unroll every row.
 */
function unrolledRowsProblem(
  spec: CurvilinearSpec,
  all: boolean,
): string | undefined {
  const constantRows = /params\.\w+\.\w+\[\d+\]/.test(spec.source ?? "");
  if (!all && !constantRows) {
    return undefined;
  }
  for (const [table, columns] of Object.entries(spec.tables ?? {})) {
    const rows = Math.max(0, ...Object.values(columns).map((c) => c.length));
    if (rows > MAX_UNROLLED_ROWS) {
      return `table '${table}' has ${rows.toLocaleString("en-US")} rows, and a compiled route unrolls its rows up to ${MAX_UNROLLED_ROWS.toLocaleString("en-US")} (a polygon of up to ${MAX_UNROLLED_ROWS.toLocaleString("en-US")} vertices)`;
    }
  }
  return undefined;
}

/** A parameter that stands for a table's row (`rowParams`). */
const isRowParam = (name: string): boolean => name.includes("#");

/** A row parameter's value: its column's row, clamped, from `tables`. */
function rowParamValue(name: string, tables: TableValues | undefined): number {
  const hash = name.lastIndexOf("#");
  const rows = columnRows(tables, name.slice(0, hash))!;
  const row = Number(name.slice(hash + 1));
  return rows[Math.min(Math.max(row, 0), rows.length - 1)]!;
}

const windowedPrograms = new WeakMap<Program, Map<string, Program>>();

/** `program` with its rows written out (`tableWindow.ts`), cached by `tag` (the reach). */
function windowedOf(program: Program, reach: RowReach, tag: string): Program {
  let byReach = windowedPrograms.get(program);
  if (!byReach) {
    byReach = new Map();
    windowedPrograms.set(program, byReach);
  }
  let result = byReach.get(tag);
  if (!result) {
    result = lowerTableWindow(program, reach);
    byReach.set(tag, result);
  }
  return result;
}

/** A source's program, composites lowered and scalarized, made once. */
function programOf(source: string): Program {
  let program = parsed.get(source);
  if (!program) {
    program = scalarize(lowerComposites(parseTransform(source)));
    parsed.set(source, program);
  }
  return program;
}

const jacobians = new WeakMap<Program, Program>();
const hessians = new WeakMap<Program, Program>();

/** J of a (lowered) value program, lowered and scalarized, made once. */
function jacobianOf(value: Program): Program {
  let program = jacobians.get(value);
  if (!program) {
    program = scalarize(lowerComposites(jacobianProgram(value)));
    jacobians.set(value, program);
  }
  return program;
}

/** H of a (lowered) value program (`9 i + 3 j + k`), made once. */
function hessianOf(value: Program): Program {
  let program = hessians.get(value);
  if (!program) {
    program = scalarize(lowerComposites(hessianProgram(value)));
    hessians.set(value, program);
  }
  return program;
}

/** Sets each step's `normal` from the mode asked for (`CompileOptions.normals`). */
function chooseNormals(
  infos: readonly CurvilinearInfo[],
  requested: "exact" | "linear" | "auto" | "none",
): void {
  if (requested === "none") {
    for (const info of infos) {
      info.normal = "none";
    }
    return;
  }
  const curvilinearSteps = infos.map(
    (info) => !info.value.eqns.some((e) => KINK_OPS.has(e.op)),
  );
  // What linear normals would save: the Jacobian programs of the steps that may take them.
  const saved = infos.reduce(
    (sum, info, k) =>
      sum +
      (curvilinearSteps[k] && info.jacobian ? valueCount(info.jacobian) : 0),
    0,
  );
  const linear =
    requested === "linear" ||
    (requested === "auto" && saved > AUTO_LINEAR_NODES);
  infos.forEach((info, k) => {
    info.normal = linear && curvilinearSteps[k] ? "linear" : "exact";
  });
}

function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function curvilinearSpecOf(
  route: Route,
  step: CurvilinearStep,
): CurvilinearSpec {
  const edge = route.from.graph.edgeFor(step.node, route.view).edge;
  if (edge.kind !== "curvilinear") {
    throw new Error(`"${step.node.name}" is not a curvilinear node`);
  }
  return edge.spec;
}

/** The tables a compiled step reads, from `route`'s own spec for it (CS-56); undefined when it reads none. */
export function stepTables(
  route: Route,
  step: CompiledStep,
): TableValues | undefined {
  const at = route.steps[step.stepIndex];
  return at?.kind === "curvilinear"
    ? curvilinearSpecOf(route, at).tables
    : undefined;
}

/**
 * Compiles `route`'s shape; a second route with the same key reuses the
 * program. Returns the reason when the route can't be compiled.
 */
export function compileRoute(
  route: Route,
  options: CompileOptions = {},
): CompileResult {
  const requested =
    options.normals === undefined || options.normals === true
      ? "exact"
      : options.normals === false
        ? "none"
        : options.normals;
  const normals = requested !== "none";
  const centerRows = options.centerRows ?? false;
  const prefix = options.prefix ?? "";
  const window = options.window ?? "all";
  if (prefix !== "" && !/^[A-Za-z](?:[A-Za-z0-9]|_(?!_))*$/.test(prefix)) {
    throw new Error(
      `compileRoute: '${prefix}' can't be a prefix (a letter, then letters, digits and single underscores)`,
    );
  }
  const steps = route.steps;
  const infos: CurvilinearInfo[] = [];
  const seen = new Map<string, number>();
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    if (step.kind !== "curvilinear") {
      continue;
    }
    const spec = curvilinearSpecOf(route, step);
    if (step.inverse) {
      return {
        ok: false,
        reason: `curvilinear step "${step.id}" runs through its inverse; only forward steps compile (the fitted lattice path takes it)`,
      };
    }
    if (spec.source === undefined) {
      return {
        ok: false,
        reason: `curvilinear step "${step.id}" has no restricted-JS source for the IR (its function is not in the subset); the fitted lattice path takes it`,
      };
    }
    let value: Program;
    let jacobian: Program | undefined;
    try {
      const unrolled = unrolledRowsProblem(spec, window === "all");
      if (unrolled !== undefined) {
        throw new Error(unrolled);
      }
      value = programOf(spec.source);
      if (value.outputs.length !== 3) {
        throw new Error(`it returns ${value.outputs.length} values, not 3`);
      }
      const read = columnsOf(value);
      if (read.length > 0) {
        const missing = read.find(
          (name) => columnRows(spec.tables, name) === undefined,
        );
        if (missing !== undefined) {
          throw new Error(
            `it reads table column '${missing}', which its spec has no rows for`,
          );
        }
        const problem = tableProblem(value, spec.tables);
        if (problem !== undefined) {
          throw new Error(problem);
        }
      }
      // A read of a constant row is a parameter from here on (`rowParams`).
      value = rowParamsOf(value);
      jacobian = normals ? jacobianOf(value) : undefined;
      if (readsTables(value)) {
        const columns = columnsOf(value);
        const tables = spec.tables;
        const reach: RowReach =
          window === "all"
            ? { all: (column) => columnRows(tables, column)!.length }
            : window;
        const tag =
          window === "all"
            ? `all:${columns.map((c) => columnRows(tables, c)!.length).join(",")}`
            : String(window);
        value = windowedOf(value, reach, tag);
        jacobian = jacobian && windowedOf(jacobian, reach, tag);
      }
    } catch (error) {
      return {
        ok: false,
        reason: `curvilinear step "${step.id}": ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    const declared = new Set(Object.keys(spec.params));
    const read = paramsOf(value);
    const undeclared = read.find((p) => !declared.has(p) && !isRowParam(p));
    if (undeclared !== undefined) {
      return {
        ok: false,
        reason: `curvilinear step "${step.id}" reads parameter '${undeclared}', which its spec does not declare`,
      };
    }
    const count = (seen.get(step.id) ?? 0) + 1;
    seen.set(step.id, count);
    const prefix = count === 1 ? step.id : `${step.id}#${count}`;
    const locals = [
      ...Object.keys(spec.params).filter((p) => read.includes(p)),
      ...read.filter(isRowParam),
    ];
    infos.push({
      j: infos.length,
      stepIndex: i,
      id: step.id,
      locals,
      keys: new Map(locals.map((p) => [p, `${prefix}.${p}`])),
      spec,
      value,
      jacobian,
      tables: readsTables(value),
      window: readsTables(value) && window !== "all" ? window : undefined,
      reach: readsTables(value)
        ? window === "all"
          ? `all:${columnsOf(value)
              .map((c) => columnRows(spec.tables, c)!.length)
              .join(",")}`
          : String(window)
        : "",
      normal: "none",
    });
  }
  chooseNormals(infos, requested);
  // Linear normals are per-draw CPU data: no df64 compute pass makes them.
  // Nor does it search tables yet: their center values come from the CPU.
  const linear = infos.some((info) => info.normal === "linear");
  const tables = infos.some((info) => info.tables);
  const keyOf = (compute: boolean) =>
    [
      route.shapeKey,
      hash(infos.map((info) => `${info.id}:${info.spec.source}`).join("\n")),
      `n${normals ? (linear ? infos.map((info) => info.normal[0]).join("") : 1) : 0}c${compute ? 1 : 0}${centerRows ? "r" : ""}`,
      ...(prefix === "" ? [] : [`p:${prefix}`]),
      ...(tables ? [`w:${infos.map((info) => info.reach).join(";")}`] : []),
    ].join("|");
  const wantsCompute = (options.centerCompute ?? true) && !linear && !tables;
  // The key with the pass, which says whether its uniforms were too big to bind.
  const withPass = keyOf(true);
  const centerCompute = wantsCompute && !bigCenterPass.has(withPass);
  const key = keyOf(centerCompute);
  let core = cache.get(key);
  if (!core) {
    const last = infos[infos.length - 1];
    // A last step with linear normals has its Jacobian frozen at the draw's
    // center, so none of its parameters is a uniform that changes with no
    // center work: they are all center-dependent.
    const candidates = new Set(
      last && last.normal !== "linear"
        ? (last.spec.separable ?? []).filter((p) => last.locals.includes(p))
        : [],
    );
    let plan: Plan;
    for (;;) {
      const attempt = buildPlan(route, infos, candidates);
      if (attempt instanceof Set) {
        for (const name of attempt) {
          candidates.delete(name);
        }
        continue;
      }
      plan = attempt;
      break;
    }
    core = assemble(
      key,
      plan,
      infos,
      normals,
      centerCompute,
      centerRows,
      prefix,
    );
    cache.set(key, core);
  }
  // A polygon of hundreds of vertices has more row parameters than the
  // center pass's uniform buffer can hold (hi and lo parts of each): its
  // draws' center values come from the CPU, as for a route with a table.
  if (
    centerCompute &&
    core.centerConstantsWgsl !== undefined &&
    core.centerUniforms(route, 1).byteLength > MAX_UNIFORM_BYTES
  ) {
    bigCenterPass.add(withPass);
    return compileRoute(route, options);
  }
  return bind(core, route);
}

function bind(core: Core, route: Route): CompiledRoute {
  const { glslText, ...rest } = core;
  return Object.defineProperties(
    {
      ...rest,
      centerConstants: (
        c: ArrayLike<number>,
        values?: ParamRecord,
        other?: Route,
        out?: Float32Array,
      ) => core.centerConstants(c, values, other ?? route, out),
      rowWindowShort: (c: ArrayLike<number>, radius: number, other?: Route) =>
        core.rowWindowShort(c, radius, other ?? route),
    },
    // Not enumerable: spreading, `toEqual` or a structured clone of a
    // compiled route doesn't run the GLSL emitter.
    {
      glsl: { get: () => glslText(false), enumerable: false },
      positionGlsl: { get: () => glslText(true), enumerable: false },
    },
  ) as CompiledRoute;
}

function buildPlan(
  route: Route,
  infos: readonly CurvilinearInfo[],
  separable: ReadonlySet<string>,
): Plan | Set<string> {
  const uniforms = new Records();
  const draw = new Records();
  const paramOffsets = new Map<string, number>();
  const eye = uniforms.alloc(12, "eye", 4);
  const out = draw.alloc(12, "out", 4);
  const last = infos[infos.length - 1];
  const sLocals = [...separable].sort();
  const outG = new Map<string, number>();
  for (const name of sLocals) {
    outG.set(name, draw.alloc(12, `outG:${last!.keys.get(name)}`, 4));
  }

  const links: Link[] = [];
  const demote = new Set<string>();
  route.steps.forEach((step, index) => {
    if (step.kind === "affine") {
      links.push({
        kind: "affine",
        index,
        uniform: uniforms.alloc(12, `affine${index}`, 4),
      });
      return;
    }
    const info = infos.find((candidate) => candidate.stepIndex === index)!;
    const set = info === last ? separable : new Set<string>();
    const makeHost = (tag: string): PassHost => ({
      drawSlots: (count) =>
        draw.alloc(count, `s${info.j}.${tag}${draw.floats}`),
      draw: (offset) => slot("c", offset),
      param(name) {
        const key = info.keys.get(name)!;
        let offset = paramOffsets.get(key);
        if (offset === undefined) {
          offset = uniforms.alloc(1, `param:${key}`);
          paramOffsets.set(key, offset);
        }
        return slot("u", offset);
      },
      uniformSlot: () =>
        uniforms.alloc(1, `s${info.j}.${tag}${uniforms.floats}`),
      uniform: (offset) => slot("u", offset),
    });
    const value = new ResidualPass(info.value, makeHost("v"), set);
    const valueOut = value.emit();
    let jac: ResidualPass | undefined;
    let jacOut: PassOutput[] | undefined;
    let linear: LinearFields | undefined;
    if (info.jacobian && info.normal === "exact") {
      jac = new ResidualPass(info.jacobian, makeHost("j"), set);
      jacOut = jac.emit();
    } else if (info.normal === "linear") {
      linear = {
        j0: draw.alloc(9, `s${info.j}.lj0`, 4),
        h0: draw.alloc(27, `s${info.j}.lh0`, 4),
      };
    }
    for (const pass of [value, jac]) {
      for (const name of pass?.demote ?? []) {
        demote.add(name);
      }
    }
    links.push({
      kind: "curvilinear",
      info,
      value,
      valueOut,
      jac,
      jacOut,
      linear,
    });
  });
  if (demote.size > 0) {
    return demote;
  }
  // A separable parameter scales a center value as large as the route's
  // output: the center term reads it as parts, the residual rules as a float.
  const paramParts = new Map<string, number>();
  for (const name of sLocals) {
    const key = last!.keys.get(name)!;
    if (!paramOffsets.has(key)) {
      paramOffsets.set(key, uniforms.alloc(1, `param:${key}`));
    }
    paramParts.set(key, uniforms.alloc(4, `paramParts:${key}`, 4));
  }
  return {
    uniforms,
    draw,
    paramOffsets,
    links,
    separable: sLocals,
    eye,
    out,
    outG,
    paramParts,
  };
}

const sum = (o: PassOutput) =>
  o.delta === "0.0" ? o.center : `(${o.center} + ${o.delta})`;

/**
 * Evaluates `pass`'s center values at `x` in float64 into `record`: with the
 * separable parameters at 0 for the stored value, and at 1 for each
 * derivative. Returns the outputs (at 0) and each parameter's derivative of them.
 */
function fillPass(
  pass: ResidualPass,
  x: ArrayLike<number>,
  local: ParamRecord,
  separable: readonly string[],
  record: Float32Array,
  tables: TableValues | undefined,
): { value: Float64Array; derivative: Map<string, Float64Array> } {
  const program = pass.centerProgram();
  const n = pass.outputs.length;
  const zeroed: Record<string, number> = { ...local };
  for (const name of separable) {
    zeroed[name] = 0;
  }
  const base = evaluate(program, x, zeroed, tables);
  pass.stored.forEach((s, k) => {
    record[s.offset] = base[n + k]!;
  });
  const derivative = new Map<string, Float64Array>();
  for (const name of separable) {
    const at = evaluate(program, x, { ...zeroed, [name]: 1 }, tables);
    pass.stored.forEach((s, k) => {
      const term = s.terms.indexOf(name);
      if (term >= 0) {
        record[s.offset + 1 + term] = at[n + k]! - base[n + k]!;
      }
    });
    derivative.set(
      name,
      Float64Array.from({ length: n }, (_, i) => at[i]! - base[i]!),
    );
  }
  return { value: Float64Array.from(base.slice(0, n)), derivative };
}

function assemble(
  key: string,
  plan: Plan,
  infos: readonly CurvilinearInfo[],
  normals: boolean,
  centerCompute: boolean,
  centerRows: boolean,
  prefix: string,
): Core {
  const last = infos[infos.length - 1];
  const uniformLayout = plan.uniforms.layout();
  const drawLayout = plan.draw.layout();
  const keyOf = (info: CurvilinearInfo, name: string) => info.keys.get(name)!;

  const separableKeys = last ? plan.separable.map((p) => keyOf(last, p)) : [];
  const dynamic: string[] = [];
  const uniformOnly: string[] = [];
  const approximate = new Set<string>();
  for (const link of plan.links) {
    if (link.kind !== "curvilinear") {
      continue;
    }
    const centered = new Set([
      ...paramsOf(link.value.centerProgram()),
      ...(link.jac ? paramsOf(link.jac.centerProgram()) : []),
      // A linear step's J and H at the center read what its function does.
      ...(link.linear ? paramsOf(jacobianOf(link.info.value)) : []),
    ]);
    for (const name of link.info.locals) {
      if (link.info === last && plan.separable.includes(name)) {
        continue;
      }
      (centered.has(name) ? dynamic : uniformOnly).push(keyOf(link.info, name));
    }
    for (const op of link.value.approximate) {
      approximate.add(op);
    }
    for (const op of link.jac?.approximate ?? []) {
      approximate.add(op);
    }
  }

  const wgsl = prefixNames(
    generateWgsl(plan, last, uniformLayout, drawLayout, normals),
    prefix,
    "wgsl",
  );
  const positionWgsl = prefixNames(
    generateWgsl(plan, last, uniformLayout, drawLayout, normals, true),
    prefix,
    "wgsl",
  );
  const glslMemo: (string | undefined)[] = [undefined, undefined];
  const glslText = (positionsOnly: boolean): string =>
    (glslMemo[positionsOnly ? 1 : 0] ??= prefixNames(
      generateGlsl(
        plan,
        last,
        uniformLayout,
        drawLayout,
        normals,
        positionsOnly,
      ),
      prefix,
      "glsl",
    ));

  const paramList = infos.flatMap((info) =>
    info.locals.map((name) => ({ info, name, key: keyOf(info, name) })),
  );
  const paramValues = (route: Route): ParamRecord => {
    const values: Record<string, number> = {};
    const graph = route.from.graph;
    for (const info of infos) {
      const node = (route.steps[info.stepIndex] as CurvilinearStep).node;
      const held = graph.values(node, route.view);
      for (const name of info.locals) {
        values[keyOf(info, name)] = isRowParam(name)
          ? rowParamValue(name, tablesOfStep(route, info))
          : (held[name] ?? info.spec.params[name]!);
      }
    }
    return values;
  };
  /** The tables the step at `info` reads, from the route's own spec (the program is shared). */
  const tablesOf = (
    route: Route,
    info: CurvilinearInfo,
  ): TableValues | undefined =>
    info.tables
      ? curvilinearSpecOf(route, route.steps[info.stepIndex] as CurvilinearStep)
          .tables
      : undefined;
  const localValues = (info: CurvilinearInfo, values: ParamRecord) => {
    const local: Record<string, number> = {};
    for (const name of info.locals) {
      local[name] = values[keyOf(info, name)]!;
    }
    return local;
  };

  const fillUniforms = (
    route: Route,
    into?: Float32Array,
    eye?: ArrayLike<number>,
  ): Float32Array => {
    const buffer = into ?? new Float32Array(uniformLayout.floats);
    const steps = route.steps;
    const values = paramValues(route);
    for (let a = 0; a < 3; a++) {
      fixParts(eye?.[a] ?? 0, buffer, plan.eye + 4 * a);
    }
    for (const link of plan.links) {
      if (link.kind === "affine") {
        const m = (steps[link.index] as AffineStep).matrix;
        for (let col = 0; col < 3; col++) {
          for (let row = 0; row < 3; row++) {
            buffer[link.uniform + 4 * col + row] = m[4 * col + row]!;
          }
          buffer[link.uniform + 4 * col + 3] = 0;
        }
      }
    }
    for (const [k, offset] of plan.paramOffsets) {
      buffer[offset] = values[k]!;
    }
    for (const [k, offset] of plan.paramParts) {
      fixParts(values[k]!, buffer, offset);
    }
    for (const link of plan.links) {
      if (link.kind !== "curvilinear") {
        continue;
      }
      const local = localValues(link.info, values);
      for (const pass of [link.value, link.jac]) {
        if (pass && pass.derived.length > 0) {
          const result = evaluate(
            pass.uniformProgram(),
            [0, 0, 0],
            local,
            tablesOf(route, link.info),
          );
          pass.derived.forEach((d, i) => {
            buffer[d.offset] = result[i]!;
          });
        }
      }
    }
    return buffer;
  };

  /** The box about `x` reaching `half` along each axis. */
  const boxOf = (x: readonly number[], half: readonly number[]) => ({
    min: x.map((v, a) => v - half[a]!),
    max: x.map((v, a) => v + half[a]!),
  });

  const rowWindowShort: Core["rowWindowShort"] = (
    drawCenterLocal,
    radius,
    route,
  ) => {
    if (!infos.some((info) => info.window !== undefined)) {
      return undefined;
    }
    const steps = route.steps;
    const values = paramValues(route);
    // The draw's box, carried through the route: affine steps exactly (the
    // box of the image of a box), curvilinear ones by intervals.
    let x = [drawCenterLocal[0]!, drawCenterLocal[1]!, drawCenterLocal[2]!];
    let half = [radius, radius, radius];
    for (const link of plan.links) {
      if (link.kind === "affine") {
        const m = (steps[link.index] as AffineStep).matrix;
        const nx = [0, 0, 0];
        const nh = [0, 0, 0];
        for (let r = 0; r < 3; r++) {
          nx[r] =
            m[r]! * x[0]! + m[4 + r]! * x[1]! + m[8 + r]! * x[2]! + m[12 + r]!;
          nh[r] =
            Math.abs(m[r]!) * half[0]! +
            Math.abs(m[4 + r]!) * half[1]! +
            Math.abs(m[8 + r]!) * half[2]!;
        }
        x = nx;
        half = nh;
        continue;
      }
      const info = link.info;
      const local = localValues(info, values);
      const tables = tablesOf(route, info);
      const box = boxOf(x, half);
      if (info.window !== undefined) {
        for (const e of info.value.eqns) {
          if (
            e.op !== "cesium/search" ||
            info.value.eqns[e.args[1]!]!.op === "const"
          ) {
            continue;
          }
          const keyOnly = Builder.from(info.value).program({
            key: e.args[1]!,
          });
          const column =
            info.value.inputs[info.value.eqns[e.args[0]!]!.index!]!.name;
          const rows = columnRows(tables, column)!;
          const center = searchRows(
            rows,
            evaluate(keyOnly, x, local, tables)[0]!,
          );
          const [range] = evaluateInterval(keyOnly, box, local, tables);
          const reach = Math.max(
            center - searchRows(rows, range!.lo),
            searchRows(rows, range!.hi) - center,
          );
          if (!(reach <= info.window)) {
            return `curvilinear step "${info.id}": the draw reaches ${reach} rows of '${column}' either side of its center's, past the row window of ${info.window}`;
          }
        }
      }
      const out = evaluateInterval(info.value, box, local, tables);
      const at = evaluate(info.value, x, local, tables);
      half = at.map((v, a) =>
        Math.max(Math.abs(out[a]!.hi - v), Math.abs(v - out[a]!.lo)),
      );
      x = at;
    }
    return undefined;
  };

  const centerConstants: Core["centerConstants"] = (
    drawCenterLocal,
    given,
    route,
    into,
  ) => {
    const record = into ?? new Float32Array(drawLayout.floats);
    const steps = route.steps;
    const values = given ?? paramValues(route);
    const x = new Float64Array([
      drawCenterLocal[0]!,
      drawCenterLocal[1]!,
      drawCenterLocal[2]!,
    ]);
    const moved = new Float64Array(3);
    let g = new Map<string, Float64Array>();
    for (const link of plan.links) {
      if (link.kind === "affine") {
        const m = (steps[link.index] as AffineStep).matrix;
        for (let r = 0; r < 3; r++) {
          moved[r] =
            m[r]! * x[0]! + m[4 + r]! * x[1]! + m[8 + r]! * x[2]! + m[12 + r]!;
        }
        x.set(moved);
        g = new Map(
          [...g].map(([name, v]) => [
            name,
            Float64Array.from(
              { length: 3 },
              (_, r) => m[r]! * v[0]! + m[4 + r]! * v[1]! + m[8 + r]! * v[2]!,
            ),
          ]),
        );
        continue;
      }
      const local = localValues(link.info, values);
      const separable = link.info === last ? plan.separable : [];
      const tables = tablesOf(route, link.info);
      const result = fillPass(link.value, x, local, separable, record, tables);
      if (link.jac) {
        fillPass(link.jac, x, local, separable, record, tables);
      }
      if (link.linear) {
        // J and its change along each axis at the step's input center, in float64.
        const jv = evaluate(jacobianOf(link.info.value), x, local, tables);
        const hv = evaluate(hessianOf(link.info.value), x, local, tables);
        for (let k = 0; k < 9; k++) {
          record[link.linear.j0 + k] = jv[k]!;
        }
        for (let a = 0; a < 3; a++) {
          for (let i = 0; i < 3; i++) {
            for (let k = 0; k < 3; k++) {
              record[link.linear.h0 + 9 * a + 3 * i + k] =
                hv[9 * i + 3 * k + a]!;
            }
          }
        }
      }
      x.set(result.value);
      if (link.info === last) {
        g = result.derivative;
      }
    }
    for (let a = 0; a < 3; a++) {
      fixParts(x[a]!, record, plan.out + 4 * a);
    }
    for (const [name, offset] of plan.outG) {
      const v = g.get(name);
      for (let a = 0; a < 3; a++) {
        fixParts(v?.[a] ?? 0, record, offset + 4 * a);
      }
    }
    return record;
  };

  const compute = centerCompute
    ? centerShader(plan, infos, drawLayout.floats, paramList, centerRows)
    : undefined;

  return {
    ok: true,
    key,
    wgsl,
    positionWgsl,
    glslText,
    prefix,
    uniformsLayout: uniformLayout,
    perDrawLayout: drawLayout,
    dynamicParams: dynamic,
    separableParams: separableKeys,
    uniformParams: uniformOnly,
    approximations: [...approximate].sort(),
    centerConstantsWgsl: compute?.wgsl,
    centerBindings: { uniforms: 0, centers: 1, records: 2, rows: 3 },
    paramValues,
    steps: infos.map((info) => ({
      stepIndex: info.stepIndex,
      id: info.id,
      locals: info.locals,
      keys: info.keys,
      value: info.value,
      jacobian: info.jacobian,
    })),
    normalModes: infos.map((info) => info.normal),
    fillUniforms,
    centerConstants,
    rowWindowShort,
    centerUniforms(route, count, given, into) {
      if (!compute) {
        throw new Error("compileRoute: built with centerCompute: false");
      }
      const buffer = into ?? new Float32Array(compute.uniformFloats);
      new Uint32Array(buffer.buffer, buffer.byteOffset, 1)[0] = count;
      const values = given ?? paramValues(route);
      paramList.forEach((p, i) => {
        const [hi, lo] = splitDouble(values[p.key]!);
        buffer[4 + 2 * i] = hi;
        buffer[4 + 2 * i + 1] = lo;
      });
      const steps = route.steps;
      for (const link of plan.links) {
        if (link.kind === "affine") {
          const m = (steps[link.index] as AffineStep).matrix;
          const base = compute.affine.get(link.index)!;
          for (let e = 0; e < 16; e++) {
            const [hi, lo] = splitDouble(m[e]!);
            buffer[base + e] = hi;
            buffer[base + 16 + e] = lo;
          }
        }
      }
      return buffer;
    },
    packCenters(centers) {
      const buffer = new Float32Array(8 * centers.length);
      centers.forEach((c, i) => {
        for (let a = 0; a < 3; a++) {
          const [hi, lo] = splitDouble(c[a]!);
          buffer[8 * i + a] = hi;
          buffer[8 * i + 4 + a] = lo;
        }
      });
      return buffer;
    },
  };
}

/**
 * The center term's axis `a` (the same text in WGSL and GLSL ES): F(c) less
 * the eye, plus each separable parameter times its derivative, summed as
 * integers by centerTerm.ts's helpers.
 */
function centerSum(
  plan: Plan,
  last: CurvilinearInfo | undefined,
  a: number,
): string {
  const vec = (base: string, offset: number) => `${base}.v${(offset >> 2) + a}`;
  let sum = `tg_diff(${vec("c", plan.out)}, ${vec("u", plan.eye)})`;
  for (const name of plan.separable) {
    const s = plan.paramParts.get(last!.keys.get(name)!)!;
    sum = `tg_addMul(${sum}, u.v${s >> 2}, ${vec("c", plan.outG.get(name)!)})`;
  }
  return `tg_value(${sum})`;
}

function generateWgsl(
  plan: Plan,
  last: CurvilinearInfo | undefined,
  uniformLayout: RecordLayout,
  drawLayout: RecordLayout,
  normals: boolean,
  positionsOnly = false,
): string {
  const out: string[] = [
    `struct DrawCenter {`,
    ...members(drawLayout.floats),
    `}`,
    ``,
    `struct RouteUniforms {`,
    ...members(uniformLayout.floats),
    `}`,
    RESIDUAL_WGSL,
  ];
  const linear = (offset: number) =>
    `mat3x3f(${slot3("u", offset)}, ${slot3("u", offset + 4)}, ${slot3("u", offset + 8)})`;
  out.push(CENTER_TERM_WGSL);
  const component = (a: number) => centerSum(plan, last, a);
  out.push(
    `// The route's value at the draw center minus the eye, in float32 from integer sums.`,
    `fn tgCenter(c: DrawCenter, u: RouteUniforms) -> vec3f {`,
    `  return vec3f(${component(0)}, ${component(1)}, ${component(2)});`,
    `}`,
    ``,
  );
  const center = "tgCenter(c, u)";
  for (const link of plan.links) {
    if (link.kind !== "curvilinear") {
      continue;
    }
    const { j } = link.info;
    out.push(
      `// step ${j}: ${link.info.id}`,
      `fn tgStep${j}(dIn: vec3f, c: DrawCenter, u: RouteUniforms) -> vec3f {`,
      ...link.value.lines,
      `  return vec3f(${link.valueOut.map((o) => o.delta).join(", ")});`,
      `}`,
      ``,
    );
    if (positionsOnly) {
      continue;
    }
    if (link.jac) {
      const j9 = link.jacOut!.map(sum);
      const column = (col: number) =>
        `vec3f(${j9[col]}, ${j9[3 + col]}, ${j9[6 + col]})`;
      out.push(
        `fn tgJac${j}(dIn: vec3f, c: DrawCenter, u: RouteUniforms) -> mat3x3f {`,
        ...link.jac.lines,
        `  return mat3x3f(${column(0)}, ${column(1)}, ${column(2)});`,
        `}`,
        ``,
      );
    } else if (link.linear) {
      // J at the draw center and its first-order change in the offset `dIn`:
      // J0 + dIn.x dJ/dx + dIn.y dJ/dy + dIn.z dJ/dz, each row-major (row i, column k).
      const { j0, h0 } = link.linear;
      const entry = (i: number, k: number) =>
        `(${slot("c", j0 + 3 * i + k)} + dIn.x * ${slot("c", h0 + 3 * i + k)} + dIn.y * ${slot("c", h0 + 9 + 3 * i + k)} + dIn.z * ${slot("c", h0 + 18 + 3 * i + k)})`;
      const column = (k: number) =>
        `vec3f(${entry(0, k)}, ${entry(1, k)}, ${entry(2, k)})`;
      out.push(
        `// step ${j}'s Jacobian: linear in the offset from the draw center.`,
        `fn tgJacLinear${j}(dIn: vec3f, c: DrawCenter) -> mat3x3f {`,
        `  return mat3x3f(${column(0)}, ${column(1)}, ${column(2)});`,
        `}`,
        ``,
      );
    }
  }

  const body: string[] = ["  var d: vec3f = pLocal;"];
  const bodyJ: string[] = [
    "  var d: vec3f = pLocal;",
    "  var jt: mat3x3f = mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);",
  ];
  for (const link of plan.links) {
    if (link.kind === "affine") {
      body.push(`  d = ${linear(link.uniform)} * d;`);
      bodyJ.push(
        `  d = ${linear(link.uniform)} * d;`,
        `  jt = ${linear(link.uniform)} * jt;`,
      );
    } else {
      body.push(`  d = tgStep${link.info.j}(d, c, u);`);
      if (link.jac) {
        bodyJ.push(`  jt = tgJac${link.info.j}(d, c, u) * jt;`);
      } else if (link.linear) {
        bodyJ.push(`  jt = tgJacLinear${link.info.j}(d, c) * jt;`);
      }
      bodyJ.push(`  d = tgStep${link.info.j}(d, c, u);`);
    }
  }
  out.push(
    `fn transformPoint(pLocal: vec3f, c: DrawCenter, u: RouteUniforms) -> vec3f {`,
    ...body,
    `  return ${center} + d;`,
    `}`,
    ``,
  );
  if (positionsOnly) {
    out.push(
      `fn tgRoute(pLocal: vec3f, c: DrawCenter, u: RouteUniforms, jOut: ptr<function, mat3x3f>) -> vec3f {`,
      ...body,
      `  *jOut = mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);`,
      `  return ${center} + d;`,
      `}`,
      ``,
    );
  } else if (normals) {
    out.push(
      `fn tgRoute(pLocal: vec3f, c: DrawCenter, u: RouteUniforms, jOut: ptr<function, mat3x3f>) -> vec3f {`,
      ...bodyJ,
      `  *jOut = jt;`,
      `  return ${center} + d;`,
      `}`,
      ``,
      `fn routeJacobian(pLocal: vec3f, c: DrawCenter, u: RouteUniforms) -> mat3x3f {`,
      `  var j: mat3x3f;`,
      `  tgRoute(pLocal, c, u, &j);`,
      `  return j;`,
      `}`,
      ``,
      `// The cofactor matrix det(M) M^-T: maps a surface normal through M.`,
      `fn tgCofactor(m: mat3x3f) -> mat3x3f {`,
      `  return mat3x3f(cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1]));`,
      `}`,
      ``,
      `fn transformNormal(nLocal: vec3f, pLocal: vec3f, c: DrawCenter, u: RouteUniforms) -> vec3f {`,
      `  return normalize(tgCofactor(routeJacobian(pLocal, c, u)) * nLocal);`,
      `}`,
      ``,
      `// The normal made perpendicular to the transformed tangent (Gram-Schmidt).`,
      `fn transformNormalTangent(nLocal: vec3f, tLocal: vec3f, pLocal: vec3f, c: DrawCenter, u: RouteUniforms) -> vec3f {`,
      `  let j = routeJacobian(pLocal, c, u);`,
      `  let t = normalize(j * tLocal);`,
      `  let n = tgCofactor(j) * nLocal;`,
      `  return normalize(n - t * dot(n, t));`,
      `}`,
      ``,
      `struct TransformedVertex {`,
      `  position: vec3f,`,
      `  normal: vec3f,`,
      `}`,
      ``,
      `fn transformVertex(pLocal: vec3f, nLocal: vec3f, c: DrawCenter, u: RouteUniforms) -> TransformedVertex {`,
      `  var j: mat3x3f;`,
      `  let position = tgRoute(pLocal, c, u, &j);`,
      `  return TransformedVertex(position, normalize(tgCofactor(j) * nLocal));`,
      `}`,
      ``,
    );
  }
  return withMathHelpers(out.join("\n"), "wgsl");
}

/**
 * `generateWgsl`'s module in GLSL ES 3.00: the same structs, functions and
 * statements in the same order, reading the same slots.
 */
function generateGlsl(
  plan: Plan,
  last: CurvilinearInfo | undefined,
  uniformLayout: RecordLayout,
  drawLayout: RecordLayout,
  normals: boolean,
  positionsOnly = false,
): string {
  const vec4s = (floats: number) =>
    Array.from({ length: floats / 4 }, (_, i) => `  vec4 v${i};`);
  const out: string[] = [
    `struct DrawCenter {`,
    ...vec4s(drawLayout.floats),
    `};`,
    ``,
    `struct RouteUniforms {`,
    ...vec4s(uniformLayout.floats),
    `};`,
    RESIDUAL_GLSL,
    CENTER_TERM_GLSL,
  ];
  const linear = (offset: number) =>
    `mat3(${slot3("u", offset)}, ${slot3("u", offset + 4)}, ${slot3("u", offset + 8)})`;
  const component = (a: number) => centerSum(plan, last, a);
  out.push(
    `// The route's value at the draw center minus the eye, in float32 from integer sums.`,
    `vec3 tgCenter(DrawCenter c, RouteUniforms u) {`,
    `  return vec3(${component(0)}, ${component(1)}, ${component(2)});`,
    `}`,
    ``,
  );
  const center = "tgCenter(c, u)";
  for (const link of plan.links) {
    if (link.kind !== "curvilinear") {
      continue;
    }
    const { j } = link.info;
    out.push(
      `// step ${j}: ${link.info.id}`,
      `vec3 tgStep${j}(vec3 dIn, DrawCenter c, RouteUniforms u) {`,
      ...link.value.glslLines(),
      `  return vec3(${link.valueOut.map((o) => o.delta).join(", ")});`,
      `}`,
      ``,
    );
    if (positionsOnly) {
      continue;
    }
    if (link.jac) {
      const j9 = link.jacOut!.map(sum);
      const column = (col: number) =>
        `vec3(${j9[col]}, ${j9[3 + col]}, ${j9[6 + col]})`;
      out.push(
        `mat3 tgJac${j}(vec3 dIn, DrawCenter c, RouteUniforms u) {`,
        ...link.jac.glslLines(),
        `  return mat3(${column(0)}, ${column(1)}, ${column(2)});`,
        `}`,
        ``,
      );
    } else if (link.linear) {
      const { j0, h0 } = link.linear;
      const entry = (i: number, k: number) =>
        `(${slot("c", j0 + 3 * i + k)} + dIn.x * ${slot("c", h0 + 3 * i + k)} + dIn.y * ${slot("c", h0 + 9 + 3 * i + k)} + dIn.z * ${slot("c", h0 + 18 + 3 * i + k)})`;
      const column = (k: number) =>
        `vec3(${entry(0, k)}, ${entry(1, k)}, ${entry(2, k)})`;
      out.push(
        `// step ${j}'s Jacobian: linear in the offset from the draw center.`,
        `mat3 tgJacLinear${j}(vec3 dIn, DrawCenter c) {`,
        `  return mat3(${column(0)}, ${column(1)}, ${column(2)});`,
        `}`,
        ``,
      );
    }
  }

  const identity = "mat3(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0)";
  const body: string[] = ["  vec3 d = pLocal;"];
  const bodyJ: string[] = ["  vec3 d = pLocal;", `  mat3 jt = ${identity};`];
  for (const link of plan.links) {
    if (link.kind === "affine") {
      body.push(`  d = ${linear(link.uniform)} * d;`);
      bodyJ.push(
        `  d = ${linear(link.uniform)} * d;`,
        `  jt = ${linear(link.uniform)} * jt;`,
      );
    } else {
      body.push(`  d = tgStep${link.info.j}(d, c, u);`);
      if (link.jac) {
        bodyJ.push(`  jt = tgJac${link.info.j}(d, c, u) * jt;`);
      } else if (link.linear) {
        bodyJ.push(`  jt = tgJacLinear${link.info.j}(d, c) * jt;`);
      }
      bodyJ.push(`  d = tgStep${link.info.j}(d, c, u);`);
    }
  }
  out.push(
    `vec3 transformPoint(vec3 pLocal, DrawCenter c, RouteUniforms u) {`,
    ...body,
    `  return ${center} + d;`,
    `}`,
    ``,
  );
  if (positionsOnly) {
    out.push(
      `vec3 tgRoute(vec3 pLocal, DrawCenter c, RouteUniforms u, out mat3 jOut) {`,
      ...body,
      `  jOut = ${identity};`,
      `  return ${center} + d;`,
      `}`,
      ``,
    );
  } else if (normals) {
    out.push(
      `vec3 tgRoute(vec3 pLocal, DrawCenter c, RouteUniforms u, out mat3 jOut) {`,
      ...bodyJ,
      `  jOut = jt;`,
      `  return ${center} + d;`,
      `}`,
      ``,
      `mat3 routeJacobian(vec3 pLocal, DrawCenter c, RouteUniforms u) {`,
      `  mat3 j;`,
      `  tgRoute(pLocal, c, u, j);`,
      `  return j;`,
      `}`,
      ``,
      `// The cofactor matrix det(M) M^-T: maps a surface normal through M.`,
      `mat3 tgCofactor(mat3 m) {`,
      `  return mat3(cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1]));`,
      `}`,
      ``,
      `vec3 transformNormal(vec3 nLocal, vec3 pLocal, DrawCenter c, RouteUniforms u) {`,
      `  return normalize(tgCofactor(routeJacobian(pLocal, c, u)) * nLocal);`,
      `}`,
      ``,
      `// The normal made perpendicular to the transformed tangent (Gram-Schmidt).`,
      `vec3 transformNormalTangent(vec3 nLocal, vec3 tLocal, vec3 pLocal, DrawCenter c, RouteUniforms u) {`,
      `  mat3 j = routeJacobian(pLocal, c, u);`,
      `  vec3 t = normalize(j * tLocal);`,
      `  vec3 n = tgCofactor(j) * nLocal;`,
      `  return normalize(n - t * dot(n, t));`,
      `}`,
      ``,
      `struct TransformedVertex {`,
      `  vec3 position;`,
      `  vec3 normal;`,
      `};`,
      ``,
      `TransformedVertex transformVertex(vec3 pLocal, vec3 nLocal, DrawCenter c, RouteUniforms u) {`,
      `  mat3 j;`,
      `  vec3 position = tgRoute(pLocal, c, u, j);`,
      `  return TransformedVertex(position, normalize(tgCofactor(j) * nLocal));`,
      `}`,
      ``,
    );
  }
  return withMathHelpers(out.join("\n"), "glsl");
}

/**
 * `code` with `prefix` before every name it declares at module scope (its
 * structs and functions), wherever the name is used. Struct members (`c.v3`)
 * and locals keep theirs.
 */
function prefixNames(
  code: string,
  prefix: string,
  lang: "wgsl" | "glsl",
): string {
  if (prefix === "") {
    return code;
  }
  const declared = new Set<string>();
  const patterns =
    lang === "wgsl"
      ? [/^(?:fn|struct) ([A-Za-z_]\w*)/gm]
      : [/^struct ([A-Za-z_]\w*)/gm, /^[A-Za-z_]\w* ([A-Za-z_]\w*)\(/gm];
  for (const pattern of patterns) {
    for (const m of code.matchAll(pattern)) {
      declared.add(m[1]!);
    }
  }
  return code.replace(/(?<![.\w])[A-Za-z_]\w*(?!\w)/g, (word) =>
    declared.has(word) ? `${prefix}${word}` : word,
  );
}

interface CenterShader {
  readonly wgsl: string;
  readonly uniformFloats: number;
  readonly affine: ReadonlyMap<number, number>;
}

/**
 * The compute shader that fills every draw's record in df64: the same chain
 * as `centerConstants`, with each program's nodes emitted by `emitDf64`.
 */
function centerShader(
  plan: Plan,
  infos: readonly CurvilinearInfo[],
  recordFloats: number,
  paramList: readonly { info: CurvilinearInfo; name: string; key: string }[],
  centerRows: boolean,
): CenterShader {
  const last = infos[infos.length - 1];
  let cursor = Math.ceil((4 + 2 * paramList.length) / 4) * 4;
  const affine = new Map<number, number>();
  for (const link of plan.links) {
    if (link.kind === "affine") {
      affine.set(link.index, cursor);
      cursor += 32;
    }
  }
  const uniformFloats = cursor;
  const uf = (offset: number) => slot("cu", offset);
  const paramIndex = (info: CurvilinearInfo, name: string) =>
    paramList.findIndex((p) => p.info === info && p.name === name);

  const out: string[] = [
    DF64_WGSL,
    CENTER_PARTS_WGSL,
    `struct CenterUniforms {`,
    ...members(uniformFloats),
    `}`,
    ``,
    `@group(0) @binding(0) var<uniform> cu: CenterUniforms;`,
    `@group(0) @binding(1) var<storage, read> centers: array<f32>;`,
    `@group(0) @binding(2) var<storage, read_write> records: array<f32>;`,
    ...(centerRows
      ? [`@group(0) @binding(3) var<storage, read> rows: array<u32>;`]
      : []),
    ``,
  ];
  const evalFn = (name: string, pass: ResidualPass, info: CurvilinearInfo) => {
    const program = pass.centerProgram();
    const local = new Map(info.locals.map((n, i) => [n, i]));
    const { lines, ref } = emitDf64(
      program,
      {
        pos: (axis) => `x${axis}`,
        param: (n) => `P[${local.get(n)}]`,
      },
      "e",
    );
    const outputs = program.outputs.map((o) => ref(o.id));
    out.push(
      `fn ${name}(x0: vec2f, x1: vec2f, x2: vec2f, P: array<vec2f, ${Math.max(1, info.locals.length)}>) -> array<vec2f, ${outputs.length}> {`,
      ...lines,
      `  return array<vec2f, ${outputs.length}>(${outputs.join(", ")});`,
      `}`,
      ``,
    );
  };
  for (const link of plan.links) {
    if (link.kind === "curvilinear") {
      evalFn(`tgcValue${link.info.j}`, link.value, link.info);
      if (link.jac) {
        evalFn(`tgcJac${link.info.j}`, link.jac, link.info);
      }
    }
  }

  const main: string[] = [
    `@compute @workgroup_size(64)`,
    `fn centerConstants(@builtin(global_invocation_id) gid: vec3u) {`,
    `  let i = gid.x;`,
    `  if (i >= bitcast<u32>(${uf(0)})) {`,
    `    return;`,
    `  }`,
    centerRows ? `  let rb = rows[i];` : `  let rb = i * ${recordFloats}u;`,
    `  var x0 = vec2f(centers[8u * i], centers[8u * i + 4u]);`,
    `  var x1 = vec2f(centers[8u * i + 1u], centers[8u * i + 5u]);`,
    `  var x2 = vec2f(centers[8u * i + 2u], centers[8u * i + 6u]);`,
  ];
  const zero = "vec2f(0.0)";
  for (const name of plan.separable) {
    for (let a = 0; a < 3; a++) {
      main.push(`  var g_${name}_${a}: vec2f = ${zero};`);
    }
  }
  const store = (offset: number, value: string) =>
    `    records[rb + ${offset}u] = ${value};`;
  for (const link of plan.links) {
    if (link.kind === "affine") {
      const base = affine.get(link.index)!;
      const m = (r: number, c: number) =>
        `vec2f(${uf(base + 4 * c + r)}, ${uf(base + 16 + 4 * c + r)})`;
      main.push(`  {`);
      for (let r = 0; r < 3; r++) {
        main.push(
          `    let n${r} = df_add(df_add(df_add(df_mul(${m(r, 0)}, x0), df_mul(${m(r, 1)}, x1)), df_mul(${m(r, 2)}, x2)), ${m(r, 3)});`,
        );
      }
      if (last && link.index > last.stepIndex) {
        for (const name of plan.separable) {
          for (let r = 0; r < 3; r++) {
            main.push(
              `    let ng${name}${r} = df_add(df_add(df_mul(${m(r, 0)}, g_${name}_0), df_mul(${m(r, 1)}, g_${name}_1)), df_mul(${m(r, 2)}, g_${name}_2));`,
            );
          }
        }
      }
      main.push(`    x0 = n0;`, `    x1 = n1;`, `    x2 = n2;`);
      if (last && link.index > last.stepIndex) {
        for (const name of plan.separable) {
          for (let r = 0; r < 3; r++) {
            main.push(`    g_${name}_${r} = ng${name}${r};`);
          }
        }
      }
      main.push(`  }`);
      continue;
    }
    const { info } = link;
    const isLast = info === last;
    const separable = isLast ? plan.separable : [];
    const np = Math.max(1, info.locals.length);
    main.push(`  {`, `    var P: array<vec2f, ${np}>;`);
    info.locals.forEach((name, k) => {
      const at = 4 + 2 * paramIndex(info, name);
      main.push(`    P[${k}] = vec2f(${uf(at)}, ${uf(at + 1)});`);
    });
    const index = (name: string) => info.locals.indexOf(name);
    for (const name of separable) {
      main.push(`    P[${index(name)}] = ${zero};`);
    }
    const passes: [string, ResidualPass][] = [["Value", link.value]];
    if (link.jac) {
      passes.push(["Jac", link.jac]);
    }
    for (const [kind, pass] of passes) {
      const fn = `tgc${kind}${info.j}`;
      const n = pass.outputs.length;
      main.push(`    let r${kind} = ${fn}(x0, x1, x2, P);`);
      pass.stored.forEach((s, k) => {
        main.push(store(s.offset, `r${kind}[${n + k}].x`));
      });
    }
    for (const name of separable) {
      main.push(`    P[${index(name)}] = vec2f(1.0, 0.0);`);
      for (const [kind, pass] of passes) {
        const fn = `tgc${kind}${info.j}`;
        const n = pass.outputs.length;
        const q = `q${kind}_${name}`;
        main.push(`    let ${q} = ${fn}(x0, x1, x2, P);`);
        pass.stored.forEach((s, k) => {
          const term = s.terms.indexOf(name);
          if (term >= 0) {
            main.push(
              store(
                s.offset + 1 + term,
                `df_sub(${q}[${n + k}], r${kind}[${n + k}]).x`,
              ),
            );
          }
        });
        if (kind === "Value") {
          for (let a = 0; a < 3; a++) {
            main.push(`    g_${name}_${a} = df_sub(${q}[${a}], rValue[${a}]);`);
          }
        }
      }
      main.push(`    P[${index(name)}] = ${zero};`);
    }
    main.push(
      `    x0 = rValue[0];`,
      `    x1 = rValue[1];`,
      `    x2 = rValue[2];`,
    );
    main.push(`  }`);
  }
  // The center term's values as its parts (centerTerm.ts), a vec4 an axis.
  const parts = (offset: number, value: string) => {
    main.push(`  {`, `    let p = tgc_parts(${value});`);
    for (let e = 0; e < 4; e++) {
      main.push(`    records[rb + ${offset + e}u] = p.${COMPONENT[e]};`);
    }
    main.push(`  }`);
  };
  for (let a = 0; a < 3; a++) {
    parts(plan.out + 4 * a, `x${a}`);
  }
  for (const name of plan.separable) {
    for (let a = 0; a < 3; a++) {
      parts(plan.outG.get(name)! + 4 * a, `g_${name}_${a}`);
    }
  }
  main.push(`}`, ``);
  out.push(...main);
  return {
    wgsl: withDf64MathHelpers(out.join("\n")),
    uniformFloats,
    affine,
  };
}
