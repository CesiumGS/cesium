/**
 * How the suite times a frame on the GPU for both engines
 * (bench/suite/FRAME_TIMING.md): 1.x's GPU time per frame from WebGL 2's
 * timer query, and the GPU-paced wait, which both engines observe the
 * same way.
 */

/** What `WebGlFrameTimer` needs of a WebGL 2 context (a fake in tests). */
export interface TimerGl {
  getExtension(name: "EXT_disjoint_timer_query_webgl2"): {
    TIME_ELAPSED_EXT: number;
    GPU_DISJOINT_EXT: number;
  } | null;
  createQuery(): WebGLQuery | null;
  deleteQuery(query: WebGLQuery | null): void;
  beginQuery(target: number, query: WebGLQuery): void;
  endQuery(target: number): void;
  getQueryParameter(query: WebGLQuery, pname: number): unknown;
  getParameter(pname: number): unknown;
  readonly QUERY_RESULT: number;
  readonly QUERY_RESULT_AVAILABLE: number;
}

/**
 * 1.x's GPU time per frame: a TIME_ELAPSED query
 * (`EXT_disjoint_timer_query_webgl2`) around each frame's commands, read
 * a few frames late. It covers the frame's GL commands from the first to
 * the last, gaps between them included. Results from a disjoint period
 * (the GPU's clock was interrupted) are dropped. A no-op without the
 * extension.
 */
export class WebGlFrameTimer {
  /**
   * What `RunMetrics.gpuTimer` records for 1.x's GPU time (gpuTimer.mjs
   * `WEBGL_GPU_TIMER`): its own series, never compared with 2.0's.
   */
  static readonly version = 101;
  /** Queries waiting for a result; past this, frames go unmeasured. */
  private static readonly maxPending = 8;
  private readonly ext;
  private readonly free: WebGLQuery[] = [];
  private readonly pending: WebGLQuery[] = [];
  private active?: WebGLQuery;
  /** Measured frames so far; the latest one's GPU time, ms. */
  samples = 0;
  ms = Number.NaN;
  /** Smoothed GPU time per frame, ms (the explorer's and the charts'). */
  smoothedMs = Number.NaN;

  constructor(private readonly gl: TimerGl) {
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  }

  get supported(): boolean {
    return this.ext !== null;
  }

  /** Starts timing a frame; call `end` after its last command. */
  begin(): void {
    if (!this.ext || this.active) {
      return;
    }
    this.poll();
    if (this.pending.length >= WebGlFrameTimer.maxPending) {
      return;
    }
    const query = this.free.pop() ?? this.gl.createQuery();
    if (!query) {
      return;
    }
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
    this.active = query;
  }

  end(): void {
    if (!this.ext || !this.active) {
      return;
    }
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = undefined;
  }

  /**
   * Frames whose result was zero: the query timed no GPU work (nothing
   * reached the GPU between its begin and end). Not a sample: a frame
   * isn't free because its work went unrecorded, as 2.0's timer counts a
   * pass whose queries weren't written for nothing.
   */
  zeros = 0;
  /** Results dropped because the GPU's clock was disjoint while they ran. */
  disjoint = 0;

  /** Reads the results that have arrived, oldest first. */
  poll(): void {
    if (!this.ext) {
      return;
    }
    // As the extension's example: a result's availability first, then
    // the disjoint flag (reading it clears it). Once it's set, every
    // result pending then, finished or not, may be invalid: all go.
    while (this.pending.length) {
      const query = this.pending[0]!;
      if (!this.gl.getQueryParameter(query, this.gl.QUERY_RESULT_AVAILABLE)) {
        return;
      }
      if (this.gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
        this.disjoint += this.pending.length;
        this.free.push(...this.pending);
        this.pending.length = 0;
        return;
      }
      this.pending.shift();
      this.free.push(query);
      const ns = Number(this.gl.getQueryParameter(query, this.gl.QUERY_RESULT));
      if (!(ns > 0)) {
        this.zeros++;
        continue;
      }
      this.ms = ns / 1e6;
      this.samples++;
      this.smoothedMs = Number.isNaN(this.smoothedMs)
        ? this.ms
        : this.smoothedMs * 0.9 + this.ms * 0.1;
    }
  }

  destroy(): void {
    if (this.active && this.ext) {
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    }
    for (const query of [...this.free, ...this.pending]) {
      this.gl.deleteQuery(query);
    }
    if (this.active) {
      this.gl.deleteQuery(this.active);
    }
    this.free.length = 0;
    this.pending.length = 0;
    this.active = undefined;
  }
}

/** One task later: a message, so it isn't clamped as a nested timeout is. */
function nextTask(): Promise<void> {
  if (typeof MessageChannel === "undefined") {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(undefined);
  });
}

/**
 * Polls `done` once a task until it holds or `timeoutMs` passes. The
 * GPU-paced scenario waits for both engines' GPUs this way, so they're
 * observed with the same latency: a WebGL sync object's status changes
 * only between tasks, and WebGPU's `onSubmittedWorkDone` resolves in one.
 * Resolves true when done, false on the timeout.
 */
export async function pollUntil(
  done: () => boolean,
  timeoutMs: number,
  now: () => number = () => performance.now(),
): Promise<boolean> {
  const until = now() + timeoutMs;
  while (!done()) {
    if (now() >= until) {
      return false;
    }
    await nextTask();
  }
  return true;
}

