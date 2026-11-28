// The engine's hard limits as support notices: the `limited` rows of the
// fallback table (docs/superpowers/plans/2026-11-13-engine-profiles.md,
// section 4, "Today's silent fallbacks"). They aren't part of a view's look,
// so no resolve raises them: the engine does, where the limit binds
// (`Engine.createWorld`, and each tick for streaming and imagery). Plain
// data. Each message stays the same while the limit binds, so a repeat
// counts in `Engine.errors` instead of adding a line; the numbers that move
// are in the stats each notice names. Accuracy-class notices state their
// effect on accuracy.
import type { Notice } from "./types.ts";

/** A limit notice: kind `limited`. */
export type LimitNotice = Notice & { readonly kind: "limited" };

/** A world's capacities that one storage binding bounds (`WorldOptions`). */
export type WorldCapacity =
  "maxDraws" | "maxTransforms" | "maxMaterials" | "maxInstances";

/** A world asked for more of `capacity` than this device holds: given `given`. */
export function worldCapacityNotice(
  capacity: WorldCapacity,
  asked: number,
  given: number,
): LimitNotice {
  return {
    kind: "limited",
    feature: `world.${capacity}`,
    asked: String(asked),
    given: String(given),
    rule: "world.storageBinding",
    reason:
      capacity === "maxInstances"
        ? "instances share the draw-item table with draws, and that table fits in one storage binding (the device's maxStorageBufferBindingSize)"
        : "each of a world's tables fits in one storage binding (the device's maxStorageBufferBindingSize)",
  };
}

/** A tileset over its cache budget raised its screen-space error (`Tileset3D.stats.screenSpaceError`). */
export const SCREEN_SPACE_ERROR_RAISED: LimitNotice = {
  kind: "limited",
  feature: "screenSpaceError",
  asked: "maximumScreenSpaceError",
  given: "a raised error (tileset.stats.screenSpaceError)",
  rule: "streaming.cacheBudget",
  reason:
    "a tileset's content is over its cache budget, so its screen-space error rises until the content fits, and falls back once it does",
  accuracy:
    "tiles refine less than asked: geometry and textures are coarser than maximumScreenSpaceError allows, by the ratio of tileset.stats.screenSpaceError to it",
};

/** Off-screen shadow casters loaded coarser to fit the budget (`Tileset3D.stats.casterScale`). */
export const CASTER_SCALE_RAISED: LimitNotice = {
  kind: "limited",
  feature: "shadowCasters",
  asked: "casterErrorScale",
  given: "a coarser caster error scale (tileset.stats.casterScale)",
  rule: "streaming.casterBudget",
  reason:
    "the off-screen tiles that cast shadows into a view don't fit a tileset's cache budget at its casterErrorScale, so they load coarser",
  accuracy:
    "shadows cast by off-screen content come from coarser tiles: their outlines can be off by up to those tiles' geometric error, tileset.stats.casterScale times what casterErrorScale allows",
};

/** What imagery short of slices does to accuracy. */
const IMAGERY_ACCURACY =
  "imagery resolution: tiles short of slices recycle them, and draw coarser imagery where theirs was recycled until it loads again";

/** A world's imagery layers need more slices than one texture array holds here. */
export const IMAGERY_SLICE_CEILING: LimitNotice = {
  kind: "limited",
  feature: "imagerySlices",
  asked: "the slices the imagery layers need",
  given: "the ceiling (usage().ceiling)",
  rule: "imagery.maxTextureArrayLayers",
  reason:
    "a world's imagery layers share one texture array, which holds at most the device's maxTextureArrayLayers slices, and at most 4,095 (a record's 12 bits)",
  accuracy: IMAGERY_ACCURACY,
};

/** Growing a world's imagery slices ran out of GPU memory (`usage().warning`). */
export const IMAGERY_SLICE_GROWTH: LimitNotice = {
  kind: "limited",
  feature: "imagerySlices",
  asked: "the slices the imagery layers need",
  given: "the slices it has (usage().capacity)",
  rule: "imagery.outOfMemory",
  reason:
    "growing the imagery slice array ran out of GPU memory, or its error scope didn't resolve; it tries once more after about 10 seconds",
  accuracy: IMAGERY_ACCURACY,
};
