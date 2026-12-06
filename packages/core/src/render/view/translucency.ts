// A view's translucency per tick: its parameters, its list buffer, and the bind
// groups of its passes.
import { shownWorld } from "../../scene/shownWorld.ts";
import { featureReady } from "./kernelWaits.ts";
import { destroyGpu } from "../../gpu/deferredDestroys.ts";
import { LIST_HEADER, type ViewFrame } from "./viewFrameData.ts";
import type { EngineRaster } from "./engineRaster.ts";
import type { Engine } from "../../scene/Engine.ts";
import type { View } from "../../scene/View.ts";

/** Rasterizer side: translucency parameters, list buffer and bind groups. */
export interface TranslucencyEngine extends Pick<
  Engine,
  "bodyCamera" | "ctx" | "viewBit"
> {
  readonly raster: Pick<
    EngineRaster,
    | "listNodes"
    | "lists"
    | "translucentData"
    | "translucentDummies"
    | "viewFrames"
  >;
}

/** Nodes a list's `next` word can address (28 bits, the node plus one). */
const LIST_NODES_MAX = (1 << 28) - 2;

/** The most nodes the composite walks of a pixel's list (composite.slang `MAX_LIST_WALK`). */
export const MAX_LIST_WALK = 4096;

/**
 * @internal A tick's list words read back: `[nodes needed, walk cut]`
 * (composite.slang `LIST_WALK_CUT`). Grows the lists to a quarter more than
 * the tick needed, and a tick drawn with them: that one dropped what didn't
 * fit, and drawing on demand, nothing else might come (glass missing until
 * the camera moved). A cut walk is counted (`listWalksCut`) and reported
 * once: a pixel had more than `MAX_LIST_WALK` layers, and those past it
 * were left out.
 */
export function readListCounts(
  raster: Pick<EngineRaster, "listCountPending" | "listNodes" | "listWalksCut">,
  words: Uint32Array,
  grew: () => void,
): void {
  raster.listCountPending = false;
  const needed = words[0] ?? 0;
  if (needed > raster.listNodes) {
    raster.listNodes = Math.ceil(needed * 1.25);
    grew();
  }
  if ((words[1] ?? 0) !== 0) {
    if (raster.listWalksCut === 0) {
      console.warn(
        `[cesium/next] translucency: a pixel has more than ${MAX_LIST_WALK} translucent layers; the composite left out those past ${MAX_LIST_WALK}.`,
      );
    }
    raster.listWalksCut++;
  }
}

/**
 * Whether a view draws blended surfaces this frame, and its translucent
 * passes' parameters: the lists' layout ("exact", grown to what the last
 * reading needed) or the moments' depth range.
 */
export function writeTranslucency(
  engine: TranslucencyEngine,
  view: View,
): void {
  const frame = engine.raster.viewFrames.get(view)!;
  // Only what this view draws: a blended draw in no view (viewMask) or
  // hidden switches none of the passes on. Its clips' blended ghosts do:
  // they draw what a clip removes from the opaque content.
  const drawn = shownWorld(view).translucentRange(
    engine.bodyCamera(view).position,
    engine.viewBit(view),
  );
  const ghost = frame.clipGhost;
  const range =
    drawn && ghost
      ? {
          near: Math.min(drawn.near, ghost.near),
          far: Math.max(drawn.far, ghost.far),
        }
      : (drawn ?? ghost);
  // Its sort and composites compile in the later round (CS-1720): until
  // they are made, the view draws no blended surface, each of which waits
  // for them too (render/world/surfaceKeys.ts `engineKeys`), and its frame
  // is a gap.
  frame.translucent =
    range !== undefined && featureReady(engine.ctx, frame, "translucency");
  if (!range || !frame.translucent) {
    return;
  }
  const pixels = frame.width * frame.height;
  let capacity = 0;
  if (view.translucencyMethod === "exact") {
    const heads = (LIST_HEADER + pixels) * 4;
    // At most what one binding holds, and what a node's `next` can address
    // (translucent.wgsl LIST_SAMPLE_SHIFT: 28 bits, the node plus one).
    const most = Math.min(
      Math.floor((engine.ctx.capacities.storageBindingBytes - heads) / 16),
      LIST_NODES_MAX,
    );
    // Half a layer a pixel to start; more once a frame needs it.
    engine.raster.listNodes = Math.max(
      engine.raster.listNodes,
      Math.ceil(pixels / 2),
    );
    capacity = Math.max(Math.min(engine.raster.listNodes, most), 0);
    const size = heads + capacity * 16;
    if (!engine.raster.lists || engine.raster.lists.size < size) {
      destroyGpu(engine.raster.lists);
      engine.raster.lists = engine.ctx.device.createBuffer({
        label: "translucent.lists",
        size,
        usage:
          GPUBufferUsage.STORAGE |
          GPUBufferUsage.COPY_SRC |
          GPUBufferUsage.COPY_DST,
      });
    }
    capacity = Math.min(
      Math.floor((engine.raster.lists.size - heads) / 16),
      LIST_NODES_MAX,
    );
  }
  // The moments' depths: the blended surfaces' own range (the moments
  // can't tell apart layers whose curvilinear depths nearly agree: a range
  // reaching kilometers past a model's centimeters speckled it).
  const near = Math.max(range.near, engine.bodyCamera(view).near, 1e-3);
  const far = Math.max(range.far, near * 1.01);
  const d = engine.raster.translucentData;
  d.setUint32(0, frame.width, true);
  d.setUint32(4, frame.height, true);
  d.setUint32(8, LIST_HEADER + pixels, true);
  d.setUint32(12, capacity, true);
  d.setFloat32(16, Math.log(near), true);
  d.setFloat32(20, 1 / Math.log(far / near), true);
  d.setFloat32(24, engine.ctx.pipelines.momentBias, true);
  engine.ctx.device.queue.writeBuffer(frame.translucentParams, 0, d.buffer);
}

