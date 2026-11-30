// Kinks and steps, per output: the ops whose derivative jumps (a kink: a
// Hessian doesn't bound how the Jacobian changes) or whose value does (a
// step: no derivative bound holds). The transforms' list, as their own IR
// had it before CS-53, with KHR_interactivity's ops that IR lacked:
// `saturate` is a kink, and `trunc`, `round` and `rem` are steps. `sign`
// stays among the kinks, as it was.
//
// A table search (CS-56) is a step: a row's value can jump where the next
// row starts, and nothing in the program says it doesn't (the 39-line
// road's polyline jumps 1,410 m at a 1,500 m offset at a corner). A caller
// that has checked the table continuous at its row joins passes
// `continuousSearch`, and the search counts as a kink. The cost of a step:
// no derivative bound holds, so a Taylor bound is refused and the route is
// sampled; as a kink, the bound takes J's spread over the box (W·L/4)
// instead of the Hessian's M₂·L²/8, which falls only as 1/n under n-fold
// subdivision rather than 1/n².

import type { Id, Program } from "./types.ts";

export const KINK_OPS: ReadonlySet<string> = new Set([
  "math/abs",
  "math/min",
  "math/max",
  "math/select",
  "math/clamp",
  "math/saturate",
  "math/sign",
]);

export const STEP_OPS: ReadonlySet<string> = new Set([
  "math/floor",
  "math/ceil",
  "math/fract",
  "math/trunc",
  "math/round",
  "math/rem",
  "cesium/search",
]);

export interface KinkOptions {
  /** The tables' rows are checked continuous at their joins: a search is a kink, not a step. */
  readonly continuousSearch?: boolean;
}

export interface OutputKinks {
  /** Equations an output reads whose derivative may jump. */
  readonly kinks: readonly Id[];
  /** Equations an output reads whose value may jump. */
  readonly steps: readonly Id[];
}

/** For each output (by name), the kinks and steps it reads, in program order. */
export function kinks(
  p: Program,
  options: KinkOptions = {},
): Record<string, OutputKinks> {
  const search = options.continuousSearch ? "kink" : "step";
  const out: Record<string, OutputKinks> = {};
  for (const o of p.outputs) {
    const reached = new Uint8Array(p.eqns.length);
    const stack = [o.id];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (!reached[id]) {
        reached[id] = 1;
        stack.push(...p.eqns[id]!.args);
      }
    }
    const k: Id[] = [];
    const s: Id[] = [];
    p.eqns.forEach((e, id) => {
      if (reached[id]) {
        if (e.op === "cesium/search") {
          (search === "kink" ? k : s).push(id);
        } else if (KINK_OPS.has(e.op)) {
          k.push(id);
        } else if (STEP_OPS.has(e.op)) {
          s.push(id);
        }
      }
    });
    out[o.name] = { kinks: k, steps: s };
  }
  return out;
}
