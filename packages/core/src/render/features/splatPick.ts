/**
 * What a pick names where Gaussian splats are drawn (CS-832,
 * docs/design/semantic-metadata-and-picking.md, "Gaussian splats"): a
 * pixel's color is many splats blended front to back, so no one splat is
 * "the" surface. The pick takes the median rule 3D Gaussian splatting uses
 * for depth: walk the splats front to back, and take the first where the
 * accumulated opacity reaches 0.5. That splat gives the ID and the depth,
 * so the two always agree. Where nothing reaches 0.5 the splats are a
 * haze, and the pick has no answer.
 *
 * This is part of the public `RenderFeature` contract: a feature that
 * declares splat IDs (`SplatIds`) is picked by this rule, which the engine
 * applies, never the feature.
 */

/**
 * One splat at a pixel: its index in its set, the ID it names, its depth
 * (m from the camera along the pixel's ray, a straight-line distance, not
 * the view's z) and its opacity at the pixel, from 0 to 1.
 * @experimental
 */
export interface SplatSample {
  readonly splat: number;
  readonly id: string;
  readonly depth: number;
  readonly opacity: number;
}

/**
 * One of the IDs with the most blend weight at a pixel: its weight, and the
 * splat of that ID that gave the most of it.
 * @experimental
 */
export interface SplatShare {
  readonly id: string;
  readonly splat: number;
  /** Its share of the pixel's blend weight, 0 to 1. */
  readonly weight: number;
}

/**
 * A pick on splats.
 * @experimental
 */
export interface SplatPick {
  /** The ID of the splat where the accumulated opacity first reaches 0.5. */
  readonly id: string;
  /** That splat's index. */
  readonly splat: number;
  /** Its depth, m: the pick's depth. */
  readonly depth: number;
  /**
   * The share of the pixel's blend weight that belongs to splats with the
   * pick's ID, 0 to 1: low means the answer is uncertain.
   */
  readonly coverage: number;
  /** The `top` IDs with the most blend weight, the most first (empty unless asked). */
  readonly top: readonly SplatShare[];
}

/** The opacity, accumulated front to back, at which a splat is picked. */
export const SPLAT_PICK_OPACITY = 0.5;

/**
 * What a splat pick takes besides the splats.
 * @experimental
 */
export interface SplatPickOptions {
  /** How many IDs with the most blend weight to give (`view.pickDetail`'s `top: k`); default 0. */
  readonly top?: number;
  /**
   * The depth of the nearest opaque surface at the pixel, m along the
   * pixel's ray as `SplatSample.depth` (a surface pick's distance from the
   * camera): splats at or behind it are hidden, and count for nothing.
   * Default: none.
   */
  readonly nearerThan?: number;
}

/**
 * The pick at a pixel by CS-832's rule, from its splats in any order. Those
 * at or behind `nearerThan` are hidden by a surface and left out; the rest
 * are taken front to back, depth ties broken by ID and then by splat index
 * (the ID stands for the feature's slot until splats carry stable IDs,
 * CS-815), so the same splats give the same answer in any order. Undefined
 * where the accumulated opacity never reaches 0.5.
 * @experimental
 */
export function splatPick(
  samples: readonly SplatSample[],
  options: SplatPickOptions = {},
): SplatPick | undefined {
  const { top = 0, nearerThan = Infinity } = options;
  if (!Number.isInteger(top) || top < 0) {
    throw new RangeError(
      `splatPick: \`top\` is a whole number from 0, got ${String(top)}.`,
    );
  }
  if (!(nearerThan > 0)) {
    throw new RangeError(
      `splatPick: \`nearerThan\` is a depth above 0, m, got ${String(nearerThan)}.`,
    );
  }
  // Each read once: what's checked is what's used.
  const read = samples.map((s, i) => {
    const { splat, id, depth, opacity } = s;
    if (
      !Number.isInteger(splat) ||
      typeof id !== "string" ||
      !Number.isFinite(depth) ||
      !(opacity >= 0 && opacity <= 1)
    ) {
      throw new RangeError(
        `splatPick: sample ${i} isn't a splat index, an ID, a finite depth and an opacity from 0 to 1.`,
      );
    }
    return { splat, id, depth, opacity };
  });
  const seen = read.filter((s) => s.depth < nearerThan);
  seen.sort(
    (a, b) =>
      a.depth - b.depth ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) ||
      a.splat - b.splat,
  );

  let transmittance = 1;
  let picked: (typeof read)[number] | undefined;
  const weights: number[] = [];
  let total = 0;
  for (const s of seen) {
    const weight = s.opacity * transmittance;
    weights.push(weight);
    total += weight;
    transmittance *= 1 - s.opacity;
    if (picked === undefined && 1 - transmittance >= SPLAT_PICK_OPACITY) {
      picked = s;
    }
  }
  if (picked === undefined) {
    return undefined;
  }

  const byId = new Map<
    string,
    { weight: number; splat: number; best: number }
  >();
  seen.forEach((s, i) => {
    const w = weights[i]!;
    const entry = byId.get(s.id);
    if (entry === undefined) {
      byId.set(s.id, { weight: w, splat: s.splat, best: w });
    } else {
      entry.weight += w;
      if (w > entry.best) {
        entry.best = w;
        entry.splat = s.splat;
      }
    }
  });
  const shares: SplatShare[] = [...byId]
    .map(([id, e]) => ({ id, splat: e.splat, weight: e.weight / total }))
    .sort(
      (a, b) => b.weight - a.weight || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .slice(0, top)
    .map((s) => Object.freeze(s));
  return Object.freeze({
    id: picked.id,
    splat: picked.splat,
    depth: picked.depth,
    coverage: byId.get(picked.id)!.weight / total,
    top: Object.freeze(shares),
  });
}