/** What `fenceDone` needs of a WebGL 2 context. */
export interface FenceGl {
  fenceSync(condition: number, flags: number): WebGLSync | null;
  getSyncParameter(sync: WebGLSync, pname: number): unknown;
  deleteSync(sync: WebGLSync | null): void;
  flush(): void;
  readonly SYNC_GPU_COMMANDS_COMPLETE: number;
  readonly SYNC_STATUS: number;
  readonly SIGNALED: number;
}

/**
 * A check that holds once the GPU has finished every command issued so
 * far: a fence, flushed so the GPU sees it, and polled (no
 * `clientWaitSync`: WebGL caps its timeout at
 * `MAX_CLIENT_WAIT_TIMEOUT_WEBGL`, often 0, and it would block the page).
 * Deletes the fence once signaled.
 */
export function fenceDone(gl: FenceGl): () => boolean {
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  if (!sync) {
    return () => true;
  }
  let signaled = false;
  return () => {
    if (!signaled) {
      signaled = gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED;
      if (signaled) {
        gl.deleteSync(sync);
      }
    }
    return signaled;
  };
}

/** A check that holds once `work` (WebGPU's `onSubmittedWorkDone`) resolves or fails. */
export function promiseDone(work: Promise<unknown>): () => boolean {
  let settled = false;
  const settle = () => {
    settled = true;
  };
  work.then(settle, settle);
  return () => settled;
}

/**
 * The longest the suite waits for the GPU (before the motion, and each
 * tick of the GPU-paced scenario), ms: past it the run fails rather than
 * hangs.
 */
export const GPU_WAIT_LIMIT_MS = 60_000;

/**
 * The engine's GPU device was lost: the run fails with this reason, and
 * the runner stops that scene and scenario and closes the browser
 * (bench/suite/deviceLost.mjs).
 */
export class DeviceLostError extends Error {
  readonly reason = "device-lost";
  constructor(detail: string) {
    super(`the WebGPU device was lost (${detail})`);
  }
}

/** What the motion's GPU sampling needs of an engine adapter (suite.ts `Adapter`). */
export interface GpuSampled {
  /** A check that holds once the GPU has finished what was submitted. */
  gpuDone?(): () => boolean;
  /**
   * Results so far, the latest one's ms, and the engine tick it belongs
   * to where the engine counts ticks (2.0's loop does; a frame rendered
   * outside it, as the suite's are, keeps the tick it had).
   */
  gpuSample?(): { samples: number; ms: number; tick?: number };
  /** The engine's tick now, where it has one. */
  tick?(): number;
  /** Why the GPU device was lost, once it is. */
  lost?(): string | undefined;
}

/**
 * Waits until the GPU has finished what was submitted. `what` says what
 * a timeout means: before the motion, queued work that didn't drain; in a
 * GPU-paced tick, a frame that didn't finish. Throws `DeviceLostError` on
 * a lost device: a lost device's `onSubmittedWorkDone` resolves at once,
 * which would read as a GPU that takes no time.
 */
export async function waitForGpu(
  adapter: GpuSampled,
  what: "drain" | "frame",
  limitMs = GPU_WAIT_LIMIT_MS,
): Promise<void> {
  const check = adapter.gpuDone?.();
  if (check && !(await pollUntil(check, limitMs))) {
    throw new Error(
      what === "drain"
        ? `queued GPU work didn't drain in ${limitMs / 1000} s`
        : `the GPU didn't finish a frame in ${limitMs / 1000} s`,
    );
  }
  const lost = adapter.lost?.();
  if (lost !== undefined) {
    throw new DeviceLostError(lost);
  }
}

/**
 * GPU time per frame during the motion (FRAME_TIMING.md): `start` waits
 * for queued work to drain and counts only results after it; `afterFrame`
 * checks for a lost device, then takes the latest result if it's new,
 * finite and from a tick of the motion. When several results arrive
 * between two frames, only the latest is taken: subsampled, never
 * counted twice.
 */
export class MotionGpuSamples {
  readonly values: number[] = [];
  private seen = 0;
  private firstTick?: number;

  constructor(
    private readonly adapter: GpuSampled,
    private readonly limitMs = GPU_WAIT_LIMIT_MS,
  ) {}

  async start(): Promise<void> {
    if (this.adapter.gpuDone) {
      await waitForGpu(this.adapter, "drain", this.limitMs);
    }
    this.seen = this.adapter.gpuSample?.().samples ?? 0;
    this.firstTick = this.adapter.tick?.();
  }

  /** After each frame of the motion: the new result taken, ms, if any. */
  afterFrame(): number | undefined {
    const lost = this.adapter.lost?.();
    if (lost !== undefined) {
      throw new DeviceLostError(lost);
    }
    const sample = this.adapter.gpuSample?.();
    if (!sample || sample.samples === this.seen) {
      return undefined;
    }
    this.seen = sample.samples;
    if (
      sample.tick !== undefined &&
      this.firstTick !== undefined &&
      sample.tick < this.firstTick
    ) {
      return undefined;
    }
    if (!Number.isFinite(sample.ms)) {
      return undefined;
    }
    this.values.push(sample.ms);
    return sample.ms;
  }
}

/** A failed run's metrics: its message, and `reason` for a lost device. */
export function failure(error: unknown): {
  status: "error";
  message: string;
  reason?: "device-lost";
} {
  return {
    status: "error",
    message: error instanceof Error ? error.message : String(error),
    ...(error instanceof DeviceLostError ? { reason: error.reason } : {}),
  };
}
