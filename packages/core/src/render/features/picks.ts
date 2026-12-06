/**
 * Picks on render features' splats (CS-848, CS-832): what each feature over
 * a view's world that declares splat IDs answers at a pixel, by the 0.5
 * opacity rule the engine applies (`splatPick`).
 */
import { shownWorld } from "../../scene/shownWorld.ts";
import type { Engine } from "../../scene/Engine.ts";
import type { View } from "../../scene/View.ts";
import { viewFeaturePasses } from "../view/viewFrame.ts";
import { featuresOf } from "./registry.ts";
import {
  splatPick,
  type SplatPick,
  type SplatPickOptions,
} from "./splatPick.ts";

/**
 * A pick's answer from a render feature at a pixel.
 * @experimental
 */
export interface RenderFeaturePick extends SplatPick {
  readonly feature: string;
}

/**
 * The picks render features answer at pixel (`x`, `y`) of `view`, the
 * nearest first: each feature over the view's world that declares splat
 * IDs, by CS-832's rule (`splatPick`), with `top` IDs by blend weight, and
 * splats at or behind `nearerThan` (the nearest opaque surface's depth at
 * the pixel, m) hidden. A feature whose `samples` throws is reported and
 * left out; so is one that answers nothing there. Empty for a view the
 * engine hasn't drawn.
 * @experimental
 */
export function pickRenderFeatures(
  engine: Engine,
  view: View,
  x: number,
  y: number,
  options: SplatPickOptions = {},
): readonly RenderFeaturePick[] {
  // The caller's options are checked here, and thrown to the caller.
  splatPick([], options);
  const slot = featuresOf(shownWorld(view));
  const info = viewFeaturePasses(engine, view).view;
  if (!slot || !info) {
    return Object.freeze([]);
  }
  const pixel = Object.freeze({ x, y, view: info });
  const answers: RenderFeaturePick[] = [];
  for (const entry of [...slot.entries]) {
    const ids = entry.declares.ids;
    if (entry.ended || typeof ids !== "object") {
      continue;
    }
    let pick: SplatPick | undefined;
    try {
      pick = splatPick(ids.samples(pixel), options);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      engine.reportError(
        "resource",
        `Render feature "${entry.id}": its splat samples were refused: ${message}`,
      );
      continue;
    }
    if (pick) {
      answers.push(Object.freeze({ feature: entry.id, ...pick }));
    }
  }
  answers.sort((a, b) => a.depth - b.depth);
  return Object.freeze(answers);
}
