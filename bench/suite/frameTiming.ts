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

  /** Reads the results that have arrived, oldest first. */
  poll(): void {
    if (!this.ext || !this.pending.length) {
      return;
    }
    // A disjoint event invalidates every result pending when it's read.
    const disjoint = Boolean(this.gl.getParameter(this.ext.GPU_DISJOINT_EXT));
    while (this.pending.length) {
      const query = this.pending[0]!;
      if (
        !disjoint &&
        !this.gl.getQueryParameter(query, this.gl.QUERY_RESULT_AVAILABLE)
      ) {
        break;
      }
      this.pending.shift();
      this.free.push(query);
      if (disjoint) {
        continue;
      }
      const ns = Number(this.gl.getQueryParameter(query, this.gl.QUERY_RESULT));
      if (ns > 0) {
        this.ms = ns / 1e6;
        this.samples++;
        this.smoothedMs = Number.isNaN(this.smoothedMs)
          ? this.ms
          : this.smoothedMs * 0.9 + this.ms * 0.1;
      }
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
