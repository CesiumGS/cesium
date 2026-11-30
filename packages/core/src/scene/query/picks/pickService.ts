// The pick query service (docs/design/pick-query-service.md, section 1): the
// only code that creates, advances or settles a pick. A pick is a request
// with one state at a time: queued, bound to a tick, mapping, then resolved,
// failed or canceled. The service holds every request in its registry of
// pending operations (`PendingOperations`), and each settles exactly once.
//
// Until the renderer's encode-only seam exists, the renderer's own path
// (render/view/picks.ts) still encodes, maps and merges, but each request it
// takes carries the service's narrow sink (`PickSink`) in place of
// resolvers: it hands the raw word, depth and window sample back, and the
// service builds the answer and settles.
import type { CameraRecord } from "../../Camera.ts";
import type { CameraLens } from "../../projection.ts";
import type { PickPositionResult, PickResult, View } from "../../View.ts";
import type { World } from "../../World.ts";
import {
  type CorePick,
  type PickTick,
  alongRay,
  corePick,
  depthDistance,
  hitOfWord,
  pickResult,
} from "../../pick.ts";
import type { DomainSample } from "../../pickDomain.ts";
import { PendingOperations } from "../../pendingOperations.ts";
import type { IdRead } from "../../world/slotHold.ts";

/** @internal Requests the renderer is handed per view in one tick, oldest first. */
export const PICKS_PER_TICK = 4;

/** @internal Requests a view's queue holds; one past it settles at once with `"busy"`. */
export const MAX_PENDING_PICKS = 64;

/** @internal What a request asks: `View.pick`'s, `pickPosition`'s or `pickPoint`'s answer. */
export type PickKind = "pick" | "position" | "point";

/** @internal Each kind's answer. */
export interface PickAnswers {
  pick: PickResult;
  position: PickPositionResult;
  point: CorePick;
}

/** @internal Why a request settled without a hit. */
export type PickMissReason =
  | "nothing" // nothing pickable drawn there (the sky, empty space)
  | "hidden" // a feature a style hides is there
  | "outside" // the point is outside the view
  | "view-disabled"
  | "view-removed"
  | "no-world" // the view's world ended
  | "superseded" // a picker's later request replaced it
  | "disposed" // its picker was disposed
  | "busy" // the view's queue was full
  | "failed" // reported in Engine.errors, with the kind "pick"
  | "unsupported" // this engine's device can't answer picks
  | "engine-ended";

/** @internal The tick a request was bound to: the image it describes. */
export interface PickBound {
  readonly tick: number;
}

/**
 * @internal How a request settled: its answer, or no answer and a reason.
 * `bound` only when it was bound to a tick before it settled.
 */
export interface PickOutcome<T> {
  readonly value: T | undefined;
  readonly reason: PickMissReason | undefined;
  readonly bound: PickBound | undefined;
}

/** @internal The body anchor's camera of a pick's tick, to turn its depth into a position. */
export interface PositionCamera {
  /** The record the pick used, in the body anchor's coordinates. */
  readonly cameraRecord: CameraRecord;
  readonly position: Float64Array;
  readonly direction: Float64Array;
  readonly up: Float64Array;
  readonly right: Float64Array;
  readonly lens: CameraLens;
  readonly ndcX: number;
  readonly ndcY: number;
}

/** @internal What the renderer kept of the tick it encoded a request in. */
export interface PickContext {
  /** The camera record the pick used (`PickResult.camera`). */
  readonly cameraRecord: CameraRecord;
  /** For a `"point"` request: what the pick keeps of its tick. */
  readonly tick?: PickTick;
  /** For a `"position"` request: the body anchor's camera. */
  readonly camera?: PositionCamera;
}

/** @internal What the renderer read back for a request: nothing in it is identity. */
export interface RawPick {
  /** The 32-bit word under the pixel, after the renderer merged its stand-ins. */
  readonly word: number;
  /** The depth there (reversed: 0 is the sky). */
  readonly depth: number;
  /** What the pick variant's window read, when it ran. */
  readonly sample: DomainSample | undefined;
  readonly context: PickContext;
}

/**
 * @internal The renderer's side of a request: it reports, never settles.
 * `mapping` when its readback's map begins; then `complete` with what it
 * read, or `fail` when encoding, mapping or reading threw. A call for a
 * request that has settled meanwhile only ends its read.
 */
export interface PickSink {
  mapping(id: number): void;
  complete(id: number, raw: RawPick): void;
  fail(id: number, error: unknown): void;
}

/** @internal A request handed to the renderer for this tick. */
export interface PickTake {
  readonly id: number;
  readonly kind: PickKind;
  /** Device pixels relative to the view's top-left. */
  readonly x: number;
  readonly y: number;
  readonly sink: PickSink;
}

