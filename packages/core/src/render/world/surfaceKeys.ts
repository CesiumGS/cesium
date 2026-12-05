// Which pipelines a batch draws with, in one place: the bundles' recording
// (`recordBundle`), the translucent passes and a shader swap (`ShaderSwap`)
// all ask here, so a swap waits for exactly the pipelines the draws will use
// and the two cannot drift apart.
import {
  isClippedKey,
  KERNEL_FEATURES,
  type LaterKey,
  type PipelineKey,
  type SurfaceKey,
} from "../../scene/RenderContext.ts";
import {
  clippedKey,
  type ClipSet,
  type WorldClips,
} from "../../scene/world/clips.ts";
import type { Batch, PatchMesh, PointMesh } from "../../scene/world/types.ts";
import { ALL_VIEWS, MATERIAL_WORDS, MaterialFlags } from "../layout.ts";

/** A bundle's kind (`recordBundle`); "caps" draws with the engine's own pipelines. */
export type PassKind =
  "opaque" | "shadow" | "height" | "prepass" | "depth" | "pick" | "caps";

/** What the questions below read of a world. */
export interface KeyWorld {
  readonly draws: { readonly materialsU32: Uint32Array };
  readonly raster: { readonly brokenTextureSets: ReadonlySet<number> };
  /**
   * The pick window's switch (`RenderContext.pickWindow`,
   * scene/pickWindow.ts): with it on, the pick bundle records every kind of
   * draw the opaque or translucent passes draw. Absent: off.
   */
  readonly ctx?: { readonly pickWindow?: boolean };
}

/** Whether the world's context has the pick window's switch on. */
const windowPicks = (world: KeyWorld): boolean =>
  world.ctx?.pickWindow === true;

const materialFlags = (world: KeyWorld, batch: Batch): number =>
  world.draws.materialsU32[batch.material * MATERIAL_WORDS + 12]!;

/** Alpha-masked or blended: the shadow, depth and height passes cut it out. */
export const masked = (world: KeyWorld, batch: Batch): boolean =>
  (materialFlags(world, batch) &
    (MaterialFlags.alphaMask | MaterialFlags.alphaBlend)) !==
  0;

/** A batch of blended triangles (alpha mode "BLEND"); lines stay opaque. */
export const translucent = (world: KeyWorld, batch: Batch): boolean =>
  batch.mesh.topology !== "line-list" &&
  (materialFlags(world, batch) & MaterialFlags.alphaBlend) !== 0;

/** A translucent pass's pipeline for a mesh or patch draw, one- or double-sided. */
export type TranslucentPass =
  "translucentList" | "translucentMoments" | "translucentColor";
export const TRANSLUCENT_PASSES: readonly TranslucentPass[] = [
  "translucentList",
  "translucentMoments",
  "translucentColor",
];
export function translucentKeyOf(
  pass: TranslucentPass,
  doubleSided: boolean,
  patches: boolean,
): SurfaceKey {
  return `${pass}${patches ? "Patch" : ""}${doubleSided ? "DoubleSided" : ""}`;
}

/** The pipeline a bundle of `kind` draws `batch` with (`masked`: see `masked`). */
export function surfaceKeyOf(
  kind: Exclude<PassKind, "caps">,
  batch: Batch,
  isMasked: boolean,
): SurfaceKey {
  const shadow = kind === "shadow" || kind === "height";
  if (batch.patches) {
    const pass = kind === "pick" ? "pickSurface" : kind;
    const trimmed = (batch.mesh as PatchMesh).patches.trimmed;
    return `${pass}Patch${trimmed ? "Trimmed" : ""}${batch.doubleSided ? "DoubleSided" : ""}` as SurfaceKey;
  }
  const side = batch.doubleSided ? "DoubleSided" : "";
  if (kind === "pick") {
    // Lines and point sets: the pick window's switch alone records them
    // (`recordedIn`).
    if (batch.points) {
      return "pickPoints";
    }
    if (batch.mesh.topology === "line-list") {
      return "pickLines";
    }
    return `pickSurface${side}` as SurfaceKey;
  }
  if (kind === "prepass") {
    return `prepass${side}` as SurfaceKey;
  }
  if (kind === "depth") {
    return `depth${isMasked ? "Masked" : ""}${side}` as SurfaceKey;
  }
  if (kind === "height") {
    return `height${isMasked ? "Masked" : ""}${side}` as SurfaceKey;
  }
  if (shadow) {
    return `shadow${isMasked ? "Masked" : ""}${side}` as SurfaceKey;
  }
  if (batch.points) {
    return "opaquePoints";
  }
  if (batch.mesh.topology === "line-list") {
    return "opaqueLines";
  }
  return `opaque${batch.instanced ? "Instanced" : ""}${side}` as SurfaceKey;
}

