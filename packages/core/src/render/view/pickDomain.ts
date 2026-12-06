// The pick variant's pass (docs/design/geometry-through-placement-review.md, increment 5): what
// the opaque pass drew under a pixel, drawn again into a few pixels' targets
// (`PICK_SIZE` square) around it, with the same cull, vertex stage,
// placement and discards, writing the draw, the triangle and barycentrics or
// the patch draw's face and (u, v) (shaders/surface.slang, "the pick
// variant"). A kernel then reads the middle pixel and the hit triangle's
// stored positions (shaders/pickDomain.slang), and the CPU turns that into
// the content's own point (scene/pickDomain.ts).
//
// The pass is the world's cull and a bundle (`World.pickBundle`) over a view
// block of its own (`RenderContext.pickViewBuffer`), made for the window: the
// view's block as last written, with the planes of the window's frustum and
// the window itself (`writePickBlock`). It is never copied over the view's
// block, so nothing is put back after it (CS-1667).
import { shownWorld } from "../../scene/shownWorld.ts";
import {
  type CameraLens,
  lensPlanes,
  lensWindow,
  newLens,
} from "../../scene/projection.ts";
import { destroyGpu } from "../../gpu/deferredDestroys.ts";
import type { Camera } from "../../scene/Camera.ts";
import {
  PICK_DEPTH_FORMAT,
  PICK_FORMATS,
  PICK_RESULT_WORDS,
  PICK_SIZE,
  RECORD_WORDS,
  TERRAIN_CLIP_WORD,
  writePickBlock,
} from "../layout.ts";
import {
  NO_DRAW,
  readSample,
  type DomainSample,
} from "../../scene/pickDomain.ts";
import type { View } from "../../scene/View.ts";
import type { World } from "../../scene/World.ts";
import type { PickEngine } from "./picks.ts";
import type { ViewFrame } from "./viewFrameData.ts";
import { drawStrokePicks } from "../world/strokeDraws.ts";

/** A device's pick-variant resources: its targets, result and kernels' bind groups. */
export interface PickDomainResources {
  readonly ids: GPUTextureView;
  readonly values: GPUTextureView;
  readonly depth: GPUTextureView;
  readonly textures: readonly GPUTexture[];
  readonly result: GPUBuffer;
  readonly gather: GPUBindGroup;
  readonly readback: GPUBuffer[];
}

/** A pick variant's pass encoded, awaiting its readback. */
export interface PendingDomain {
  readonly readback: GPUBuffer;
  /** Buffers made for this pick alone, destroyed once it is read. */
  readonly disposables: readonly GPUBuffer[];
  /**
   * The terrain regions the pass stops at: set only for globes placed across
   * a curvilinear map, where the CPU can't trace the drawn terrain (`terrainStops`):
   * the pass's hit then stands in for the CPU's.
   */
  readonly stopsTerrain: boolean;
  readonly world: World;
}

const RESULT_BYTES = PICK_RESULT_WORDS * 4;
const NONE = 0xffffffff;

/** The device's pick-variant resources, made when first asked for. */
export function pickDomainResources(engine: PickEngine): PickDomainResources {
  const raster = engine.raster;
  if (raster.pickDomain) {
    return raster.pickDomain;
  }
  const { device, pipelines } = engine.ctx;
  const size = { width: PICK_SIZE, height: PICK_SIZE };
  const usage =
    GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
  const ids = device.createTexture({
    label: "pick.domain.ids",
    size,
    format: PICK_FORMATS[0],
    usage,
  });
  const values = device.createTexture({
    label: "pick.domain.values",
    size,
    format: PICK_FORMATS[1],
    usage,
  });
  const depth = device.createTexture({
    label: "pick.domain.depth",
    size,
    format: PICK_DEPTH_FORMAT,
    usage,
  });
  const result = device.createBuffer({
    label: "pick.domain.result",
    size: RESULT_BYTES,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  });
  const views = [ids, values, depth].map((t) => t.createView());
  const resources: PickDomainResources = {
    ids: views[0]!,
    values: views[1]!,
    depth: views[2]!,
    textures: [ids, values, depth],
    result,
    gather: device.createBindGroup({
      label: "pick.domain.gather",
      layout: pipelines.pickGather.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: views[0]! },
        { binding: 1, resource: views[1]! },
        { binding: 2, resource: views[2]! },
        { binding: 3, resource: { buffer: result } },
      ],
    }),
    readback: [],
  };
  raster.pickDomain = resources;
  return resources;
}

