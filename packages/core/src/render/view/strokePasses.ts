// The stroke layer (docs/design/vector-drawing.md, section 4.2; CS-261, V2):
// each translucent stroke draw blends once per pixel. Its strokes draw into
// a layer, a 4× multisampled target like the scene's, with the `max` blend
// operation (premultiplied color, alpha from coverage times opacity), each
// sample tested against the scene's depth. The layer has no depth of its
// own (see `strokePipelines`): `max` makes its pieces' order immaterial. It
// is then put over the
// opaque pass's resolved targets once, as the translucent composite puts
// its layers (composite.slang): it darkens the scene by its alpha and adds
// its color to the display target.
//
// The layer comes before the translucent surfaces and not sorted with them:
// those composite over it. Opaque strokes are the opaque pass's own.
import { shownWorld } from "../../scene/shownWorld.ts";
import type { TextureHandle } from "../FrameGraph.ts";
import { drawStroke, strokeDraws } from "../world/strokeDraws.ts";
import { StrokeCuller } from "../../vector/StrokeCuller.ts";
import type { View } from "../../scene/View.ts";
import type { ViewFrame, PassBody } from "./viewFrameData.ts";
import type { ScenePassEngine } from "./scenePasses.ts";

/** The stroke layer pass: nothing runs where no translucent stroke draws. */
export function strokeLayerPass(
  engine: ScenePassEngine,
  view: View,
  frame: ViewFrame,
  {
    layer,
    resolved,
    displayResolved,
  }: {
    layer: TextureHandle;
    resolved: TextureHandle;
    displayResolved: TextureHandle;
  },
): PassBody {
  const layerColor: GPURenderPassColorAttachment = {
    view: undefined as never,
    clearValue: { r: 0, g: 0, b: 0, a: 0 },
    loadOp: "clear",
    storeOp: "store",
  };
  const layerPass: GPURenderPassDescriptor = {
    label: "stroke-layer",
    colorAttachments: [layerColor],
  };
  const compositeScene: GPURenderPassColorAttachment = {
    view: undefined as never,
    loadOp: "load",
    storeOp: "store",
  };
  const compositeDisplay: GPURenderPassColorAttachment = {
    view: undefined as never,
    loadOp: "load",
    storeOp: "store",
  };
  const compositePass: GPURenderPassDescriptor = {
    label: "stroke-composite",
    colorAttachments: [compositeScene, compositeDisplay],
  };
  return (enc, get) => {
    const world = shownWorld(view);
    // Each translucent draw has its layer, in the order they were added: a
    // casing under its stroke is its own draw, and doesn't hide it.
    for (const entry of strokeDraws(world, true)) {
      const composite = entry.culler.compositePipeline;
      if (!composite) {
        continue;
      }
      layerColor.view = get(layer);
      const pass = enc.beginRenderPass(layerPass);
      // The scene's depth, as the opaque pass left it.
      const drew = drawStroke(world, pass, entry, frame.depthView);
      pass.end();
      if (!drew) {
        continue;
      }
      compositeScene.view = get(resolved);
      compositeDisplay.view = get(displayResolved);
      const over = enc.beginRenderPass(compositePass);
      over.setPipeline(composite);
      over.setBindGroup(
        0,
        engine.ctx.device.createBindGroup({
          label: "strokes.composite",
          layout: StrokeCuller.compositeLayoutOf(engine.ctx),
          entries: [{ binding: 1, resource: get(layer) }],
        }),
      );
      over.draw(3);
      over.end();
    }
  };
}