/**
 * A stroke set's batch: a point mesh that holds strokes' vertices
 * (vector/StrokeSet.ts). No bundle records it; the stroke path draws it
 * (render/world/strokeDraws.ts).
 */
export const strokeBatch = (batch: Pick<Batch, "mesh">): boolean =>
  (batch.mesh as Partial<PointMesh>).points?.kind === "stroke";

/**
 * Whether a bundle of `kind` records `batch` (before the retest's own
 * test of occludable batches). Only batches some view draws (`Batch.shown`),
 * and for shadows those some view's cascades alone do: the cache's resident
 * tiles that no view selected cost nothing. `anyView` ignores that: whether
 * the batch is drawn once a view shows it.
 */
export function recordedIn(
  world: KeyWorld,
  kind: PassKind,
  batch: Batch,
  anyView = false,
): boolean {
  if (strokeBatch(batch)) {
    return false;
  }
  if (
    !anyView &&
    !(batch.shown > 0 || (kind === "shadow" && batch.casters > 0))
  ) {
    return false;
  }
  const lines = batch.mesh.topology === "line-list";
  // With the pick window's switch on, the window draws every kind of batch
  // the view does: blended batches (on the opaque layout, their translucent
  // part kept: surface.slang `pickCutOut`), lines, point sets and billboards
  // (scene/pickWindow.ts). Without it the window draws what it always has,
  // so nothing changes.
  const everything = kind === "pick" && windowPicks(world);
  // Only the translucent passes draw a blended batch (`encodeTranslucent`);
  // lines can't blend, and stay here. A patch draw's blended faces have no
  // opaque part here either (the passes' patch stages don't cut by alpha).
  if (
    !lines &&
    !everything &&
    ((materialFlags(world, batch) & MaterialFlags.blendedOnly) !== 0 ||
      (batch.patches && translucent(world, batch)))
  ) {
    return false;
  }
  const shadow = kind === "shadow" || kind === "height";
  const prepass = kind === "prepass";
  const depth = kind === "depth";
  const pick = kind === "pick" && !everything;
  const caps = kind === "caps";
  return !(
    batch.items === 0 ||
    world.raster.brokenTextureSets.has(batch.textureSet) ||
    ((shadow || prepass || depth || pick || caps) && lines) ||
    // Picks of points and billboards are the depth's: their corners are
    // offsets on screen, not a surface of the content's. (The window still
    // draws them with the switch on, to name what is hit; their domain
    // point is the depth's: scene/pickDomain.ts `NOT_CONTENT`.)
    (pick && (batch.points || batch.billboard)) ||
    // Nor are they solids.
    (caps && (batch.points || batch.billboard)) ||
    // Point sets and instances shade outside the opaque pass's depth
    // prepass; point sets aren't ground either (their strips are the
    // opaque pass's alone).
    (depth && (batch.points || batch.instanced)) ||
    (kind === "height" && batch.points) ||
    // Billboards face the camera: no shadows, no ambient occlusion.
    ((shadow || prepass) && batch.billboard)
  );
}

/**
 * Whether the translucent passes draw `batch` (`encodeTranslucent`):
 * blended batches, and with `ghosts` (a clip that ghosts what it removes)
 * every triangle batch again.
 */
export function drawnTranslucent(
  world: KeyWorld,
  batch: Batch,
  ghosts: boolean,
  anyView = false,
): boolean {
  return (
    (anyView || batch.shown > 0) &&
    (ghosts
      ? batch.mesh.topology === "triangle-list"
      : translucent(world, batch)) &&
    !world.raster.brokenTextureSets.has(batch.textureSet)
  );
}

