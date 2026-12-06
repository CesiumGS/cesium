// Waiting for a view's first correct frame (`Engine.whenReady`, provisional).
import type { Engine } from "./Engine.ts";
import type { View } from "./View.ts";
import type { RevisionHost } from "./revisions.ts";
import { destroyedError } from "../gpu/destroyedError.ts";
import type { DrawHandle } from "./world/types.ts";

export interface WhenReadyOptions {
  /** Wait for these draws only (default: everything the view's world draws). */
  readonly draws?: readonly DrawHandle[];
  /**
   * Rejects with the signal's reason when it aborts. (A destroy of the
   * engine, the view or its world rejects with an `AbortError` of its own.)
   */
  readonly signal?: AbortSignal;
  /** Resolves anyway after this long, ms, with a warning (default: no limit). */
  readonly timeoutMs?: number;
}

type ReadyEngine = Pick<
  Engine,
  "onAfterTick" | "reportError" | "stats" | "views"
> &
  RevisionHost & {
    /** Whether the view went without a feature whose kernels compile (`Engine.kernelsWaiting`, internal). */
    kernelsWaiting(view: View): boolean;
    /** Calls `end` when the view is removed; returns its release (`Engine.onViewRemoved`, internal). */
    onViewRemoved(view: View, end: () => void): () => void;
  };

const WORLD_DESTROYED =
  "whenReady: the view's world was destroyed (with its engine, or removed).";

export function whenReady(
  engine: ReadyEngine,
  view: View,
  options: WhenReadyOptions = {},
): Promise<void> {
  const { draws, signal, timeoutMs } = options;
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    // Nothing is left to wait for once the view's world is destroyed (the
    // engine's destroy destroys its worlds) or the view removed: rejected
    // with an `AbortError`, which a host tells from a failure by its name
    // (CS-1723). Already so: rejected at once.
    // A view without a world (its world ended, CS-1405) waits on nothing.
    const world = view.world;
    if (world === undefined || world.destroyed) {
      reject(destroyedError(WORLD_DESTROYED));
      return;
    }
    const first = engine.stats.framesRendered;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (error?: unknown) => {
      stop();
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      releaseWorld();
      releaseView();
      if (error === undefined) {
        resolve();
      } else {
        reject(error);
      }
    };
    const onAbort = () => finish(signal!.reason ?? new Error("aborted"));
    // The world's own end calls this (not a tick: the loop may not run).
    const releaseWorld = world.contain({
      dispose: () => finish(destroyedError(WORLD_DESTROYED)),
    });
    // `removeView` calls this at once, for a loop that doesn't tick.
    const releaseView = engine.onViewRemoved(view, () =>
      finish(destroyedError("whenReady: the view was removed.")),
    );
    // After each frame of the loop: a frame must have rendered since the
    // call (it records the bundles and dices what was added), and then no
    // draw may have used a stand-in in any of them, nor the view gone
    // without a feature whose kernels still compile (CS-1720).
    const stop = engine.onAfterTick(() => {
      if (world.destroyed || view.world !== world) {
        finish(destroyedError(WORLD_DESTROYED));
      } else if (!engine.views.includes(view)) {
        finish(destroyedError("whenReady: the view was removed."));
      } else if (
        engine.stats.framesRendered > first &&
        world.ready(draws) &&
        !engine.kernelsWaiting(view)
      ) {
        finish();
      } else {
        engine.scene.revisions.bump("ready");
      }
    });
    signal?.addEventListener("abort", onAbort, { once: true });
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => {
        engine.reportError(
          "frame",
          `whenReady: not ready after ${timeoutMs} ms (a pipeline or texture is slow); showing what there is.`,
        );
        finish();
      }, timeoutMs);
    }
    engine.scene.revisions.bump("ready");
  });
}
