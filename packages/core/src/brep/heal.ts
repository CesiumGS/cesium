// Healing as a module (CS-304, docs/design/breps-and-geometry-queries.md,
// "Order", step 8): a seam a source calls with each form it reads, and the
// first module behind it. The engine never models geometry, so healing here
// means making a form that a file got slightly wrong usable as it stands,
// and saying what changed. A kernel's healer (SMLib's `SmApiHealBrep`, or a
// host's own) goes behind the same seam: it takes a form and gives one back,
// with a report.
//
// `toleranceHealer` is the kernel-neutral module: SMLib's "fix tolerance
// sizes" step, on the form. It measures each edge's and vertex's gaps as the
// validator does (`measureGaps`) and widens a tolerance to cover its gap
// when the gap is within a limit: a multiple of the source's own tolerance,
// and never past 1% of the b-rep's extent. It moves no geometry and changes
// no topology; gaps past the limit stay, and the validator's findings after
// healing say where. Lengths are meters.
//
// Healing a file's form is work the file drives, so it is charged to the
// read's `ContentBudget`, which the context carries: the healer's measuring
// and validating, and the seam's copy of the form and its validation of the
// result. Past the budget, a `ContentLimitError` stops the whole read.
import type { BrepForm } from "./form.ts";
import { measureGaps, validateBrep, type BrepProblem } from "./validate.ts";
import { ContentLimitError, type ContentBudget } from "../io/contentLimits.ts";

/**
 * What a healer is told about the form it heals.
 *
 * @experimental
 */
export interface BrepHealContext {
  /** The tolerance the source states for this b-rep, m: USD's `brep:intersectTol3d`, in meters. */
  readonly tolerance: number;
  /**
   * The read's work budget, when the form came from a file: a healer charges
   * the work the form drives to it, and stops with its `ContentLimitError`.
   */
  readonly budget?: ContentBudget;
}

/**
 * One change a healer made.
 *
 * @experimental
 */
export interface BrepHealChange {
  readonly kind: "edgeTolerance" | "vertexTolerance";
  /** The edge or vertex. */
  readonly index: number;
  /** Its tolerance before and after, m. */
  readonly from: number;
  readonly to: number;
}

/**
 * What a healer did to one form.
 *
 * @experimental
 */
export interface BrepHealReport {
  /** The healer's name, as it gives it. */
  readonly healer: string;
  readonly changes: readonly BrepHealChange[];
  /** The validator's findings on the healed form: what healing left. */
  readonly remaining: readonly BrepProblem[];
  /** Why the healer failed, when it threw or gave back something that isn't a form and a report: the form is then the one it was given. */
  readonly failed?: string;
}

/**
 * A healed form and what was done to it.
 *
 * @experimental
 */
export interface BrepHealResult {
  readonly form: BrepForm;
  readonly report: BrepHealReport;
}

/**
 * The healing seam: a module that takes a form a source read and gives back
 * one it may have repaired, never the same object changed. It may run in a
 * worker (a kernel's healer), so it may answer with a promise. Through the
 * seam (a source's `heal` option) it is given a copy of the form, and the
 * seam checks what it gives back and validates it again, so a healer that
 * throws or misbehaves leaves the source's form as it was.
 *
 * @experimental
 */
export interface BrepHealer {
  readonly name: string;
  heal(
    form: BrepForm,
    context: BrepHealContext,
  ): BrepHealResult | Promise<BrepHealResult>;
}

/**
 * How far `toleranceHealer` widens. The widest tolerance it gives is the
 * least of `maxFactor` times the source's tolerance, `maxGap`, and 1% of the
 * b-rep's extent (the diagonal of the box of its vertices and its edges'
 * control points). A gap past that isn't a tolerance problem, and stays.
 *
 * @experimental
 */
export interface ToleranceHealerOptions {
  /** The widest tolerance, as a multiple of the source's tolerance (default 1000). */
  readonly maxFactor?: number;
  /** The widest tolerance, m, whatever the source's tolerance (default: no cap but the extent's). */
  readonly maxGap?: number;
}

/** The default limit: three orders of magnitude past the source's tolerance. */
const DEFAULT_MAX_FACTOR = 1000;
/** The widest tolerance as a share of the b-rep's extent: a gap wider than this blurs the shape, whatever the file's tolerance says. */
const MAX_EXTENT_SHARE = 0.01;

/**
 * The b-rep's extent, m: the diagonal of the box of its vertices and its
 * edges' control points (which hold the edges, for positive weights). Every
 * face is bounded by its loops, so this is at least the size of what the
 * b-rep draws, give or take its tolerances. 0 for a form with no vertices.
 */
export function boundaryExtent(form: BrepForm): number {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const v = form.vertexPosition;
  for (let i = 0; i + 2 < v.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, v[i + k]!);
      max[k] = Math.max(max[k]!, v[i + k]!);
    }
  }
  const p = form.curves3.points;
  for (let i = 0; i + 3 < p.length; i += 4) {
    const w = p[i + 3]!;
    for (let k = 0; k < 3; k++) {
      const x = p[i + k]! / w;
      min[k] = Math.min(min[k]!, x);
      max[k] = Math.max(max[k]!, x);
    }
  }
  if (!(min[0]! <= max[0]!)) {
    return 0;
  }
  return Math.hypot(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!);
}

/**
 * A tolerance a little over `gap`, as the form's 32-bit floats store it, so
 * the validator's comparison in float64 never decides against it.
 */
function cover(gap: number): number {
  const widened = Math.fround(gap * (1 + 1e-6) + 1e-12);
  return widened >= gap ? widened : Math.fround(widened * (1 + 2 ** -20));
}

