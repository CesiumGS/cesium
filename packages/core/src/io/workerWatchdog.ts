// The content workers' watchdog (CS-969). The limits in `contentLimits.ts`
// bound what a file states, but a decoder can still loop where no limit
// looks (in a WebAssembly module, or a case the limits miss). A worker
// stuck in one never answers again, and without this it would hold its
// pool slot until the page reloads: four such tiles stop all content,
// terrain and imagery loading.
//
// So while a worker has jobs, the page pings it. A worker runs one task at
// a time, so a ping waits behind whatever it is running: a worker that
// gives no answer for WORKER_HANG_MS is stuck in one task that long. The
// pool then terminates it, fails every job it held with
// `WorkerHangError`, and starts a fresh worker for the next job. Nothing is
// retried: a job that hangs a worker would hang the next one too.
//
// The ping measures a worker's thread, not a job's wall time: a job that
// waits on the network (fetches have their own deadline) or on an
// `await` keeps its worker answering, and isn't ended here.

/**
 * How long a worker may run one task without answering: 30 s. The longest
 * honest decode measured is a few seconds (a large Draco glTF on a slow
 * device; the star map's extraction, about one second).
 */
export const WORKER_HANG_MS = 30_000;

/** How often a busy worker is pinged. */
export const WATCHDOG_PING_MS = 1_000;

/** The page's ping, and the worker's answer (`answerWatchdog`). */
export const WATCHDOG_PING = "watchdog:ping";
export const WATCHDOG_PONG = "watchdog:pong";

export interface WatchdogPing {
  type: typeof WATCHDOG_PING;
  seq: number;
}

export interface WatchdogPong {
  type: typeof WATCHDOG_PONG;
  seq: number;
}

/** What a hung worker's jobs fail with. */
export class WorkerHangError extends Error {
  override readonly name = "WorkerHangError";
  constructor(hangMs = WORKER_HANG_MS, what = "a content worker") {
    // The name goes in the message: it crosses to the content as its message.
    super(
      `WorkerHangError: ${what} gave no answer for ${hangMs} ms (WORKER_HANG_MS) and was ended; its jobs failed`,
    );
  }
}

/** In a worker: answers a ping at once, and says whether `data` was one. */
export function answerWatchdog(
  data: unknown,
  post: (pong: WatchdogPong) => void,
): boolean {
  if (
    typeof data === "object" &&
    data !== null &&
    (data as { type?: unknown }).type === WATCHDOG_PING
  ) {
    post({ type: WATCHDOG_PONG, seq: (data as WatchdogPing).seq });
    return true;
  }
  return false;
}

/** On the page: whether a worker's message is a ping's answer. */
export function isWatchdogPong(data: unknown): data is WatchdogPong {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { type?: unknown }).type === WATCHDOG_PONG
  );
}

export interface WatchdogOptions {
  /** Most workers. */
  size: number;
  /** Whether worker `index` holds a job now. */
  busy: (index: number) => boolean;
  /** Sends worker `index` a ping. */
  ping: (index: number, message: WatchdogPing) => void;
  /** Worker `index` didn't answer in time: end it. */
  hung: (index: number) => void;
  hangMs?: number;
  pingMs?: number;
  now?: () => number;
  /** A repeating timer (default `setInterval`); returns its stop. */
  every?: (ms: number, tick: () => void) => () => void;
}

/**
 * Pings busy workers and reports one that stops answering. `arm` after
 * posting a job starts its timer; it stops by itself once no worker is busy.
 */
export class WorkerWatchdog {
  readonly hangMs: number;
  readonly pingMs: number;
  /** Per worker: the ping it hasn't answered, and when it was sent. */
  private readonly waiting: Array<{ seq: number; sentAt: number } | undefined> =
    [];
  private nextSeq = 1;
  private stop: (() => void) | undefined;
  private lastTick: number | undefined;
  private disposed = false;
  private readonly now: () => number;
  private readonly every: (ms: number, tick: () => void) => () => void;
  private readonly options: WatchdogOptions;

  constructor(options: WatchdogOptions) {
    // Erasable TypeScript only (no parameter properties): test threads
    // import this module with Node's type stripping.
    this.options = options;
    this.hangMs = options.hangMs ?? WORKER_HANG_MS;
    this.pingMs = options.pingMs ?? WATCHDOG_PING_MS;
    this.now = options.now ?? (() => performance.now());
    this.every = options.every ?? defaultEvery;
  }

  /** Starts the timer if it isn't running (a job was just posted). */
  arm(): void {
    if (!this.disposed) {
      this.stop ??= this.every(this.pingMs, () => this.tick());
    }
  }

  /** A worker answered ping `seq`. */
  answered(index: number, seq: number): void {
    if (this.waiting[index]?.seq === seq) {
      this.waiting[index] = undefined;
    }
  }

  /** Worker `index` was ended or replaced: its ping is moot. */
  forget(index: number): void {
    this.waiting[index] = undefined;
  }

  /**
   * One check: a busy worker with no ping out gets one; one whose ping is
   * older than `hangMs` is reported hung. An idle worker's ping is
   * forgotten (it answered its jobs, so it is running). Stops the timer
   * once no worker is busy.
   */
  tick(): void {
    const now = this.now();
    // The page itself stalled (frozen, suspended, or a timer throttled in a
    // hidden tab): answers may wait behind this tick, so outstanding pings
    // start their clocks again rather than being judged.
    const stalled =
      this.lastTick !== undefined && now - this.lastTick > this.hangMs / 2;
    this.lastTick = now;
    if (stalled) {
      for (const out of this.waiting) {
        if (out) {
          out.sentAt = now;
        }
      }
    }
    let anyBusy = false;
    for (let index = 0; index < this.options.size; index++) {
      if (!this.options.busy(index)) {
        this.waiting[index] = undefined;
        continue;
      }
      const out = this.waiting[index];
      if (out === undefined) {
        const seq = this.nextSeq++;
        this.waiting[index] = { seq, sentAt: now };
        this.options.ping(index, { type: WATCHDOG_PING, seq });
        anyBusy = true;
      } else if (now - out.sentAt >= this.hangMs) {
        this.waiting[index] = undefined;
        this.options.hung(index);
        anyBusy ||= this.options.busy(index);
      } else {
        anyBusy = true;
      }
    }
    if (!anyBusy) {
      this.pause();
    }
  }

  /** Stops the timer for good (the pool is destroyed). */
  dispose(): void {
    this.disposed = true;
    this.pause();
  }

  /** Stops the timer until the next `arm` (nothing is busy). */
  private pause(): void {
    this.stop?.();
    this.stop = undefined;
    this.lastTick = undefined;
  }
}

function defaultEvery(ms: number, tick: () => void): () => void {
  const timer = setInterval(tick, ms);
  // In Node (tests, tools), an idle pool mustn't keep the process alive.
  (timer as { unref?: () => void }).unref?.();
  return () => clearInterval(timer);
}
