// The content workers' watchdog (CS-969, packages/core/src/io/workerWatchdog.ts):
// a worker that stops answering is ended, its jobs fail by name, and its
// slot takes a fresh worker; one that answers is left alone, however long
// its job runs.
import { Worker as NodeWorker } from "node:worker_threads";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Jobs, type JobMessage } from "../packages/core/src/io/Jobs.ts";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import {
  WATCHDOG_PING,
  WATCHDOG_PONG,
  WORKER_HANG_MS,
  WorkerHangError,
  WorkerWatchdog,
  answerWatchdog,
} from "../packages/core/src/io/workerWatchdog.ts";

const THREAD = new URL("./fixtures/sources/decoderThread.mjs", import.meta.url);
const SPIN = new URL("./fixtures/sources/spinDecoder.ts", import.meta.url);
const SUM = new URL("./fixtures/sources/sumDecoder.ts", import.meta.url);

/** A clock and a timer the test moves by hand. */
function manualTime() {
  let now = 0;
  let tick: (() => void) | undefined;
  return {
    now: () => now,
    every: (_ms: number, run: () => void) => {
      tick = run;
      return () => (tick = undefined);
    },
    /** Moves the clock and runs the timer once, if it runs. */
    advance(ms: number) {
      now += ms;
      tick?.();
    },
    /** Runs the timer every `step` ms for `ms` ms, as a real interval does. */
    run(ms: number, step: number) {
      for (let t = 0; t < ms; t += step) {
        now += step;
        tick?.();
      }
    },
    get running() {
      return tick !== undefined;
    },
  };
}

const settled = (promise: Promise<unknown>) =>
  promise.then(
    (value) => ({ value }),
    (error: Error) => ({ error: error.message }),
  );

describe("WorkerWatchdog", () => {
  function setup(busy: boolean[]) {
    const time = manualTime();
    const pings: Array<{ index: number; seq: number }> = [];
    const hung: number[] = [];
    const dog = new WorkerWatchdog({
      size: busy.length,
      busy: (i) => busy[i]!,
      ping: (index, message) => pings.push({ index, seq: message.seq }),
      hung: (i) => {
        hung.push(i);
        busy[i] = false;
      },
      hangMs: 1000,
      pingMs: 100,
      now: time.now,
      every: time.every,
    });
    return { dog, time, pings, hung };
  }

  it("ends a busy worker that gives no answer for hangMs, once", () => {
    const busy = [true, true];
    const { dog, time, pings, hung } = setup(busy);
    dog.arm();
    time.advance(100); // both pinged
    expect(pings.map((p) => p.index)).toEqual([0, 1]);
    dog.answered(1, pings[1]!.seq);
    time.run(900, 100); // 900 ms since the ping at 100
    expect(hung).toEqual([]);
    time.advance(100);
    expect(hung).toEqual([0]); // 1000 ms without an answer
    busy[1] = false; // worker 1 answered its job
    time.run(5000, 100);
    expect(hung).toEqual([0]); // once: its slot is idle now
  });

  it("leaves a worker that answers alone, however long it stays busy", () => {
    const { dog, time, pings, hung } = setup([true]);
    dog.arm();
    for (let t = 0; t < 600; t++) {
      time.advance(100);
      const last = pings.at(-1);
      if (last) {
        dog.answered(0, last.seq);
      }
    }
    expect(hung).toEqual([]);
    expect(pings.length).toBeGreaterThan(100);
  });

  it("ignores an answer to an older ping, and stops its timer when nothing is busy", () => {
    const busy = [true];
    const { dog, time, pings, hung } = setup(busy);
    dog.arm();
    time.advance(100);
    dog.answered(0, pings[0]!.seq + 7); // not the ping it was sent
    time.run(1000, 100);
    expect(hung).toEqual([0]);
    busy[0] = false;
    time.advance(100);
    expect(time.running).toBe(false);
  });

  it("restarts its clocks when the page itself stalled, rather than ending workers that answered meanwhile", () => {
    const { dog, time, pings, hung } = setup([true]);
    dog.arm();
    time.advance(100); // pinged
    // The page froze for 5 s: the answer waits behind this tick.
    time.advance(5000);
    expect(hung).toEqual([]);
    dog.answered(0, pings[0]!.seq);
    time.run(900, 100); // its next ping, at 5200, is not yet late
    expect(hung).toEqual([]);
  });

  it("answers a ping in the worker, with its sequence number", () => {
    const posted: unknown[] = [];
    expect(
      answerWatchdog({ type: WATCHDOG_PING, seq: 9 }, (p) => posted.push(p)),
    ).toBe(true);
    expect(answerWatchdog({ id: 1, type: "gltf" }, () => {})).toBe(false);
    expect(posted).toEqual([{ type: WATCHDOG_PONG, seq: 9 }]);
  });

  it("states its limit, and names itself in its message", () => {
    expect(WORKER_HANG_MS).toBe(30_000);
    expect(new WorkerHangError().message).toMatch(
      /^WorkerHangError: .*30000 ms \(WORKER_HANG_MS\)/,
    );
  });
});

