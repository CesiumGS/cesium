// The renderer seam (docs/superpowers/plans/2026-11-13-webgl2-renderer.md,
// "The interfaces"): what the scene side reaches a renderer through. A
// device per engine, a renderer per view inside it, and a mirror per world:
// the device's copy of the world's neutral draw data (`WorldDraws`).
//
// WebGPU is the first and only implementation (src/render/webgpuDevice.ts).
// These are internal types: nothing here is exported from an entry point.
// They name no GPU type, so a second device (src/webgl2/, CS-35) can
// implement them.
import type { ContentTextures, ImageryDevice } from "./contentResources.ts";
import type { Facts, SupportReport } from "../profile/types.ts";
import type {
  PickReadback,
  PickWindowRequest,
} from "./query/picks/pickService.ts";
import type { SlotKey } from "./containment.ts";
import type { RenderTarget } from "./renderTarget.ts";
import type { View } from "./View.ts";
import type { World } from "./World.ts";

/** Which device an engine draws with (`Facts.renderer`). */
export type RenderDeviceKind = Facts["renderer"];

/**
 * What a device may ask of its engine: the views it draws, a way to report
 * what went wrong (`Engine.errors`) and to wake the loop. Names no GPU type,
 * so the WebGL 2 tier (src/webgl2/) can hold it.
 */
export interface DeviceHost {
  readonly views: readonly View[];
  report(kind: "device" | "frame", message: string): void;
  wake(): void;
  /** A tick drew `views` views: the engine counts the frame (`FrameStats`). */
  drewFrame(views: number): void;
}

/**
 * One per engine: where GPU resources live (a WebGPU device today). Views
 * on one device share its resources; only their targets differ.
 */
export interface RenderDevice {
  readonly kind: RenderDeviceKind;
  /** What was observed about the device (the profiles plan's facts, under its renderer's own names). */
  readonly facts: Facts;
  /**
   * Whether this device answers picks: where it doesn't, the pick query
   * service settles each pick at once with `"unsupported"`, and the device
   * never sees one (scene/query/picks/pickService.ts).
   */
  readonly canPick: boolean;
  /** The device's copy of a world, made once with it. */
  createWorld(world: World): WorldMirror;
  /** What draws one view, made when the view is added. */
  createRenderer(view: View): ViewRenderer;
  /**
   * The one seam call for picks. Takes `requests` of `view`, which the pick
   * query service bound to this tick, and returns one readback each, in
   * order. The device encodes them in its next `render`, inside that
   * tick's one submission: after the view's own passes where the view
   * draws, and from its last image (which `ViewRenderer.rendered` says is
   * current) where it doesn't. Each readback's `mapped` yields the raw
   * words, or rejects when encoding, the map or the read failed, or when
   * the tick's submission was rejected or never ran; the buffers a failed
   * readback held end through `destroyGpu`. It never settles a pick and
   * never ends a scene node. Only where `canPick` is true.
   */
  encodePicks(
    view: View,
    requests: readonly PickWindowRequest[],
  ): readonly PickReadback[];
  /**
   * Draws one tick: the enabled views whose targets are in `targets` (every
   * enabled view's when not given), in one submission, and encodes the
   * picks `encodePicks` was handed. `views` is the mask of the views drawn
   * because something of theirs changed. An empty `targets` draws no view:
   * a tick of picks only, on views whose last images are current.
   */
  render(tick: RenderTick): void;
  destroy(): void;
}

/** One tick's draws (`RenderDevice.render`). */
export interface RenderTick {
  /** Tilesets were updated this tick (the loop's tick, not a capture). */
  readonly tilesetsUpdated: boolean;
  readonly targets?: ReadonlySet<RenderTarget>;
  /**
   * The views drawn because something of theirs changed, as a mask of view
   * bits (`Engine.viewBit`: `1 << n` for view number `n`).
   */
  readonly views?: number;
}

/**
 * A device's copy of a world. It reads the world's neutral draw data
 * (`World.draws`: records, batches, transforms, instances, materials) and
 * drains its change log once a tick, before the views that draw the world.
 */
export interface WorldMirror {
  /** Copies geometry written since the last tick to the device now. */
  sync(): void;
  /**
   * Queues `data` for the world's geometry slab `slab` (`Slabs`), at byte
   * `offset` in its vertex or index arena, copied to the device at `sync`.
   * The device keeps the bytes from now: the caller may reuse `data`.
   */
  queueUpload(
    slab: number,
    arena: "vertex" | "index",
    offset: number,
    data: Float32Array | Uint32Array,
  ): void;
  /** Content's textures on the device (glTF's, `gltfModel.ts`). */
  readonly textures: ContentTextures;
  /** The world's globe imagery on the device: its slices and compositors. */
  readonly imagery: ImageryDevice;
  destroy(): void;
}

/** What draws one view on its engine's device. */
export interface ViewRenderer {
  readonly view: View;
  /**
   * What the view supports on this device, in scene terms (`View.support`):
   * from the device's facts (src/profile/support.ts), made again after
   * device loss. Undefined for a device with no support rules yet.
   */
  readonly support: SupportReport | undefined;
  /**
   * A frame of this view was drawn: its last image is current, so a pick
   * can be encoded from it without drawing again (`RenderDevice.encodePicks`).
   */
  readonly rendered: boolean;
  /** The view's exposure scale for this tick (its observer's exposure). */
  exposure(): number;
  /** Releases what the device holds for the view. */
  destroy(): void;
}

/**
 * State kept on each view under one slot key, read and written by view as
 * a table would be (rule 5: no table keyed by a node). It lives in the
 * view's own slots (`View.slots`), so it ends with the view. Its walks go
 * over `views()`, in order: the views that can hold it.
 */
export class OnViews<T> implements Iterable<[View, T]> {
  constructor(
    private readonly key: SlotKey<T>,
    private readonly views: () => readonly View[],
  ) {}

  get(view: View): T | undefined {
    return view.slots.get(this.key);
  }

  has(view: View): boolean {
    return view.slots.has(this.key);
  }

  set(view: View, value: T): this {
    view.slots.set(this.key, value);
    return this;
  }

  /** Drops the view's value; true when it had one. */
  delete(view: View): boolean {
    const had = view.slots.has(this.key);
    view.slots.delete(this.key);
    return had;
  }

  /** The values of the views that have one, in view order. */
  *values(): IterableIterator<T> {
    for (const view of this.views()) {
      const value = view.slots.get(this.key);
      if (value !== undefined) {
        yield value;
      }
    }
  }

  /** The views that have a value, with it, in view order. */
  *[Symbol.iterator](): IterableIterator<[View, T]> {
    for (const view of this.views()) {
      const value = view.slots.get(this.key);
      if (value !== undefined) {
        yield [view, value];
      }
    }
  }
}
