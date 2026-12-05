// A world's stroke sets' draws (vector/StrokeSet.ts; CS-261, V2). No bundle
// records them (`strokeBatch`): the opaque pass draws the opaque sets after
// its bundles, and the stroke layer pass (render/view/strokePasses.ts)
// draws the translucent ones into a layer. Each draws from the list its
// view's cull wrote, by the arguments the cull wrote.
import { StrokeCuller } from "../../vector/StrokeCuller.ts";
import type { World } from "../../scene/World.ts";
import type { PointDraw } from "../../scene/world/types.ts";
import type { WorldRaster } from "./worldRaster.ts";

/** What the draws read of a world. */
export interface StrokeWorld extends Pick<World, "ctx" | "slabs"> {
  readonly raster: Pick<
    WorldRaster,
    "pointDraws" | "drawArguments" | "_submission"
  >;
}

/** A stroke draw: its point draw, and the culler that holds its style. */
export interface StrokeDraw {
  readonly draw: PointDraw;
  readonly culler: StrokeCuller;
}

/** The world's stroke draws, translucent ones or opaque ones. */
export function strokeDraws(
  world: Pick<StrokeWorld, "raster">,
  translucent: boolean,
): StrokeDraw[] {
  const out: StrokeDraw[] = [];
  for (const draw of world.raster.pointDraws.values()) {
    const culler = draw.culler;
    if (
      culler instanceof StrokeCuller &&
      culler.ready &&
      culler.translucent === translucent &&
      draw.batch.shown > 0
    ) {
      out.push({ draw, culler });
    }
  }
  return out;
}

/** Draws one stroke draw into `pass` (the layer's depth for a translucent one). */
export function drawStroke(
  world: StrokeWorld,
  pass: GPURenderPassEncoder,
  { draw, culler }: StrokeDraw,
  sceneDepth?: GPUTextureView,
): boolean {
  // Direct submission draws no point set (`drawBatch` issues no draw for
  // one): nothing drew, so say so. (`drawBatch`'s result is whether it
  // replaced the bound index buffer, not whether it drew.)
  const direct = world.raster._submission === "direct";
  if (direct || !culler.bindDraw(pass, draw.params, sceneDepth)) {
    return false;
  }
  pass.setBindGroup(0, world.ctx.currentViewBindGroup);
  pass.setBindGroup(1, world.slabs.get(draw.mesh.slab).drawGroup!);
  world.raster.drawArguments.drawBatch(pass, draw.batch, direct);
  return true;
}

/**
 * Draws the world's stroke sets, opaque and translucent, into the pick
 * window's pass (render/view/pickDomain.ts), over the window's view block
 * (`RenderContext.pickViewBindGroup`): with the pick window's switch on
 * (scene/pickWindow.ts). Each draws from the list the window's cull wrote.
 * Whether any drew.
 */
export function drawStrokePicks(
  world: StrokeWorld,
  pass: GPURenderPassEncoder,
): boolean {
  // Direct submission draws no point set (`drawStroke`).
  if (world.raster._submission === "direct") {
    return false;
  }
  let drew = false;
  for (const { draw, culler } of [
    ...strokeDraws(world, false),
    ...strokeDraws(world, true),
  ]) {
    if (!culler.bindPick(pass, draw.params)) {
      continue;
    }
    pass.setBindGroup(0, world.ctx.pickViewBindGroup);
    pass.setBindGroup(1, world.slabs.get(draw.mesh.slab).drawGroup!);
    world.raster.drawArguments.drawBatch(pass, draw.batch, false);
    drew = true;
  }
  return drew;
}

/**
 * Draws the world's opaque strokes into `pass` (a view's opaque pass):
 * whether any drew. The translucent ones go one at a time into their own
 * layers (render/view/strokePasses.ts), so each blends once.
 */
export function drawStrokes(
  world: StrokeWorld,
  pass: GPURenderPassEncoder,
): boolean {
  let drew = false;
  for (const entry of strokeDraws(world, false)) {
    drew = drawStroke(world, pass, entry) || drew;
  }
  return drew;
}
