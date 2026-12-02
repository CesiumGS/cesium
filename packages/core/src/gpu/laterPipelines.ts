// The pipelines a context compiles after it is made (CS-1711, CS-1720): what
// no first frame draws with. The context is made once the first frame's
// pipelines are ready, so `Engine.create` resolves without waiting for
// these: the engine's surface pipelines for kinds a first frame doesn't have,
// and the render context's kernels for features off at a first frame. The
// round is armed with the context and starts later, once the content
// workers answer (scene/laterRound.ts `startAfter`), so it doesn't compete with their start; a
// pipeline asked for before then starts at once (`state` with `demand`). A
// draw or a pass that needs one waits for it by name here (`state`), never
// with a stand-in. A context made again (CS-1645 will make one after a lost
// device) makes a round of its own, and with it a `made` promise of its own
// (`Engine.pipelinesReady`, CS-1719).

import { destroyedError } from "./destroyedError.ts";

/** Reports a pipeline that failed: the engine's errors, kind "pipeline". */
export type LaterReport = (message: string) => void;

/** What a device's `lost` promise gives, as much of it as the round reads. */
export interface LaterLoss {
  readonly reason?: string;
  readonly message: string;
}

/**
 * Where a draw's pipelines are: all made; one still compiling (it waits);
 * or one failed (it is never drawn: the failure was reported once).
 */
export type LaterState = "made" | "waiting" | "failed";

const DESTROYED_MESSAGE =
  "The engine was destroyed before every pipeline was made.";

export class LaterPipelines<K extends string, P = GPURenderPipeline> {
  private readonly made_ = new Map<K, P>();
  private readonly failed_ = new Set<K>();
  private readonly waiting = new Map<K, Set<() => void>>();
  private readonly keys: ReadonlySet<K>;
  /** The keys whose compile was asked for. */
  private readonly begun = new Set<K>();
  private report: LaterReport | undefined;
  private lost = false;
  private left: number;
  private settle!: () => void;
  private resolveMade!: () => void;
  private rejectMade!: (error: Error) => void;
  /** The failure reports waiting for their task (`begin`): none outlives the round's end. */
  private readonly reports = new Set<ReturnType<typeof setTimeout>>();
  /**
   * Settles when every pipeline of the round has, made or failed; or once
   * the device is lost (or the engine destroyed), whatever is left.
   */
  readonly settled: Promise<void>;
  /**
   * Resolves once every pipeline of the round is made, so not before the
   * round starts. Rejects at the first that fails, once it is in the
   * engine's errors, with the same message (naming the pipeline and what
   * stays off); or, if the device is lost first, saying so, whether or not
   * the round had started. If the engine is destroyed first it rejects with
   * an `AbortError` `DOMException` (`destroyedError`), which a host tells
   * from a failure by its `name`. Never unhandled: it is caught here, and an
   * awaiter still sees the rejection.
   */
  readonly made: Promise<void>;

  constructor(
    keys: readonly K[],
    private readonly make: (key: K) => Promise<P>,
    /** What a failure of `key` means, after its message: the draws, or the feature, left out. */
    private readonly consequence: (key: K) => string = () =>
      "the draws that need it are not drawn",
  ) {
    this.keys = new Set(keys);
    this.left = this.keys.size;
    this.settled = new Promise((resolve) => (this.settle = resolve));
    this.made = new Promise((resolve, reject) => {
      this.resolveMade = resolve;
      this.rejectMade = reject;
    });
    this.made.catch(() => {});
    if (this.left === 0) {
      this.settle();
      this.resolveMade();
    }
  }

  /**
   * Whether every pipeline of the round was made: nothing waits, and
   * nothing is held for a failure. False while one compiles or is still to
   * start, and for good once one has failed.
   */
  get allMade(): boolean {
    return this.made_.size === this.keys.size;
  }

  /** Whether every compile of the round was asked for. */
  get started(): boolean {
    return this.begun.size === this.keys.size;
  }

  /**
   * Readies the round: nothing compiles yet (`start`, or a `state` that
   * demands one). A failure is reported through `report` (the engine's
   * errors) a task later, unless the device was lost by then (`lost` has
   * resolved): the loss is the report, and a compile that fails with it is
   * no failure of its own. Either way what needs it is never drawn. The
   * loss is heard from here, so one before the round starts still rejects
   * `made` and settles `settled`; after it, nothing more is asked for, every
   * pipeline not made counts as failed, and what waits for one is called.
   */
  arm(report: LaterReport, lost: PromiseLike<LaterLoss>): void {
    if (this.report) {
      return;
    }
    this.report = report;
    void lost.then((info) =>
      this.end(
        info.reason === "destroyed"
          ? destroyedError(DESTROYED_MESSAGE)
          : new Error(
              `The GPU device was lost before every pipeline was made (${info.message}).`,
            ),
      ),
    );
  }