/** @internal What the service asks of its engine. */
export interface PickServiceHost {
  /** Whether the engine's device answers picks (`RenderDevice.canPick`). */
  canPick(): boolean;
  /** Reports in `Engine.errors` with the kind `"pick"`. */
  report(message: string): void;
  /** Wakes the loop: a view wants a tick for its picks. */
  wake(): void;
  /** The engine's tick number, for what a request is bound to. */
  tick(): number;
}

/** @internal What the service reads of a view. */
export type PickView = Pick<View, "enabled" | "world"> & {
  pickSlot: ViewPicks | undefined;
};

type State =
  "queued" | "bound" | "mapping" | "resolved" | "failed" | "canceled";

interface PickRequest {
  readonly id: number;
  readonly kind: PickKind;
  readonly x: number;
  readonly y: number;
  readonly slot: ViewPicks;
  state: State;
  /** Taken by the renderer, and its readback hasn't ended. */
  inFlight: boolean;
  bound: PickBound | undefined;
  /** The world it was bound in. */
  world: World | undefined;
  /** Its read of draw IDs, from its binding until its readback ends (`World.holdIds`). */
  ids: IdRead | undefined;
}

const UNBOUND = Object.freeze({ value: undefined, bound: undefined });

/**
 * @internal A view's own pick state, kept in the view's slot (`View.pickSlot`,
 * lifetime rule 5): its queue, and whether it was removed.
 */
export class ViewPicks {
  /** Requests waiting for a tick, oldest first. */
  readonly queue: PickRequest[] = [];
  /** The view was removed: every pick on it settles with `"view-removed"`. */
  removed = false;
  /** The world whose end the slot hears, and how to stop hearing it. */
  watched: World | undefined;
  unwatch: (() => void) | undefined;

  constructor(
    readonly service: PickService,
    readonly view: PickView,
  ) {}

  /** A request of `kind` at (`x`, `y`), in device pixels relative to the view's top-left. */
  request<K extends PickKind>(
    kind: K,
    x: number,
    y: number,
  ): Promise<PickOutcome<PickAnswers[K]>> {
    return this.service.open(this, kind, x, y).promise as Promise<
      PickOutcome<PickAnswers[K]>
    >;
  }

  /** The view was disabled: what it has settles with `"view-disabled"`. */
  disabled(): void {
    this.service.settleSlot(this, "view-disabled");
  }

  /** A latest-wins handle for hover (`Picker`). */
  picker<K extends PickKind>(kind: K): Picker<K> {
    return new Picker(this, kind);
  }
}

/**
 * @internal Latest wins: a handle that holds at most one request. A new
 * request settles the one before with `"superseded"`, at once, whatever its
 * state; `dispose` settles the one it holds with `"disposed"`, and so does
 * every request after.
 */
export class Picker<K extends PickKind> {
  private held: number | undefined;
  private disposed = false;

  constructor(
    private readonly slot: ViewPicks,
    private readonly kind: K,
  ) {}

  at(x: number, y: number): Promise<PickOutcome<PickAnswers[K]>> {
    const service = this.slot.service;
    if (this.held !== undefined) {
      service.cancel(this.held, "superseded");
      this.held = undefined;
    }
    const op = service.open(
      this.slot,
      this.kind,
      x,
      y,
      this.disposed ? "disposed" : undefined,
    );
    if (!this.disposed) {
      this.held = op.id;
    }
    return op.promise as Promise<PickOutcome<PickAnswers[K]>>;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.held !== undefined) {
      this.slot.service.cancel(this.held, "disposed");
      this.held = undefined;
    }
  }
}

/**
 * @internal A view's request outside any engine's service: there is no device
 * to answer it, so it settles at once with `"unsupported"`.
 */
export function requestPick<K extends PickKind>(
  slot: ViewPicks | undefined,
  kind: K,
  x: number,
  y: number,
): Promise<PickOutcome<PickAnswers[K]>> {
  return slot
    ? slot.request(kind, x, y)
    : Promise.resolve({ ...UNBOUND, reason: "unsupported" });
}

/** @internal One per engine: the only place a pick is settled. */
export class PickService {
  private readonly ops = new PendingOperations<PickOutcome<unknown>>();
  /** Every request not yet both settled and out of the renderer's hands. */
  private readonly requests = new Map<number, PickRequest>();
  private readonly slots = new Set<ViewPicks>();
  /** Requests bound in the render call under way whose readback hasn't begun. */
  private readonly taken: PickRequest[] = [];
  private ended = false;
  /** What the renderer reports through. */
  readonly sink: PickSink = {
    mapping: (id) => this.mapping(id),
    complete: (id, raw) => this.complete(id, raw),
    fail: (id, error) => this.fail(id, error),
  };

