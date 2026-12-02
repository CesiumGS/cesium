// When the render context's later compile round starts (CS-1720): once the
// content workers answer, or after a bound. The engine's side; the round
// itself is gpu/laterPipelines.ts.

/** What started the later round: a content worker's first message, or the bound. */
export type LaterTrigger = "workers" | "bound";

/**
 * Calls `start` once, when `signal` settles (the content workers answered,
 * `WorkerPool.answered`) or `waitMs` after now, whichever comes first, so a
 * page whose workers never answer (one with no content) waits no longer
 * than that; `start` is told which. Returns what cancels it (the engine
 * destroyed first).
 */
export function startAfter(
  start: (trigger: LaterTrigger) => void,
  signal: PromiseLike<unknown>,
  waitMs: number,
): () => void {
  let done = false;
  const go = (trigger: LaterTrigger) => {
    if (!done) {
      done = true;
      clearTimeout(timer);
      start(trigger);
    }
  };
  const timer = setTimeout(() => go("bound"), waitMs);
  signal.then(
    () => go("workers"),
    () => go("workers"),
  );
  return () => {
    done = true;
    clearTimeout(timer);
  };
}