describe("Jobs.workerLost", () => {
  function setup(size = 2) {
    const posted: Array<{ worker: number; message: JobMessage }> = [];
    const jobs = new Jobs(
      { size, post: (worker, message) => posted.push({ worker, message }) },
      1,
    );
    return { jobs, posted };
  }

  it("fails the lost worker's jobs and their dependents, frees its slot, and leaves the others", async () => {
    const { jobs, posted } = setup();
    const a = jobs.submit({ type: "t", payload: { name: "a" } }); // worker 0
    const b = jobs.submit({ type: "t", payload: { name: "b" } }); // worker 1
    const after = jobs.submit({ type: "t", after: [a] });
    const next = jobs.submit({ type: "t", payload: { name: "next" } }); // waits
    expect(posted.map((p) => [p.worker, p.message.name])).toEqual([
      [0, "a"],
      [1, "b"],
    ]);
    const error = new WorkerHangError();
    jobs.workerLost(0, error);
    expect(await settled(a.promise)).toEqual({ error: error.message });
    expect((await settled(after.promise)) as { error: string }).toEqual({
      error: `a job it runs after failed: ${error.message}`,
    });
    expect(b.state).toBe("running");
    // The freed slot takes the next job at once; nothing was posted again.
    expect(posted.map((p) => [p.worker, p.message.name])).toEqual([
      [0, "a"],
      [1, "b"],
      [0, "next"],
    ]);
    expect(next.state).toBe("running");
    expect(jobs.busy(0)).toBe(true);
    expect(jobs.busy(1)).toBe(true);
  });

  it("frees a canceled job's slot that waited for its worker's answer", () => {
    const { jobs } = setup(1);
    const a = jobs.submit({ type: "t" });
    a.promise.catch(() => {});
    a.cancel(); // its worker still holds it until it answers
    expect(jobs.busy(0)).toBe(true);
    jobs.workerLost(0, new WorkerHangError());
    expect(jobs.busy(0)).toBe(false);
    expect(jobs.stats.running).toBe(0);
  });
});

/** A fake worker: records what it is sent, and answers pings only when told to. */
function fakeWorkers(answers: (index: number) => boolean) {
  const started: number[] = [];
  const terminated: number[] = [];
  const sent: Array<{ index: number; type: unknown }> = [];
  const start = (index: number) => {
    started.push(index);
    const fake = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      postMessage: (message: { type?: unknown; seq?: number }) => {
        sent.push({ index, type: message.type });
        if (message.type === WATCHDOG_PING && answers(index)) {
          fake.onmessage?.({
            data: { type: WATCHDOG_PONG, seq: message.seq },
          });
        }
      },
      terminate: () => terminated.push(index),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    return fake as unknown as Worker;
  };
  return { start, started, terminated, sent };
}