/** What a content's batch is drawn with by a pass that must not show the engine's stand-in. */
const WAITED: readonly Exclude<PassKind, "caps">[] = [
  "opaque",
  "shadow",
  "prepass",
  "depth",
];
/** Passes asked for in advance, never waited for: picks and ground heights are rare, and by then the pipelines are made or on their way. */
const WARMED: readonly Exclude<PassKind, "caps">[] = ["pick", "height"];

/** Whether a clip set of some view's ghosts what it removes (the translucent passes draw every triangle batch again). */
export const ghostsInAnyView = (
  clipSets: Pick<WorldClips, "setsInMask">,
): boolean =>
  clipSets
    .setsInMask(ALL_VIEWS)
    .some(
      (set: ClipSet) =>
        typeof set.effect === "object" && set.effect.kind === "translucent",
    );

export interface BatchKeys {
  /** Pipelines of batches some view draws: a swap waits for these. */
  readonly wait: PipelineKey[];
  /**
   * Pipelines asked for beside them while a swap waits (the batch hidden
   * now, or picks and heights), never waited for.
   */
  readonly warm: PipelineKey[];
}

/**
 * Every pipeline `batch` draws with (see `BatchKeys`), the clipped ones
 * first-class when the world has clips (`clipped`, as `batchPipeline` asks
 * them), and the translucent passes' when it is blended or `ghosts`. A
 * translucent method is the view's, which a world doesn't know: all three
 * are listed.
 */
export function batchKeys(
  world: KeyWorld,
  batch: Batch,
  clipped: boolean,
  ghosts: boolean,
): BatchKeys {
  const wait = new Set<PipelineKey>();
  const warm = new Set<PipelineKey>();
  const add = (set: Set<PipelineKey>, key: SurfaceKey) => {
    set.add(key);
    if (clipped) {
      set.add(clippedKey(key));
    }
  };
  const isMasked = masked(world, batch);
  for (const kind of WAITED) {
    if (recordedIn(world, kind, batch)) {
      add(wait, surfaceKeyOf(kind, batch, isMasked));
    } else if (recordedIn(world, kind, batch, true)) {
      add(warm, surfaceKeyOf(kind, batch, isMasked));
    }
  }
  for (const kind of WARMED) {
    if (recordedIn(world, kind, batch, true)) {
      add(warm, surfaceKeyOf(kind, batch, isMasked));
    }
  }
  const blended = drawnTranslucent(world, batch, ghosts);
  if (blended || drawnTranslucent(world, batch, ghosts, true)) {
    for (const pass of TRANSLUCENT_PASSES) {
      add(
        blended ? wait : warm,
        translucentKeyOf(pass, batch.doubleSided, batch.patches),
      );
    }
  }
  for (const key of wait) {
    warm.delete(key);
  }
  return { wait: [...wait], warm: [...warm] };
}

/**
 * The engine's own pipelines `batch` is drawn or asked for with in any pass
 * of any view (`batchKeys`, wait and warm, unclipped: a clipped one's stand-in
 * is the unclipped one), and the render context's kernels its kind needs
 * (`KERNEL_FEATURES`, CS-1720): a point set's cull and splats, a patch draw's
 * dice, and for one drawn translucent the translucent passes' sort and
 * composites. They follow from its surface keys alone, so they change when
 * those do. A batch waits for all of these before any pass draws it
 * (CS-1711, bundles.ts `pipelineWaits`), so it never shows in one pass and
 * not in another.
 */
export function engineKeys(
  world: KeyWorld,
  batch: Batch,
  ghosts: boolean,
): LaterKey[] {
  const { wait, warm } = batchKeys(world, batch, false, ghosts);
  const keys: LaterKey[] = [];
  let translucent = false;
  for (const key of [...wait, ...warm]) {
    if (!isClippedKey(key)) {
      keys.push(key);
      translucent ||= key.startsWith("translucent");
    }
  }
  // A stroke culls with its own kernels (vector/StrokeCuller.ts).
  if (batch.points && !strokeBatch(batch)) {
    keys.push(...KERNEL_FEATURES.points);
  }
  if (batch.patches) {
    keys.push(...KERNEL_FEATURES.patches);
  }
  if (translucent) {
    keys.push(...KERNEL_FEATURES.translucency);
  }
  return keys;
}
