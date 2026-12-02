// Changing a content's custom shader without a frame of the engine's
// default material (`ModelPlacement.setShader` with `swap: "whenReady"`).
// A plain change moves the draws to the new shader's batches at once, and
// they draw the engine's stand-in until its pipelines are made. A swap keeps
// the draws where they are, asks the shader cache for the new shader's
// pipelines of every pass the draws' batches are drawn in (the one list the
// bundles' recording also uses: `batchKeys`), and moves the draws in one step
// once every pipeline a batch some view draws needs is made and the
// shader's textures are loaded.
import type { CustomShader } from "./CustomShader.ts";
import type { PipelineKey } from "./RenderContext.ts";
import type { World } from "./World.ts";
import { ALL_VIEWS } from "../render/layout.ts";
import {
  batchKeys,
  engineKeys,
  ghostsInAnyView,
} from "../render/world/surfaceKeys.ts";
import type { Batch, DrawHandle } from "./world/types.ts";

/** What a swap needs of the content it changes. A tileset's reuses it with its tiles' draws. */
export interface SwapContent {
  readonly world: Pick<
    World,
    | "ctx"
    | "draws"
    | "hasDraw"
    | "raster"
    | "clipSets"
    | "destroyed"
    | "contain"
  >;
  /**
   * The draws to change, now. A streaming content's change as it streams,
   * and a batch no view shows (a resident tile nobody selected) is asked for
   * but not waited for (`batchKeys`).
   */
  draws(): readonly DrawHandle[];
  /** Gives every one of `draws()` the shader at once. */
  apply(shader: CustomShader | undefined): void;
}

/** How often a swap looks again while the shader's textures load, ms. */
const TEXTURE_POLL_MS = 16;

export class ShaderSwap {
  private next: CustomShader | undefined;
  private pending_ = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private looking = false;
  /** Takes the swap out of the world's containment when it ends (`request`). */
  private uncontain: (() => void) | undefined;
  /**
   * Called when a pipeline asked for is made or failed. The cache clears the
   * callbacks it has just called, so the swap looks again after it has (and
   * asks again, which registers it again).
   */
  private readonly wake = () => {
    if (!this.looking) {
      this.looking = true;
      queueMicrotask(() => {
        this.looking = false;
        this.check();
      });
    }
  };

  constructor(private readonly content: SwapContent) {}

  /** Whether a swap is waiting for its pipelines. */
  get pending(): boolean {
    return this.pending_;
  }

  /**
   * Starts changing to `next`, in place of a swap still waiting (only the
   * latest wins). `current` is what the content draws with now: a swap to it
   * only ends a swap waiting to something else. A shader that fails (to
   * compile, or in a pipeline the content draws with) is never swapped to:
   * the engine's errors have it, and the content keeps `current`. Changes at
   * once if every pipeline is made already (an earlier shader returned to).
   */
  request(
    next: CustomShader | undefined,
    current: CustomShader | undefined,
  ): void {
    const { world } = this.content;
    this.cancel();
    if (next === current) {
      return;
    }
    this.next = next;
    this.pending_ = true;
    // A world that ends while the swap waits ends it too: a swap that waits
    // for a pipeline is woken by nothing then, and its callbacks and its
    // poll timer must not outlive the world (CS-1723).
    if (!world.destroyed) {
      this.uncontain ??= world.contain({ dispose: () => this.cancel() });
    }
    this.hold(next);
    this.check();
  }

  /** Drops a swap waiting (a plain change came, the content was removed): nothing is held, nothing waits. */
  cancel(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const next = this.next;
    this.next = undefined;
    this.pending_ = false;
    const uncontain = this.uncontain;
    this.uncontain = undefined;
    uncontain?.();
    this.release(next);
  }

  /**
   * Where the swap starts using `shader`'s resources (its uniforms and
   * textures, which `ShaderBindings.pending` makes). CS-972 makes
   * `ShaderBindings` count a shader's users (take on use, drop on release):
   * at its merge this is `shaderBindings.take(shader)`, one line, paired
   * with `release`.
   */
  private hold(shader: CustomShader | undefined): void {
    void shader;
  }

  /** Where the swap stops using the shader it held (`hold`): ended, superseded or cancelled. */
  private release(shader: CustomShader | undefined): void {
    void shader;
  }

  /** Asks for every pipeline, and changes the draws once they are all made. */
  private check(): void {
    const next = this.next;
    const { world } = this.content;
    if (!this.pending_) {
      return;
    }
    if (world.destroyed) {
      this.cancel();
      return;
    }
    const { shaders, shaderBindings } = world.ctx;
    const clipped = world.clipSets.inMask(ALL_VIEWS).length > 0;
    const ghosts = ghostsInAnyView(world.clipSets);
    const pipelines = world.ctx.pipelines;
    let ready = true;
    for (const draw of this.content.draws()) {
      if (!world.hasDraw(draw)) {
        continue;
      }
      const batch: Batch = world.draws.drawBatches[draw.index]!;
      // The engine's own pipelines, which every batch waits for before it
      // is drawn (CS-1711): made with the context, but for the later round.
      // One that failed never draws the batch: as a shader that fails, the
      // swap ends (the engine's errors have it), and the content keeps
      // `current`.
      if (!pipelines.laterAllMade()) {
        const state = pipelines.surfaceState(
          engineKeys(world, batch, ghosts),
          this.wake,
        );
        if (state === "failed") {
          this.cancel();
          return;
        }
        if (state === "waiting") {
          ready = false;
        }
      }
      // Otherwise the engine's own pipelines are there, unless routed.
      if (next === undefined && !batch.route) {
        continue;
      }
      const keys = batchKeys(world, batch, clipped, ghosts);
      const asked = (key: PipelineKey) =>
        shaders.pipeline(next, key, this.wake, batch.route) !== undefined;
      for (const key of keys.warm) {
        asked(key);
      }
      for (const key of keys.wait) {
        if (shaders.failed(next, key, batch.route)) {
          // Reported by the cache (`Engine.errors`); the content keeps what it has.
          this.cancel();
          return;
        }
        ready = asked(key) && ready;
      }
    }
    if (next && shaderBindings.pending(next)) {
      // Textures loading wake nothing here: look again soon.
      ready = false;
      this.timer ??= setTimeout(() => {
        this.timer = undefined;
        this.check();
      }, TEXTURE_POLL_MS);
    }
    if (ready) {
      // Applied before the hold is released: the draws then hold the shader themselves.
      this.content.apply(next);
      this.cancel();
    }
  }
}