describe("WorkerPool's watchdog", () => {
  let pool: WorkerPool | undefined;
  afterEach(() => pool?.destroy());

  it("terminates a worker that stops answering, fails its job by name, and starts a fresh one for the next", async () => {
    const time = manualTime();
    const workers = fakeWorkers(() => false);
    pool = new WorkerPool(1, workers.start, {
      hangMs: 5000,
      pingMs: 1000,
      now: time.now,
      every: time.every,
    });
    pool.loadDecoder("test:sum", "https://example.test/sum.js");
    const stuck = settled(pool.submit({ type: "x", payload: {} }).promise);
    expect(workers.started).toEqual([0]);
    time.advance(1000); // pinged
    time.run(4000, 1000);
    expect(workers.terminated).toEqual([]);
    time.advance(1000);
    expect(workers.terminated).toEqual([0]);
    expect(await stuck).toEqual({ error: new WorkerHangError(5000).message });
    // The next job starts a fresh worker in the slot, its decoder first.
    const next = pool.submit({ type: "y", payload: {} });
    next.promise.catch(() => {});
    expect(workers.started).toEqual([0, 0]);
    expect(workers.sent.slice(-2)).toEqual([
      { index: 0, type: "decoder:load" },
      { index: 0, type: "y" },
    ]);
  });

  it("watches a job that carries a data provider, as it watches every post (CS-808)", async () => {
    const time = manualTime();
    const workers = fakeWorkers(() => false);
    pool = new WorkerPool(1, workers.start, {
      hangMs: 5000,
      pingMs: 1000,
      now: time.now,
      every: time.every,
    });
    const stuck = settled(
      pool.submit({
        type: "skyPackFetch",
        payload: { manifest: "manifest.json", dataProvider: { read: vi.fn() } },
      }).promise,
    );
    // Posted without its provider (it stays on the page), and watched.
    expect(workers.sent.map((m) => m.type)).toEqual(["skyPackFetch"]);
    expect(time.running).toBe(true);
    time.advance(1000);
    time.run(4000, 1000);
    time.advance(1000);
    expect(workers.terminated).toEqual([0]);
    expect(await stuck).toEqual({ error: new WorkerHangError(5000).message });
  });

  it("doesn't start its timer again while the pool is destroyed", () => {
    const time = manualTime();
    const workers = fakeWorkers(() => false);
    pool = new WorkerPool(1, workers.start, {
      hangMs: 5000,
      pingMs: 1000,
      now: time.now,
      every: time.every,
    });
    pool.submit({ type: "x", payload: {} }).promise.catch(() => {});
    expect(time.running).toBe(true);
    pool.destroy(); // cancels the job: a message to its worker
    expect(time.running).toBe(false);
    pool = undefined;
  });

  it("leaves a worker that answers its pings running", () => {
    const time = manualTime();
    const workers = fakeWorkers(() => true);
    pool = new WorkerPool(1, workers.start, {
      hangMs: 5000,
      pingMs: 1000,
      now: time.now,
      every: time.every,
    });
    pool.submit({ type: "x", payload: {} }).promise.catch(() => {});
    for (let t = 0; t < 120; t++) {
      time.advance(1000);
    }
    expect(workers.terminated).toEqual([]);
    expect(
      workers.sent.filter((s) => s.type === WATCHDOG_PING).length,
    ).toBeGreaterThan(100);
  });

  it("ends a real thread stuck in a decoder, and the slot's next thread runs the next job", async () => {
    // Real threads, on a clock the test moves (CS-1478): the watchdog runs
    // only when the test ticks it, so a slow thread start on a loaded
    // machine is never taken for a hang, and the stuck job is ended at the
    // tick that passes hangMs, however slowly the machine runs.
    const time = manualTime();
    const threads: NodeWorker[] = [];
    pool = new WorkerPool(
      1,
      () => {
        const thread = new NodeWorker(THREAD);
        threads.push(thread);
        const adapter = {
          onmessage: null as ((event: { data: unknown }) => void) | null,
          postMessage: (message: unknown, transfer?: Transferable[]) =>
            thread.postMessage(message, transfer as never),
          terminate: () => void thread.terminate(),
          addEventListener: () => {},
          removeEventListener: () => {},
        };
        thread.on("message", (data) => adapter.onmessage?.({ data }));
        return adapter as unknown as Worker;
      },
      { hangMs: 400, pingMs: 50, now: time.now, every: time.every },
    );
    pool.loadDecoder("test:spin", SPIN.href);
    pool.loadDecoder("test:sum", SUM.href);
    // A short spin answers once it ends: the thread runs a decoder's job.
    const short = await pool.submit<{ spins: number }>({
      type: "test:spin",
      payload: { ms: 10 },
    }).promise;
    expect(short.spins).toBeGreaterThan(0);
    // A long one holds the thread. The thread takes its messages in order,
    // so the pings posted after the job wait behind the spin: no answer can
    // come before the clock passes hangMs, which ends the thread.
    const exited = new Promise<number>((resolve) =>
      threads[0]!.once("exit", resolve),
    );
    const long = settled(
      pool.submit({ type: "test:spin", payload: { ms: 20_000 } }).promise,
    );
    time.run(350, 50);
    expect(threads).toHaveLength(1);
    time.run(100, 50);
    expect(await long).toEqual({ error: new WorkerHangError(400).message });
    await exited;
    // The slot's next thread runs the next job; the clock doesn't move.
    const sum = await pool.submit<{ sum: number }>({
      type: "test:sum",
      payload: { values: Float64Array.of(1, 2, 3) },
    }).promise;
    expect(sum.sum).toBe(6);
    expect(threads).toHaveLength(2);
  }, 15_000);
});