/**
 * The planes of the frustum of a window of the view, inward normals and
 * camera-relative (as `Camera.frustumPlanes`: left, right, bottom, top, near),
 * for the cull: `x0` to `x1` and `y0` to `y1` in the view's NDC, through the
 * view's projection (`lens`, any matrix: the window's side planes are
 * offset where its edge rays start, as an orthographic's are).
 */
export function windowPlanes(
  out: Float32Array | Float64Array,
  camera: Pick<Camera, "direction" | "right" | "up">,
  lens: CameraLens,
  window: readonly [number, number, number, number],
): void {
  lensPlanes(
    lensWindow(lens, window, scratchWindow),
    camera.direction,
    camera.up,
    camera.right,
    out,
  );
}
const scratchWindow = newLens();

/**
 * Encodes the pick variant for the pixel (`x`, `y`) of the view's frame, and
 * its readback. Undefined when the world has nothing to draw it with (no
 * frame prepared). The window's block is its own (`pickViewBuffer`), so the
 * view's isn't touched, in a tick or out of one. `terrain`: the terrain
 * regions the pass stops at and goes through (picks.ts `terrainStops`).
 */
export function encodeDomainPick(
  engine: PickEngine,
  enc: GPUCommandEncoder,
  view: View,
  frame: ViewFrame,
  x: number,
  y: number,
  terrain: { stops: number; through: number },
): PendingDomain | undefined {
  const world = shownWorld(view);
  // A view with clips picks through them: the pick variant has the clip test
  // too, and the view's own table (it is the shared one's content only while
  // the view's passes run).
  const clipped = frame.clipBytes > 0 && frame.clipBuffer !== undefined;
  const bundle = (clipped && world.clippedBundle("pick")) || world.pickBundle();
  if (!bundle || !frame.block) {
    return undefined;
  }
  const { device, pipelines } = engine.ctx;
  const resources = pickDomainResources(engine);
  const { width, height } = frame;
  // The window, in NDC: its center the pixel's, half a window's pixels each way.
  const cx = ((x + 0.5) / width) * 2 - 1;
  const cy = 1 - ((y + 0.5) / height) * 2;
  const hx = PICK_SIZE / width;
  const hy = PICK_SIZE / height;
  const camera = engine.bodyCamera(view);
  // The window in the view's NDC, as the pass's clip space is, through the
  // view's projection (`Camera.lens`).
  // With the pick window's switch on, the cull's window is wider by the
  // farthest a billboard reaches from its anchor (`WorldDraws.billboardReach`):
  // the cull tests a billboard at its anchor, by its mesh's bounds. The
  // reach grows as a billboard grows on screen (a larger instance scale or
  // displacement, or a larger scale on its transform or an ancestor) and
  // never shrinks; it misses only a sheared transform's sliver (its
  // comment says which). The window drawn stays the same.
  const reach = engine.ctx.pickWindow ? world.draws.billboardReach : 0;
  const rx = hx + (2 * reach) / width;
  const ry = hy + (2 * reach) / height;
  const planes = new Float32Array(20);
  windowPlanes(planes, camera, camera.lens(width / height), [
    cx - rx,
    cx + rx,
    cy - ry,
    cy + ry,
  ]);
  const { stops, through } = terrain;
  const block = frame.block.slice();
  writePickBlock(block, planes, [cx, cy, hx, hy], stops, through);
  const disposables: GPUBuffer[] = [];
  const own = (buffer: GPUBuffer) => {
    disposables.push(buffer);
    return buffer;
  };
  // A throw ends what the pass made and hasn't handed on (its readback
  // included), rather than dropping it.
  let readback: GPUBuffer | undefined;
  try {
    const staging = own(
      device.createBuffer({
        label: "pick.domain.block",
        size: block.byteLength,
        usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
      }),
    );
    device.queue.writeBuffer(staging, 0, block);
    enc.copyBufferToBuffer(
      staging,
      0,
      engine.ctx.pickViewBuffer,
      0,
      block.byteLength,
    );
    // With the pick window's switch on (scene/pickWindow.ts), the window
    // draws point sets, strokes and splats too: their lists, arguments and
    // splats are culled for the window, over the view's pixels (the
    // window's block keeps the view's projection and viewport, so a splat
    // lands at the view's pixel). The view's passes are done by now, and
    // each view culls again before its own.
    const everything = engine.ctx.pickWindow;
    world.encodeCull(
      enc,
      undefined,
      everything,
      everything ? width * height : 0,
      undefined,
      undefined,
      engine.ctx.pickViewBindGroup,
    );
    if (clipped) {
      enc.copyBufferToBuffer(
        frame.clipBuffer!,
        0,
        engine.ctx.currentClipBuffer,
        0,
        frame.clipBytes,
      );
    }
    const pass = enc.beginRenderPass({
      label: "pick.domain",
      timestampWrites: engine.raster.timer.passWrites("pick"),
      colorAttachments: [
        {
          view: resources.ids,
          clearValue: { r: NONE, g: NONE, b: NONE, a: NONE },
          loadOp: "clear",
          storeOp: "store",
        },
        {
          view: resources.values,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
      depthStencilAttachment: {
        view: resources.depth,
        depthClearValue: 0,
        depthLoadOp: "clear",
        depthStoreOp: "store",
      },
    });
    pass.executeBundles([bundle]);
    if (everything) {
      // What no bundle records: stroke sets, opaque and translucent, and
      // the point splats, after the bundle's draws as in the opaque pass.
      drawStrokePicks(world, pass);
      world.drawSplatPicks(pass);
    }
    pass.end();

    // The kernels: the middle pixel, then the hit triangle's corners from the
    // slab that holds its mesh (each slab with meshes is tried).
    const slabs = new Set<number>();
    const batches = world.draws.batchList;
    const owners = new Uint32Array(Math.max(1, batches.length));
    for (const batch of batches) {
      owners[batch.index] = batch.mesh.slab;
      if (!batch.patches && !batch.points) {
        slabs.add(batch.mesh.slab);
      }
    }
    const owned = own(
      device.createBuffer({
        label: "pick.domain.batchSlabs",
        size: owners.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      }),
    );
    device.queue.writeBuffer(owned, 0, owners);
    const compute = enc.beginComputePass({
      label: "pick.domain.read",
      timestampWrites: engine.raster.timer.passWrites("pick"),
    });
    compute.setPipeline(pipelines.pickGather);
    compute.setBindGroup(0, resources.gather);
    compute.dispatchWorkgroups(1);
    compute.setPipeline(pipelines.pickTriangle);
    for (const id of slabs) {
      const slab = world.slabs.get(id);
      const params = own(
        device.createBuffer({
          label: "pick.domain.slab",
          size: 32,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        }),
      );
      device.queue.writeBuffer(
        params,
        0,
        Uint32Array.of(id, 0, 0, 0, 0, 0, 0, 0),
      );
      compute.setBindGroup(
        0,
        device.createBindGroup({
          label: "pick.domain.triangle",
          layout: pipelines.pickTriangle.getBindGroupLayout(0),
          entries: [
            { binding: 2, resource: { buffer: world.recordBuffer } },
            { binding: 5, resource: { buffer: slab.vertexBuffer } },
            { binding: 6, resource: { buffer: slab.indexBuffer } },
            { binding: 8, resource: { buffer: resources.result } },
            { binding: 9, resource: { buffer: owned } },
            { binding: 10, resource: { buffer: params } },
          ],
        }),
      );
      compute.dispatchWorkgroups(1);
    }
    compute.end();
    readback =
      resources.readback.pop() ??
      device.createBuffer({
        label: "pick.domain.readback",
        size: RESULT_BYTES,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
    enc.copyBufferToBuffer(resources.result, 0, readback, 0, RESULT_BYTES);
    return {
      readback,
      disposables,
      stopsTerrain: stops !== 0 || through !== 0,
      world,
    };
  } catch (error) {
    for (const buffer of disposables) {
      destroyGpu(buffer);
    }
    if (readback) {
      destroyGpu(readback);
    }
    throw error;
  }
}

/**
 * What the pass read, once its readback is mapped: its sample, and the pool
 * and the buffers made for it given back. All or nothing: when it throws,
 * nothing is given back yet (`resolvePicks` frees it).
 */
export function readDomain(
  engine: PickEngine,
  domain: PendingDomain,
): DomainSample {
  const words = new Uint32Array(domain.readback.getMappedRange().slice(0));
  const sample = readSample(words);
  domain.readback.unmap();
  pickDomainResources(engine).readback.push(domain.readback);
  for (const buffer of domain.disposables) {
    destroyGpu(buffer);
  }
  return sample;
}

/**
 * Whether a sample is a hit on terrain the pass stood in for the CPU on:
 * a hit, on a draw with terrain regions, nearer than what the image holds.
 * `imageDepth` is the depth at the pixel's center (`pickedDepth`), where the
 * sample's is taken too; a near tie can go either way.
 */
export function standsInForTerrain(
  domain: PendingDomain,
  sample: DomainSample,
  imageDepth: number,
): boolean {
  if (
    !domain.stopsTerrain ||
    sample.draw === NO_DRAW ||
    !(sample.depth > imageDepth)
  ) {
    return false;
  }
  const { recordsU32 } = domain.world.draws;
  return recordsU32[sample.draw * RECORD_WORDS + TERRAIN_CLIP_WORD]! !== 0;
}
