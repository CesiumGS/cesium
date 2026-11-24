import { describe, expect, it } from "vitest";
import {
  fenceDone,
  pollUntil,
  promiseDone,
  WebGlFrameTimer,
  type FenceGl,
  type TimerGl,
} from "../bench/suite/frameTiming.ts";
import { WEBGL_GPU_TIMER } from "../bench/suite/gpuTimer.mjs";

/**
 * How the suite times frames for both engines (bench/suite/FRAME_TIMING.md):
 * 1.x's WebGL timer query, and the GPU-paced wait both engines share.
 */

const TIME_ELAPSED = 0x88bf;
const GPU_DISJOINT = 0x8fbb;

/** A fake WebGL 2 context with timer queries the test resolves by hand. */
function timerGl({ extension = true } = {}) {
  let next = 1;
  const results = new Map<number, number | undefined>();
  const log: string[] = [];
  let open: number | undefined;
  const state = { disjoint: false };
  const gl: TimerGl = {
    QUERY_RESULT: 1,
    QUERY_RESULT_AVAILABLE: 2,
    getExtension: () =>
      extension
        ? { TIME_ELAPSED_EXT: TIME_ELAPSED, GPU_DISJOINT_EXT: GPU_DISJOINT }
        : null,
    createQuery: () => {
      const q = next++;
      results.set(q, undefined);
      return q as unknown as WebGLQuery;
    },
    deleteQuery: (q) => {
      log.push(`delete ${q as unknown as number}`);
    },
    beginQuery: (target, q) => {
      expect(target).toBe(TIME_ELAPSED);
      expect(open).toBeUndefined();
      open = q as unknown as number;
      results.set(open, undefined);
      log.push(`begin ${open}`);
    },
    endQuery: (target) => {
      expect(target).toBe(TIME_ELAPSED);
      log.push(`end ${open}`);
      open = undefined;
    },
    getQueryParameter: (q, pname) => {
      const r = results.get(q as unknown as number);
      return pname === 2 ? r !== undefined : r;
    },
    getParameter: (pname) => {
      expect(pname).toBe(GPU_DISJOINT);
      const d = state.disjoint;
      state.disjoint = false;
      return d;
    },
  };
  return {
    gl,
    log,
    state,
    resolve: (q: number, ns: number) => results.set(q, ns),
  };
}

describe("1.x's GPU time per frame (WebGL 2's TIME_ELAPSED query)", () => {
  it("is its own timer version, current beside 2.0's", () => {
    expect(WebGlFrameTimer.version).toBe(WEBGL_GPU_TIMER);
  });

  it("times each frame and counts each result once, oldest first", () => {
    const { gl, resolve } = timerGl();
    const timer = new WebGlFrameTimer(gl);
    expect(timer.supported).toBe(true);
    timer.begin();
    timer.end();
    timer.begin();
    timer.end();
    timer.poll();
    expect(timer.samples).toBe(0);
    // The second frame's result can't be read before the first's.
    resolve(2, 3e6);
    timer.poll();
    expect(timer.samples).toBe(0);
    resolve(1, 5e6);
    timer.poll();
    expect(timer.samples).toBe(2);
    expect(timer.ms).toBe(3);
    timer.poll();
    expect(timer.samples).toBe(2);
  });

  it("drops results from a disjoint period", () => {
    const { gl, state, resolve } = timerGl();
    const timer = new WebGlFrameTimer(gl);
    timer.begin();
    timer.end();
    resolve(1, 4e6);
    state.disjoint = true;
    timer.poll();
    expect(timer.samples).toBe(0);
    expect(timer.ms).toBeNaN();
  });

  it("reuses queries, and leaves frames unmeasured while too many wait", () => {
    const { gl, log, resolve } = timerGl();
    const timer = new WebGlFrameTimer(gl);
    for (let i = 0; i < 10; i++) {
      timer.begin();
      timer.end();
    }
    expect(log.filter((l) => l.startsWith("begin"))).toHaveLength(8);
    resolve(1, 1e6);
    timer.begin();
    timer.end();
    // The freed query is used again.
    expect(log.at(-2)).toBe("begin 1");
    timer.destroy();
    expect(log.filter((l) => l.startsWith("delete"))).toHaveLength(8);
  });

  it("does nothing without the extension", () => {
    const { gl, log } = timerGl({ extension: false });
    const timer = new WebGlFrameTimer(gl);
    expect(timer.supported).toBe(false);
    timer.begin();
    timer.end();
    timer.poll();
    timer.destroy();
    expect(log).toEqual([]);
    expect(timer.samples).toBe(0);
  });
});

describe("the GPU-paced wait, the same for both engines", () => {
  it("polls once a task until the check holds", async () => {
    let calls = 0;
    const done = await pollUntil(() => ++calls >= 3, 1000);
    expect(done).toBe(true);
    expect(calls).toBe(3);
  });

  it("gives up after its limit", async () => {
    let t = 0;
    const done = await pollUntil(
      () => false,
      10,
      () => (t += 4),
    );
    expect(done).toBe(false);
  });

  it("1.x: a flushed fence, deleted once signaled", () => {
    const calls: string[] = [];
    let status = 0;
    const gl: FenceGl = {
      SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
      SYNC_STATUS: 0x9114,
      SIGNALED: 0x9119,
      fenceSync: (condition, flags) => {
        calls.push(`fence ${condition} ${flags}`);
        return {} as WebGLSync;
      },
      flush: () => calls.push("flush"),
      getSyncParameter: () => status,
      deleteSync: () => calls.push("delete"),
    };
    const check = fenceDone(gl);
    expect(calls).toEqual([`fence ${0x9117} 0`, "flush"]);
    expect(check()).toBe(false);
    status = 0x9119;
    expect(check()).toBe(true);
    expect(check()).toBe(true);
    expect(calls.filter((c) => c === "delete")).toHaveLength(1);
  });

  it("2.0: onSubmittedWorkDone, resolved or failed", async () => {
    const ok = promiseDone(Promise.resolve());
    const lost = promiseDone(Promise.reject(new Error("device lost")));
    expect(ok()).toBe(false);
    expect(await pollUntil(ok, 1000)).toBe(true);
    expect(await pollUntil(lost, 1000)).toBe(true);
  });
});