  constructor(private readonly host: PickServiceHost) {}

  /** Requests pending (not yet settled). */
  get pending(): number {
    return this.ops.size;
  }

  /** Requests whose readback the renderer still holds, settled or not. */
  get inFlight(): number {
    let n = 0;
    for (const request of this.requests.values()) {
      n += request.inFlight ? 1 : 0;
    }
    return n;
  }

  /** A view was added: its slot. */
  attach(view: PickView): ViewPicks {
    const slot = new ViewPicks(this, view);
    view.pickSlot = slot;
    this.slots.add(slot);
    return slot;
  }

  /** A view was removed: what it has settles with `"view-removed"`, and so does every pick after. */
  detach(view: PickView): void {
    const slot = view.pickSlot;
    if (!slot || slot.service !== this) {
      return;
    }
    slot.removed = true;
    this.settleSlot(slot, "view-removed");
    this.unwatch(slot);
    this.slots.delete(slot);
  }

  /** The engine ended: everything settles with `"engine-ended"`, and so does every pick after. */
  end(): void {
    if (this.ended) {
      return;
    }
    this.ended = true;
    for (const request of [...this.requests.values()]) {
      this.settle(request, undefined, "engine-ended");
    }
    for (const slot of this.slots) {
      this.unwatch(slot);
    }
    this.slots.clear();
  }

  /** Whether `view` wants a tick for its picks. */
  wants(view: PickView): boolean {
    const slot = view.pickSlot;
    return (
      slot !== undefined &&
      slot.service === this &&
      !slot.removed &&
      view.enabled &&
      slot.queue.length > 0
    );
  }

  /**
   * Binds up to `max` of the view's queued requests, oldest first, to the
   * tick being encoded, and hands them to the renderer. Each holds the draw
   * IDs it will read (`World.holdIds`) until its readback ends.
   */
  take(view: PickView, max = PICKS_PER_TICK): PickTake[] {
    const out: PickTake[] = [];
    if (!this.wants(view)) {
      return out;
    }
    const queue = view.pickSlot!.queue;
    const count = Math.min(Math.max(0, Math.floor(max)), PICKS_PER_TICK);
    while (out.length < count && queue.length > 0) {
      const request = queue[0]!;
      const world = view.world;
      if (world.destroyed) {
        this.settle(request, undefined, "no-world");
        continue;
      }
      queue.shift();
      request.state = "bound";
      request.bound = { tick: this.host.tick() };
      request.world = world;
      request.ids = world.holdIds();
      request.inFlight = true;
      this.taken.push(request);
      out.push({
        id: request.id,
        kind: request.kind,
        x: request.x,
        y: request.y,
        sink: this.sink,
      });
    }
    return out;
  }

  /**
   * A render call ended, returned or thrown: a request it bound whose
   * readback never began (its encode was skipped or threw past the
   * renderer) fails, rather than waiting forever.
   */
  afterRender(): void {
    for (const request of this.taken.splice(0)) {
      if (request.inFlight && request.state === "bound") {
        this.fail(
          request.id,
          new Error("its tick ended before its readback began"),
        );
      }
    }
  }

  /** Opens a request on `slot`: queued, or settled at once with `refused` or the reason the slot gives. */
  open(
    slot: ViewPicks,
    kind: PickKind,
    x: number,
    y: number,
    refused?: PickMissReason,
  ): { id: number; promise: Promise<PickOutcome<unknown>> } {
    const op = this.ops.open();
    const request: PickRequest = {
      id: op.id,
      kind,
      x,
      y,
      slot,
      state: "queued",
      inFlight: false,
      bound: undefined,
      world: undefined,
      ids: undefined,
    };
    this.requests.set(op.id, request);
    const reason = refused ?? this.refusal(slot);
    if (reason) {
      this.settle(request, undefined, reason);
      return op;
    }
    slot.queue.push(request);
    this.watch(slot);
    this.host.wake();
    return op;
  }

  /** Settles request `id` at once with `reason`, whatever its state; a readback it holds is dropped. */
  cancel(id: number, reason: "superseded" | "disposed"): void {
    const request = this.requests.get(id);
    if (request) {
      this.settle(request, undefined, reason);
    }
  }

  /** Settles every request of `slot`, queued or in flight, with `reason`. */
  settleSlot(slot: ViewPicks, reason: PickMissReason): void {
    for (const request of [...this.requests.values()]) {
      if (request.slot === slot) {
        this.settle(request, undefined, reason);
      }
    }
  }

