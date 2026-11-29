/**
 * Draws every ray cast in a world leaves out: a render feature's that
 * declares `rays: "skipped"` (render/features/context.ts, CS-848). Kept by
 * draw index and generation, so a draw removed and its index reused is no
 * longer left out, without the remover having to say so.
 */
import type { DrawHandle } from "./types.ts";

/** By world: draw index → the generation left out. */
const excluded = new WeakMap<object, Map<number, number>>();

/** Leaves `draw` out of every ray cast in `world` while it's in the world. */
export function excludeFromRays(world: object, draw: DrawHandle): void {
  let draws = excluded.get(world);
  if (!draws) {
    draws = new Map();
    excluded.set(world, draws);
  }
  draws.set(draw.index, draw.generation);
}

/**
 * Whether the draw at `index`, of generation `generation` now, is left out
 * of rays in `world`.
 */
export function excludedFromRays(
  world: object,
  index: number,
  generation: number | undefined,
): boolean {
  const draws = excluded.get(world);
  if (draws === undefined) {
    return false;
  }
  const left = draws.get(index);
  if (left === undefined) {
    return false;
  }
  if (left !== generation) {
    draws.delete(index); // removed since, its index reused or free
    return false;
  }
  return true;
}