  /**
   * The engine is destroyed: ends the round as a loss does (`arm`), at once,
   * without waiting for the device's `lost` (which says the same a task
   * later, and finds this done). A promise already settled keeps its outcome.
   */
  destroy(): void {
    this.end(destroyedError(DESTROYED_MESSAGE));
  }

  /**
   * The round's end, by a loss or a destroy, once: `made` rejects with
   * `why` unless it resolved, `settled` settles, nothing more is asked for,
   * every pipeline not made counts as failed, and what waits for one is
   * called, to read "failed" and give up. A failure report still waiting for
   * its task is dropped: the end is the report.
   */
  private end(why: Error): void {
    if (this.lost) {
      return;
    }
    this.lost = true;
    if (!this.allMade) {
      this.rejectMade(why);
    }
    this.settle();
    for (const timer of this.reports) {
      clearTimeout(timer);
    }
    this.reports.clear();
    const calls: Array<() => void> = [];
    for (const key of this.keys) {
      if (!this.made_.has(key) && !this.failed_.has(key)) {
        this.failed_.add(key);
        calls.push(...(this.waiting.get(key) ?? []));
        this.waiting.delete(key);
      }
    }
    this.waiting.clear();
    for (const call of calls) {
      call();
    }
  }

  /**
   * Starts every compile of the round not started yet. Armed first: the
   * context arms its round as it is made (`createRenderContext`), so a
   * start before that is a mistake, and throws rather than start nothing
   * for good.
   */
  start(): void {
    if (!this.report) {
      throw new Error(
        "[cesium/next] the later pipeline round was started before it was armed (LaterPipelines.arm)",
      );
    }
    for (const key of this.keys) {
      this.begin(key);
    }
  }

  /** The pipeline `key`, once made; undefined before, or if it failed. */
  get(key: K): P | undefined {
    return this.made_.get(key);
  }

  /** Whether the pipeline `key` failed. */
  failed(key: K): boolean {
    return this.failed_.has(key);
  }

  /**
   * Where `keys` are (a key this round doesn't make is the first round's,
   * made before the context): "failed" if one failed; else "waiting" if one
   * still compiles or is still to start, and `ready` is then called once
   * when each such one settles; else "made". With `demand`, a waiting one
   * the round hasn't started starts now: something needs it before the
   * round's turn.
   */
  state(keys: Iterable<K>, ready: () => void, demand = true): LaterState {
    const pending: K[] = [];
    for (const key of keys) {
      if (!this.keys.has(key) || this.made_.has(key)) {
        continue;
      }
      if (this.failed_.has(key)) {
        return "failed";
      }
      pending.push(key);
    }
    for (const key of pending) {
      let calls = this.waiting.get(key);
      if (!calls) {
        calls = new Set();
        this.waiting.set(key, calls);
      }
      calls.add(ready);
    }
    if (demand) {
      for (const key of pending) {
        this.begin(key);
      }
    }
    return pending.length > 0 ? "waiting" : "made";
  }

  /** Whether every one of `keys` is made (a key this round doesn't make is). Asks for nothing. */
  allOf(keys: Iterable<K>): boolean {
    for (const key of keys) {
      if (this.keys.has(key) && !this.made_.has(key)) {
        return false;
      }
    }
    return true;
  }

  private begin(key: K): void {
    const report = this.report;
    if (!report || this.lost || this.begun.has(key)) {
      return;
    }
    this.begun.add(key);
    let making: Promise<P>;
    try {
      making = this.make(key);
    } catch (error) {
      making = Promise.reject(error);
    }
    making.then(
      (pipeline) => {
        this.made_.set(key, pipeline);
        if (this.allMade) {
          this.resolveMade();
        }
        this.settled_(key);
      },
      (error: unknown) => {
        this.failed_.add(key);
        this.settled_(key);
        // A task later: a loss seen with the failure, in either order,
        // has set `lost` by then.
        const timer = setTimeout(() => {
          this.reports.delete(timer);
          if (!this.lost) {
            const message = `${error instanceof Error ? error.message : String(error)} (${this.consequence(key)})`;
            report(message);
            // After the report, so an awaiter finds it in the errors.
            this.rejectMade(new Error(message, { cause: error }));
          }
        }, 0);
        this.reports.add(timer);
      },
    );
  }

  private settled_(key: K): void {
    const calls = this.waiting.get(key);
    this.waiting.delete(key);
    if (--this.left === 0) {
      this.settle();
    }
    for (const call of calls ?? []) {
      call();
    }
  }
}