/** @internal What a translucent pass binds where it reads no lists or moments. */
export function translucentInputs(
  engine: TranslucencyEngine,
): NonNullable<EngineRaster["translucentDummies"]> {
  if (!engine.raster.translucentDummies) {
    const { device, pipelines } = engine.ctx;
    const texture = (format: GPUTextureFormat) =>
      device
        .createTexture({
          label: "translucent.placeholder",
          size: [1, 1],
          format,
          usage:
            GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
        })
        .createView();
    engine.raster.translucentDummies = {
      buffer: device.createBuffer({
        label: "translucent.placeholder",
        size: 16,
        usage: GPUBufferUsage.STORAGE,
      }),
      zero: texture(pipelines.momentFormats[0]),
      higher: texture(pipelines.momentFormats[1]),
      color: texture("rgba16float"),
    };
  }
  return engine.raster.translucentDummies;
}

/**
 * @internal A view's translucent pass's group 3 (translucent.wgsl): its parameters
 * and depth, with the lists and the moments given; kept by role while
 * they stay the same.
 */
export function translucentGroup(
  engine: TranslucencyEngine,
  frame: ViewFrame,
  role: number,
  [lists, zero, higher]: [GPUBuffer, GPUTextureView, GPUTextureView],
): GPUBindGroup {
  return keptGroup(engine, frame, role, [lists, zero, higher], () =>
    engine.ctx.device.createBindGroup({
      label: "translucent",
      layout: engine.ctx.pipelines.translucentLayout,
      entries: [
        { binding: 0, resource: { buffer: frame.translucentParams } },
        { binding: 1, resource: { buffer: lists } },
        { binding: 2, resource: frame.depthView },
        { binding: 3, resource: zero },
        { binding: 4, resource: higher },
      ],
    }),
  );
}

/**
 * @internal A view's composite's group (composite.slang): what "exact" blended
 * (lit, unlit: bindings 3, 4), or the moments' zeroth and sums (2–4).
 */
export function compositeGroup(
  engine: TranslucencyEngine,
  frame: ViewFrame,
  role: number,
  pipeline: GPURenderPipeline,
  inputs: GPUTextureView[],
): GPUBindGroup {
  const first = 5 - inputs.length;
  return keptGroup(engine, frame, role, inputs, () =>
    engine.ctx.device.createBindGroup({
      label: "composite",
      layout: pipeline.getBindGroupLayout(0),
      entries: inputs.map((resource, i) => ({
        binding: first + i,
        resource,
      })),
    }),
  );
}

/** @internal */
export function keptGroup(
  engine: TranslucencyEngine,
  frame: ViewFrame,
  role: number,
  inputs: readonly (GPUBuffer | GPUTextureView)[],
  create: () => GPUBindGroup,
): GPUBindGroup {
  const kept = frame.translucentGroups[role];
  if (kept && kept.inputs.every((input, i) => input === inputs[i])) {
    return kept.group;
  }
  const group = create();
  frame.translucentGroups[role] = { group, inputs };
  return group;
}