/**
 * The kernel-neutral healer: widens each edge's and vertex's tolerance to
 * cover its measured gap, when that gap is finite and within the limit
 * (`ToleranceHealerOptions`). Gaps past that are left, and appear in the
 * report's `remaining`. A form whose indices don't check, or a context
 * whose tolerance or limit isn't a finite number of meters, is returned as
 * it is. Its
 * work is charged to the context's budget, when it has one.
 *
 * @experimental
 */
export function toleranceHealer(options?: ToleranceHealerOptions): BrepHealer {
  const maxFactor = options?.maxFactor ?? DEFAULT_MAX_FACTOR;
  const maxGap = options?.maxGap ?? Infinity;
  if (!(maxFactor >= 1 && Number.isFinite(maxFactor))) {
    throw new Error(
      "toleranceHealer: maxFactor must be a finite number of at least 1",
    );
  }
  if (!(maxGap > 0)) {
    throw new Error(
      "toleranceHealer: maxGap must be a number of meters above 0",
    );
  }
  return {
    name: "tolerance",
    heal(form: BrepForm, context: BrepHealContext): BrepHealResult {
      const budget = context.budget;
      const gaps = measureGaps(form, budget);
      const changes: BrepHealChange[] = [];
      budget?.steps(form.vertexPosition.length + form.curves3.points.length);
      const limit = Math.min(
        context.tolerance * maxFactor,
        maxGap,
        MAX_EXTENT_SHARE * boundaryExtent(form),
      );
      if (
        !gaps ||
        !(context.tolerance > 0 && Number.isFinite(context.tolerance)) ||
        !Number.isFinite(limit)
      ) {
        return {
          form,
          report: {
            healer: "tolerance",
            changes,
            remaining: validateBrep(form, budget),
          },
        };
      }
      budget?.bytes(form.edgeTolerance.byteLength);
      budget?.bytes(form.vertexTolerance.byteLength);
      const edgeTolerance = Float32Array.from(form.edgeTolerance);
      const vertexTolerance = Float32Array.from(form.vertexTolerance);
      for (const [kind, gap, tolerance] of [
        ["edgeTolerance", gaps.edge, edgeTolerance],
        ["vertexTolerance", gaps.vertex, vertexTolerance],
      ] as const) {
        for (let i = 0; i < gap.length; i++) {
          const g = gap[i]!;
          const from = tolerance[i]!;
          // A gap that isn't finite (geometry that doesn't evaluate) is never widened to.
          if (Number.isFinite(g) && g > from && g <= limit) {
            const to = cover(g);
            tolerance[i] = to;
            budget?.steps(8);
            changes.push({ kind, index: i, from, to: tolerance[i]! });
          }
        }
      }
      const healed: BrepForm =
        changes.length === 0
          ? form
          : {
              ...form,
              version: form.version + 1,
              edgeTolerance,
              vertexTolerance,
            };
      return {
        form: healed,
        report: {
          healer: "tolerance",
          changes,
          remaining: validateBrep(healed, budget),
        },
      };
    },
  };
}

/** Why the seam turned down what a healer gave back: fixed words. */
const NOT_A_RESULT = "the healer gave back no form and report";

/** A copy of the form for a healer to work on, charged by its bytes. */
function copyForm(form: BrepForm, budget: ContentBudget | undefined): BrepForm {
  let bytes = form.ids.length * 16;
  for (const value of [
    ...Object.values(form),
    ...Object.values(form.curves2),
    ...Object.values(form.curves3),
  ]) {
    if (ArrayBuffer.isView(value)) {
      bytes += value.byteLength;
    }
  }
  budget?.bytes(bytes);
  return structuredClone(form);
}

/**
 * Whether a healer gave back a form and a report: an object whose form has
 * the source form's fields, each of the same type (a typed array of the same
 * kind), and whose report lists its changes. The validator checks the rest.
 */
function isResult(result: unknown, like: BrepForm): result is BrepHealResult {
  if (typeof result !== "object" || result === null) {
    return false;
  }
  const { form, report } = result as { form?: unknown; report?: unknown };
  if (typeof form !== "object" || form === null) {
    return false;
  }
  if (
    typeof report !== "object" ||
    report === null ||
    !Array.isArray((report as { changes?: unknown }).changes)
  ) {
    return false;
  }
  const given = form as Record<string, unknown>;
  for (const [key, value] of Object.entries(like)) {
    const got = given[key];
    if (ArrayBuffer.isView(value)) {
      if (!(got instanceof (value.constructor as new () => unknown))) {
        return false;
      }
    } else if (
      typeof got !== typeof value ||
      Array.isArray(got) !== Array.isArray(value) ||
      got === null
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Runs `healer` on a copy of `form`, and checks what it gives back. It never
 * throws but for the budget: a healer that throws, or gives back something
 * that isn't a form and a report, leaves `form` as it was, with `failed` in
 * the report. The report's `remaining` is the seam's own validation of the
 * form it returns, charged to the context's budget. Past the budget, the
 * `ContentLimitError` goes on to the caller, whoever raised it.
 */
export async function runHealer(
  healer: BrepHealer,
  form: BrepForm,
  context: BrepHealContext,
): Promise<BrepHealResult> {
  const budget = context.budget;
  let failed: string;
  try {
    const result: unknown = await healer.heal(copyForm(form, budget), context);
    if (isResult(result, form)) {
      return {
        form: result.form,
        report: {
          ...result.report,
          remaining: validateBrep(result.form, budget),
        },
      };
    }
    failed = NOT_A_RESULT;
  } catch (error) {
    if (error instanceof ContentLimitError) {
      throw error;
    }
    failed = error instanceof Error ? error.message : String(error);
  }
  return {
    form,
    report: {
      healer: healer.name,
      changes: [],
      remaining: validateBrep(form, budget),
      failed,
    },
  };
}
