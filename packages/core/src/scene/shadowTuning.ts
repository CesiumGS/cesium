// Development-only knobs on the sun's shadows (CS-166): how far a receiver
// is pushed off its surface before it is compared with the shadow map, along
// which normal, and the casters' depth bias. They exist so Dyno can sweep
// them (bench/suite/settings.mjs, `tune.shadow.*`) and an investigation can
// say which setting a shadow artifact follows. Nothing in the public API
// reaches them, and an application has no reason to: the defaults are the
// engine's.

import type { View } from "./View.ts";
import { SlotKey } from "./containment.ts";

/**
 * Which normal a shadow receiver is pushed along (`ShadowTuning.offsetNormal`).
 *
 * - "drawn": a placed draw's (`DrawRecord.placement`) is pushed along the
 *   normal of the triangle as drawn, the plane its caster was rasterized
 *   from; every other draw along its interpolated normal, which its
 *   transform already turns with it.
 * - "geometric": every draw along its interpolated normal (the default). A placement term
 *   that doesn't turn normals (a vertex attribute's, such as a terrain
 *   tile's height profile under a vertical exaggeration) leaves that normal
 *   the mesh's own, so a ×10 wall is offset along its ×1 normal.
 */
export type ShadowOffsetNormal = "drawn" | "geometric";

/** The normals `ShadowTuning.offsetNormal` takes, in the shader's order (0, 1). */
export const SHADOW_OFFSET_NORMALS: readonly ShadowOffsetNormal[] = [
  "geometric",
  "drawn",
];

/** One view's receiver offset (written into its `Shadows` uniform each render). */
export interface ShadowTuning {
  /** How far a receiver is pushed along its normal, in its cascade's texels. */
  normalOffsetTexels: number;
  /** Which normal it is pushed along. */
  offsetNormal: ShadowOffsetNormal;
  /**
   * Whether terrain skirts (the curtains hung below a tile's edges to hide
   * cracks) cast shadows. They do by default; under a steep curvilinear map
   * the profile deepens them with the terrain, just inside a steep wall.
   */
  skirtCasters: boolean;
}

/** The engine's receiver offset: 2 texels (the tent filter's reach) along the interpolated normal. */
export const DEFAULT_SHADOW_TUNING: Readonly<ShadowTuning> = Object.freeze({
  normalOffsetTexels: 2,
  offsetNormal: "geometric",
  skirtCasters: true,
});

/** The most texels a receiver may be pushed (a cascade texel is up to tens of meters). */
export const MAX_NORMAL_OFFSET_TEXELS = 16;

/** A view's receiver offset, on the view (rule 5), made at first use. */
const TUNING = new SlotKey<ShadowTuning>("shadow tuning");

/**
 * The view's receiver offset, made with the defaults on first use. The object
 * is the view's own: set its fields to tune it, and the next render writes them.
 */
export function shadowTuningOf(view: View): ShadowTuning {
  return view.slots.getOrMake(TUNING, () => ({ ...DEFAULT_SHADOW_TUNING }));
}

/**
 * The view's receiver offset as the shader reads it (`Shadows.tune`):
 * x the offset in texels, clamped to [0, MAX_NORMAL_OFFSET_TEXELS] (0 for
 * a value that isn't a number), y the normal (0 geometric, 1 drawn; a
 * value it doesn't know reads as the default), z 1 when the cascades leave
 * skirts out. Every default is 0 but the offset, so a zeroed buffer draws
 * today's casters. A view never tuned reads the defaults, without a slot
 * being made.
 */
export function shadowTuneRow(
  view: View | undefined,
): [number, number, number] {
  const tuning = view?.slots.get(TUNING) ?? DEFAULT_SHADOW_TUNING;
  const texels = Number.isFinite(tuning.normalOffsetTexels)
    ? Math.min(Math.max(tuning.normalOffsetTexels, 0), MAX_NORMAL_OFFSET_TEXELS)
    : 0;
  const normal = SHADOW_OFFSET_NORMALS.includes(tuning.offsetNormal)
    ? tuning.offsetNormal
    : DEFAULT_SHADOW_TUNING.offsetNormal;
  return [
    texels,
    SHADOW_OFFSET_NORMALS.indexOf(normal),
    tuning.skirtCasters === false ? 1 : 0,
  ];
}

/**
 * The shadow casters' depth bias, as their pipelines' `depthBias` (an
 * integer, in the depth format's smallest steps) and `depthBiasSlopeScale`.
 * Negative pushes a caster away from the sun (reverse-Z). The slope term is
 * the rasterizer's, from each caster triangle as drawn.
 */
export interface ShadowCasterBias {
  depthBias: number;
  slopeBias: number;
}

/** The engine's caster bias. */
export const DEFAULT_SHADOW_CASTER_BIAS: Readonly<ShadowCasterBias> =
  Object.freeze({ depthBias: -2, slopeBias: -1.5 });

/**
 * The caster bias the next engine's pipelines are made with: read once, when
 * an engine's render context makes its shadow pipelines, so set it before
 * `Engine.create`. Development only; one per page.
 */
export const shadowCasterBias: ShadowCasterBias = {
  ...DEFAULT_SHADOW_CASTER_BIAS,
};

/** The largest depth bias, in depth steps, the casters take (either sign). */
export const MAX_CASTER_DEPTH_BIAS = 64;
/** The largest slope-scaled bias the casters take (either sign). */
export const MAX_CASTER_SLOPE_BIAS = 16;

/**
 * `shadowCasterBias` as the pipelines take it: the depth bias a whole number
 * within ±MAX_CASTER_DEPTH_BIAS, the slope bias within ±MAX_CASTER_SLOPE_BIAS,
 * and a value that isn't a number the default.
 */
export function casterBiasForPipelines(): ShadowCasterBias {
  const bound = (value: number, max: number, fallback: number) =>
    Number.isFinite(value) ? Math.min(Math.max(value, -max), max) : fallback;
  return {
    depthBias: Math.round(
      bound(
        shadowCasterBias.depthBias,
        MAX_CASTER_DEPTH_BIAS,
        DEFAULT_SHADOW_CASTER_BIAS.depthBias,
      ),
    ),
    slopeBias: bound(
      shadowCasterBias.slopeBias,
      MAX_CASTER_SLOPE_BIAS,
      DEFAULT_SHADOW_CASTER_BIAS.slopeBias,
    ),
  };
}