  private refusal(slot: ViewPicks): PickMissReason | undefined {
    if (this.ended) {
      return "engine-ended";
    }
    if (slot.removed || slot.service !== this) {
      return "view-removed";
    }
    if (!this.host.canPick()) {
      return "unsupported";
    }
    if (!slot.view.enabled) {
      return "view-disabled";
    }
    if (slot.view.world.destroyed) {
      return "no-world";
    }
    if (slot.queue.length >= MAX_PENDING_PICKS) {
      return "busy";
    }
    return undefined;
  }

  private mapping(id: number): void {
    const request = this.requests.get(id);
    if (request?.inFlight && request.state === "bound") {
      request.state = "mapping";
    }
  }

  private complete(id: number, raw: RawPick): void {
    const request = this.requests.get(id);
    if (!request?.inFlight) {
      return;
    }
    try {
      if (this.ops.has(id)) {
        // Identity is read now, while the read still holds the slots.
        const value = this.answer(request, raw);
        this.settle(
          request,
          value,
          value === undefined ? "nothing" : undefined,
        );
      }
    } catch (error) {
      this.failed(request, error);
    } finally {
      this.land(request);
    }
  }

  private fail(id: number, error: unknown): void {
    const request = this.requests.get(id);
    if (!request?.inFlight) {
      return;
    }
    try {
      this.failed(request, error);
    } finally {
      this.land(request);
    }
  }

  /** A pending request failed: reported once in `Engine.errors`, settled with `"failed"`. */
  private failed(request: PickRequest, error: unknown): void {
    if (!this.ops.has(request.id)) {
      return; // settled already (superseded, removed, ended): nothing to report
    }
    const message = error instanceof Error ? error.message : String(error);
    try {
      this.host.report(`A pick failed: ${message}`);
    } finally {
      this.settle(request, undefined, "failed");
    }
  }

  /** The renderer is done with a request's readback: its read ends. */
  private land(request: PickRequest): void {
    request.inFlight = false;
    this.release(request);
  }

  private settle(
    request: PickRequest,
    value: unknown,
    reason: PickMissReason | undefined,
  ): void {
    if (!this.ops.has(request.id)) {
      return;
    }
    request.state =
      reason === undefined || reason === "nothing"
        ? "resolved"
        : reason === "failed"
          ? "failed"
          : "canceled";
    const queue = request.slot.queue;
    const at = queue.indexOf(request);
    if (at >= 0) {
      queue.splice(at, 1);
    }
    this.ops.settle(request.id, { value, reason, bound: request.bound });
    if (!request.inFlight) {
      this.release(request);
    }
  }

  /** A request settled and out of the renderer's hands: its read ends and the service forgets it. */
  private release(request: PickRequest): void {
    if (this.ops.has(request.id)) {
      return;
    }
    const ids = request.ids;
    request.ids = undefined;
    this.requests.delete(request.id);
    ids?.end();
  }

  /** The answer a request's raw readback gives: undefined for nothing there. */
  private answer(request: PickRequest, raw: RawPick): unknown {
    const { context } = raw;
    switch (request.kind) {
      case "point":
        return context.tick
          ? corePick(context.tick, raw.word, raw.depth, raw.sample)
          : undefined;
      case "position": {
        const c = context.camera;
        // The distance along the view axis, through the projection
        // (`depthDistance`), then along the pixel's ray.
        const z = c && depthDistance(c.lens, raw.depth);
        return c && z !== undefined
          ? {
              position: alongRay(c, c.lens, c.ndcX, c.ndcY, z),
              camera: c.cameraRecord,
            }
          : undefined;
      }
      case "pick": {
        const world = request.world!;
        return pickResult(
          world,
          hitOfWord(world, raw.word),
          context.cameraRecord,
        );
      }
    }
  }

  /** The slot hears its view's world end while it has requests: they settle with `"no-world"`. */
  private watch(slot: ViewPicks): void {
    const world = slot.view.world;
    if (slot.watched === world) {
      return;
    }
    this.unwatch(slot);
    slot.watched = world;
    slot.unwatch = world.contain({
      dispose: () => {
        slot.watched = undefined;
        slot.unwatch = undefined;
        for (const request of [...this.requests.values()]) {
          if (
            request.slot === slot &&
            (request.world ?? slot.view.world) === world
          ) {
            this.settle(request, undefined, "no-world");
          }
        }
      },
    });
  }

  private unwatch(slot: ViewPicks): void {
    slot.unwatch?.();
    slot.unwatch = undefined;
    slot.watched = undefined;
  }
}
