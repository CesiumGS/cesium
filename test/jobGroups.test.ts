// Worker groups of the job system (CS-89): scheduling and cancellation in a
// group of its own, the app group, and the four dedicated workers (the Moon
// map, Slang, the b-rep kernels and sections) as groups.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  APP_GROUP,
  CONTENT_GROUP,
  Jobs,
  type JobMessage,
  type JobPort,
  type JobSink,
} from "../packages/core/src/io/Jobs.ts";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import { WorkerGroupPort } from "../packages/core/src/io/workerGroupPort.ts";
import { composeInWorker } from "../packages/core/src/io/moonMapLoad.ts";
import { compileSlang } from "../packages/core/src/scene/slang.ts";
import {
  KernelCanceled,
  KernelClient,
  type KernelWorkerLike,
} from "../packages/core/src/brep/kernelClient.ts";
import {
  SectionClient,
  type SectionWorkerLike,
} from "../packages/core/src/brep/sectionClient.ts";
import { boxBrep } from "./brepFixtures.ts";
import { CustomShader } from "../packages/core/src/scene/CustomShader.ts";

/** A port that records its posts, and what ended it. */
class FakePort implements JobPort {
  posted: JobMessage[] = [];
  destroyed = false;
  sink: JobSink | undefined;
  constructor(readonly size = 1) {}
  attach(sink: JobSink): void {
    this.sink = sink;
  }
  post(_worker: number, message: JobMessage): void {
    this.posted.push(message);
  }
  destroy(): void {
    this.destroyed = true;
  }
  names(): string[] {
    return this.posted
      .filter((m) => m.type !== "cancel")
      .map((m) => m.name as string);
  }
  idOf(name: string): number {
    return this.posted.find((m) => m.name === name)!.id;
  }
}

/** `jobs` whose canceled or failed jobs the test needn't each catch. */
function quiet<T extends Jobs>(jobs: T): T {
  const submit = jobs.submit.bind(jobs);
  jobs.submit = ((spec: never) => {
    const job = submit(spec);
    job.promise.catch(() => {});
    return job;
  }) as typeof jobs.submit;
  return jobs;
}

function setup(groupSize = 1) {
  const content = new FakePort(1);
  const jobs = quiet(new Jobs(content, 1));
  const group = new FakePort(groupSize);
  const name = jobs.addGroup("dedicated", group, { cpuPerWorker: 1 });
  return { jobs, content, group, name };
}

const settle = (promise: Promise<unknown>) =>
  promise.then(
    (value) => ({ value }),
    (error: Error) => ({
      error: error.name === "AbortError" ? "abort" : error.message,
    }),
  );

describe("Jobs: a worker group", () => {
  it("posts a job to its own group's workers, never the content workers", () => {
    const { jobs, content, group, name } = setup();
    jobs.submit({ type: "t", payload: { name: "mine" }, group: name });
    jobs.submit({ type: "t", payload: { name: "content" } });
    expect(group.names()).toEqual(["mine"]);
    expect(content.names()).toEqual(["content"]);
  });

  it("holds a full group's jobs back without holding back another group's", () => {
    const { jobs, content, group, name } = setup();
    jobs.submit({ type: "t", payload: { name: "g1" }, group: name });
    jobs.submit({ type: "t", payload: { name: "g2" }, group: name });
    // Equal priority, submitted after the group's full: still posts.
    jobs.submit({ type: "t", payload: { name: "c1" } });
    expect(group.names()).toEqual(["g1"]);
    expect(content.names()).toEqual(["c1"]);
    jobs.reply({ id: group.idOf("g1"), ok: true });
    expect(group.names()).toEqual(["g1", "g2"]);
  });

  it("orders a group's queue by priority, as the content queue", () => {
    const { jobs, group, name } = setup();
    jobs.submit({ type: "t", payload: { name: "busy" }, group: name });
    jobs.submit({
      type: "t",
      payload: { name: "low" },
      group: name,
      priority: 5,
    });
    jobs.submit({
      type: "t",
      payload: { name: "high" },
      group: name,
      priority: 1,
    });
    jobs.reply({ id: group.idOf("busy"), ok: true });
    expect(group.names()).toEqual(["busy", "high"]);
  });

  it("never posts a queued job that is canceled", async () => {
    const { jobs, group, name } = setup();
    jobs.submit({ type: "t", payload: { name: "running" }, group: name });
    const queued = jobs.submit({
      type: "t",
      payload: { name: "queued" },
      group: name,
    });
    queued.cancel();
    jobs.reply({ id: group.idOf("running"), ok: true });
    expect(group.names()).toEqual(["running"]);
    expect(await settle(queued.promise)).toEqual({ error: "abort" });
  });

  it("tells the group's own workers to stop a running job it cancels, and keeps the worker busy until it replies", () => {
    const { jobs, content, group, name } = setup();
    const running = jobs.submit({
      type: "t",
      payload: { name: "a" },
      group: name,
    });
    jobs.submit({ type: "t", payload: { name: "b" }, group: name });
    running.cancel();
    expect(group.posted.at(-1)).toEqual({ id: running.id, type: "cancel" });
    expect(content.posted).toEqual([]);
    // The worker hasn't stopped: the next job waits for it.
    expect(group.names()).toEqual(["a"]);
    jobs.reply({ id: running.id, ok: false, error: "canceled" });
    expect(group.names()).toEqual(["a", "b"]);
  });

  it("cancels what runs after a canceled job in its group", async () => {
    const { jobs, name } = setup();
    const first = jobs.submit({
      type: "t",
      payload: { name: "first" },
      group: name,
    });
    const second = jobs.submit({
      type: "t",
      payload: { name: "second" },
      group: name,
      after: [first],
    });
    first.cancel();
    expect(await settle(second.promise)).toEqual({ error: "abort" });
  });

  it("fails the group's jobs when its worker fails, and no others", async () => {
    const { jobs, content, group, name } = setup();
    const running = jobs.submit({
      type: "t",
      payload: { name: "run" },
      group: name,
    });
    const queued = jobs.submit({
      type: "t",
      payload: { name: "wait" },
      group: name,
    });
    const other = jobs.submit({ type: "t", payload: { name: "content" } });
    group.sink!.fail(new Error("the worker failed"));
    expect(await settle(running.promise)).toEqual({
      error: "the worker failed",
    });
    expect(await settle(queued.promise)).toEqual({
      error: "the worker failed",
    });
    expect(other.state).toBe("running");
    // The group takes jobs again (a new worker).
    jobs.submit({ type: "t", payload: { name: "again" }, group: name });
    expect(group.names()).toEqual(["run", "again"]);
    expect(content.names()).toEqual(["content"]);
  });

  it("ends a removed group: its jobs cancel, its workers end, the others stay", async () => {
    const { jobs, content, group, name } = setup();
    const mine = jobs.submit({
      type: "t",
      payload: { name: "mine" },
      group: name,
    });
    const other = jobs.submit({ type: "t", payload: { name: "content" } });
    jobs.removeGroup(name);
    expect(group.destroyed).toBe(true);
    expect(await settle(mine.promise)).toEqual({ error: "abort" });
    expect(other.state).toBe("running");
    expect(content.destroyed).toBe(false);
    expect(jobs.hasGroup(name)).toBe(false);
    expect(() => jobs.submit({ type: "t", group: name })).toThrow(
      /no worker group/,
    );
  });

  it("ends every group's workers with the engine's Jobs", () => {
    const { jobs, content, group } = setup();
    jobs.destroy();
    expect(group.destroyed).toBe(true);
    expect(content.destroyed).toBe(true);
  });

  it("names a second group of one kind apart, and counts each", () => {
    const { jobs, group, name } = setup(2);
    const second = jobs.addGroup("dedicated", new FakePort());
    expect(second).not.toBe(name);
    jobs.submit({ type: "t", payload: { name: "a" }, group: name });
    jobs.submit({ type: "t", payload: { name: "b" }, group: name });
    jobs.submit({ type: "t", payload: { name: "c" }, group: name });
    const { groups } = jobs.stats;
    expect(Object.keys(groups)).toEqual([CONTENT_GROUP, name, second]);
    expect(groups[name]).toMatchObject({
      kind: "dedicated",
      workers: 2,
      running: 2,
      queued: 1,
    });
    expect(groups[second]).toMatchObject({ running: 0, queued: 0 });
    expect(group.names()).toEqual(["a", "b"]);
  });
});

/** Fake Web Workers that record their messages and can be made to reply or fail. */
class FakeWorker {
  static all: FakeWorker[] = [];
  messages: unknown[] = [];
  terminated = false;
  private readonly listeners = new Map<string, Array<(e: never) => void>>();
  constructor() {
    FakeWorker.all.push(this);
  }
  /** Answers the watchdog's pings, as the content worker's script does. */
  autoPong = false;
  postMessage(message: unknown): void {
    this.messages.push(message);
    const ping = message as { type?: string; seq?: number };
    if (this.autoPong && ping.type === "watchdog:ping") {
      this.reply({ type: "watchdog:pong", seq: ping.seq });
    }
  }
  terminate(): void {
    this.terminated = true;
  }
  addEventListener(type: string, listener: (e: never) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  removeEventListener(): void {}
  emit(type: string, event: object): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event as never);
    }
  }
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror:
    ((event: { message: string; preventDefault(): void }) => void) | null =
    null;
  onmessageerror: (() => void) | null = null;
  reply(data: unknown): void {
    this.onmessage?.({ data });
    this.emit("message", { data });
  }
}

beforeEach(() => {
  FakeWorker.all = [];
});

describe("the app worker group", () => {
  it("runs app jobs on workers of their own, and a failing one never fails content", async () => {
    FakeWorker.all = [];
    const pool = new WorkerPool(1, () => new FakeWorker() as unknown as Worker);
    quiet(pool.jobs);
    expect(pool.jobs.hasGroup(APP_GROUP)).toBe(true);
    const content = pool.jobs.submit({ type: "t", payload: { n: "content" } });
    const app = pool.jobs.submit({
      type: "t",
      payload: { n: "app" },
      group: APP_GROUP,
      io: false,
    });
    // One worker per group, started by its own first job.
    expect(FakeWorker.all).toHaveLength(2);
    const [contentWorker, appWorker] = FakeWorker.all as [
      FakeWorker,
      FakeWorker,
    ];
    expect(contentWorker.messages).toMatchObject([{ n: "content" }]);
    expect(appWorker.messages).toMatchObject([{ n: "app" }]);
    appWorker.emit("error", { message: "boom" });
    expect(await settle(app.promise)).toEqual({
      error: "the app worker failed: boom",
    });
    expect(appWorker.terminated).toBe(true);
    expect(content.state).toBe("running");
    contentWorker.reply({ id: content.id, ok: true, result: 1 });
    expect(await content.promise).toBe(1);
    pool.destroy();
    expect(contentWorker.terminated).toBe(true);
  });

  it("holds an app job to its own workers: a busy content pool doesn't delay it", () => {
    FakeWorker.all = [];
    const pool = new WorkerPool(1, () => new FakeWorker() as unknown as Worker);
    quiet(pool.jobs);
    for (let i = 0; i < 4; i++) {
      pool.jobs.submit({ type: "t", payload: { n: i } });
    }
    pool.jobs.submit({
      type: "t",
      payload: { n: "app" },
      group: APP_GROUP,
    });
    const appWorker = FakeWorker.all[1]!;
    expect(appWorker.messages).toMatchObject([{ n: "app" }]);
    expect(pool.jobs.stats.groups[APP_GROUP]).toMatchObject({
      kind: "app",
      running: 1,
    });
    pool.destroy();
  });
});

describe("WorkerGroupPort", () => {
  it("ends a worker that failed, and starts a new one for the next message", () => {
    FakeWorker.all = [];
    const jobs = quiet(Jobs.withoutContent());
    const name = jobs.addGroup(
      "g",
      new WorkerGroupPort<FakeWorker>({
        size: 1,
        start: () => new FakeWorker(),
        reply: (data) => data as never,
      }),
    );
    jobs.submit({ type: "t", group: name });
    FakeWorker.all[0]!.emit("error", { message: "x" });
    expect(FakeWorker.all[0]!.terminated).toBe(true);
    jobs.submit({ type: "t", group: name });
    expect(FakeWorker.all).toHaveLength(2);
    jobs.destroy();
    expect(FakeWorker.all[1]!.terminated).toBe(true);
  });
});

describe("the Moon map's group", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    FakeWorker.all = [];
  });
  const request = { url: "https://moon.test/tileset.json", level: 2 };

  it("loads as a job in the engine's Jobs, a worker per load, ended on the reply", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const jobs = quiet(Jobs.withoutContent());
    const first = composeInWorker(request, { jobs });
    const second = composeInWorker(request, { jobs });
    expect(jobs.stats.groups["moon-map"]).toMatchObject({
      running: 1,
      queued: 1,
    });
    FakeWorker.all[0]!.reply({ ok: true, image: 1, warnings: [], mean: 0.1 });
    await expect(first).resolves.toMatchObject({ mean: 0.1 });
    expect(FakeWorker.all[0]!.terminated).toBe(true);
    // The queued load starts on a new worker.
    expect(FakeWorker.all).toHaveLength(2);
    FakeWorker.all[1]!.reply({ ok: true, image: 2, warnings: [], mean: 0.2 });
    await expect(second).resolves.toMatchObject({ mean: 0.2 });
    jobs.destroy();
  });

  it("stops the worker of an aborted load and lets the next one start", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const jobs = quiet(Jobs.withoutContent());
    const controller = new AbortController();
    const first = composeInWorker(request, {
      jobs,
      signal: controller.signal,
    });
    const second = composeInWorker(request, { jobs });
    const caught = settle(first);
    controller.abort();
    expect(await caught).toEqual({ error: "abort" });
    expect(FakeWorker.all[0]!.terminated).toBe(true);
    await Promise.resolve();
    expect(FakeWorker.all).toHaveLength(2);
    FakeWorker.all[1]!.reply({ ok: true, image: 2, warnings: [], mean: 0.3 });
    await expect(second).resolves.toMatchObject({ mean: 0.3 });
    jobs.destroy();
  });

  it("ends its worker with the engine's Jobs", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const jobs = quiet(Jobs.withoutContent());
    const done = settle(composeInWorker(request, { jobs }));
    jobs.destroy();
    expect(await done).toEqual({ error: "abort" });
    expect(FakeWorker.all[0]!.terminated).toBe(true);
  });
});

describe("Slang's group", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeWorker.all = [];
  });
  const SHADER = "void fragmentMain() {}";

  it("compiles as jobs in the engine's Jobs, one worker kept for the next compile", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const jobs = quiet(Jobs.withoutContent());
    const run = async (n: number) => {
      const compiled = compileSlang(
        SHADER,
        "https://slang.test/slang-wasm.js",
        {},
        false,
        jobs,
      );
      // The worker was asked; answer it.
      await vi.waitFor(() =>
        expect(FakeWorker.all[0]!.messages).toHaveLength(n),
      );
      const message = FakeWorker.all[0]!.messages[n - 1] as { id: number };
      FakeWorker.all[0]!.reply({ id: message.id, wgsl: `wgsl${n}` });
      return (await compiled).wgsl;
    };
    expect(await run(1)).toBe("wgsl1");
    expect(await run(2)).toBe("wgsl2");
    expect(FakeWorker.all).toHaveLength(1);
    expect(jobs.stats.groups["slang"]).toMatchObject({ workers: 1 });
    jobs.destroy();
    expect(FakeWorker.all[0]!.terminated).toBe(true);
  });

  it("rejects with Slang's message, and ends a worker of its own with the compile", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const compiled = compileSlang(
      SHADER,
      "https://slang.test/slang-wasm.js",
      {},
      false,
    );
    const caught = settle(compiled);
    await vi.waitFor(() => expect(FakeWorker.all).toHaveLength(1));
    const [message] = FakeWorker.all[0]!.messages as [{ id: number }];
    FakeWorker.all[0]!.reply({ id: message.id, error: "line 3: bad" });
    expect(await caught).toEqual({ error: "line 3: bad" });
    expect(FakeWorker.all[0]!.terminated).toBe(true);
  });
});

describe("the kernel client's group", () => {
  /** A kernel worker that replies as the test says. */
  function kernelWorker() {
    const worker = new FakeWorker();
    return {
      worker,
      like: worker as unknown as KernelWorkerLike,
      types: () => worker.messages.map((m) => (m as { type: string }).type),
      last: () => worker.messages.at(-1) as { id: number; type: string },
    };
  }

  it("runs its calls in a group of the engine's Jobs, a newer call replacing a queued one that never posts", async () => {
    const k = kernelWorker();
    const jobs = quiet(Jobs.withoutContent());
    const client = new KernelClient({ createWorker: () => k.like, jobs });
    const first = client.load("occt");
    const second = client.evaluate("occt", { type: "primitive" } as never);
    const third = client.evaluate("occt", { type: "primitive" } as never);
    expect(jobs.stats.groups["brep-kernel"]).toMatchObject({ running: 1 });
    await expect(second).rejects.toBeInstanceOf(KernelCanceled);
    // `second` never reached the worker.
    expect(k.types()).toEqual(["load"]);
    k.worker.reply({ type: "loaded", id: k.last().id, kernel: "occt", ms: 1 });
    await first;
    expect(k.types()).toEqual(["load", "evaluate"]);
    third.catch(() => {});
    client.dispose();
  });

  it("tells the worker to stop a running call a newer one replaces, and reports stages to its own call", async () => {
    const k = kernelWorker();
    const jobs = quiet(Jobs.withoutContent());
    const client = new KernelClient({ createWorker: () => k.like, jobs });
    const stages: string[] = [];
    const older = client.evaluate("occt", { type: "primitive" } as never, {
      onStage: (stage) => stages.push(stage),
    });
    const olderId = k.last().id;
    k.worker.reply({ type: "stage", id: olderId, stage: "kernel" });
    const newer = client.evaluate("occt", { type: "primitive" } as never);
    newer.catch(() => {});
    await expect(older).rejects.toBeInstanceOf(KernelCanceled);
    expect(k.worker.messages.at(-1)).toEqual({ id: olderId, type: "cancel" });
    expect(stages).toEqual(["kernel"]);
    // The newer call waits for the worker to stop the older one.
    expect(k.types()).toEqual(["evaluate", "cancel"]);
    k.worker.reply({ type: "canceled", id: olderId });
    expect(k.types()).toEqual(["evaluate", "cancel", "evaluate"]);
    client.dispose();
  });

  it("ends its group on dispose: pending calls reject with KernelCanceled, the worker ends, other groups stay", async () => {
    const a = kernelWorker();
    const b = kernelWorker();
    const jobs = quiet(Jobs.withoutContent());
    const one = new KernelClient({ createWorker: () => a.like, jobs });
    const two = new KernelClient({ createWorker: () => b.like, jobs });
    const pendingOne = one.load("occt");
    two.load("smlib").catch(() => {});
    expect(Object.keys(jobs.stats.groups)).toEqual([
      "content",
      "brep-kernel",
      "brep-kernel-2",
    ]);
    one.dispose();
    await expect(pendingOne).rejects.toThrow("the kernel worker was ended");
    expect(a.worker.terminated).toBe(true);
    expect(b.worker.terminated).toBe(false);
    expect(Object.keys(jobs.stats.groups)).toEqual([
      "content",
      "brep-kernel-2",
    ]);
    two.dispose();
  });

  it("fails the calls waiting on a worker that fails", async () => {
    const k = kernelWorker();
    const client = new KernelClient({ createWorker: () => k.like });
    const pending = client.load("occt");
    k.worker.emit("error", { message: "script" });
    await expect(pending).rejects.toThrow("the kernel worker failed: script");
    expect(k.worker.terminated).toBe(true);
    client.dispose();
  });
});

describe("the section client's group", () => {
  const request = {
    form: boxBrep(),
    planes: [{ point: [0, 0, 1], normal: [0, 0, 1] }],
  } as never;

  function sectionWorker() {
    const worker = new FakeWorker();
    return {
      worker,
      like: worker as unknown as SectionWorkerLike,
      sections: () =>
        worker.messages.filter(
          (m) => (m as { type: string }).type === "section",
        ),
    };
  }

  it("sections as jobs in the engine's Jobs, one at a time, the form sent ahead of the first", async () => {
    const s = sectionWorker();
    const jobs = quiet(Jobs.withoutContent());
    const client = new SectionClient({ createWorker: () => s.like, jobs });
    const a = client.run(request);
    const b = client.run(request);
    expect(jobs.stats.groups["brep-section"]).toMatchObject({
      running: 1,
      queued: 1,
    });
    expect(s.worker.messages.map((m) => (m as { type: string }).type)).toEqual([
      "form",
      "section",
    ]);
    const id = (s.sections()[0] as { id: number }).id;
    s.worker.reply({ type: "sectioned", id, outcome: { n: 1 } });
    await expect(a).resolves.toEqual({ n: 1 });
    expect(s.sections()).toHaveLength(2);
    s.worker.reply({
      type: "sectioned",
      id: (s.sections()[1] as { id: number }).id,
      outcome: { n: 2 },
    });
    await expect(b).resolves.toEqual({ n: 2 });
    client.dispose();
  });

  it("never sends a cancel the worker can't take, and its late reply frees the worker", async () => {
    const s = sectionWorker();
    const jobs = quiet(Jobs.withoutContent());
    const client = new SectionClient({ createWorker: () => s.like, jobs });
    const a = client.run(request);
    void client.run(request).catch(() => {});
    // Canceled by the group's end: no message to the worker.
    const before = s.worker.messages.length;
    client.dispose();
    await expect(a).rejects.toThrow("the section worker was ended");
    expect(s.worker.messages).toHaveLength(before);
    expect(s.worker.terminated).toBe(true);
  });

  it("fails what waits on a worker that fails, and sends the forms again to the next", async () => {
    const workers: FakeWorker[] = [];
    const client = new SectionClient({
      createWorker: () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker as unknown as SectionWorkerLike;
      },
    });
    const form = boxBrep();
    const failing = client.run({ ...(request as object), form } as never);
    workers[0]!.emit("error", { message: "oops" });
    await expect(failing).rejects.toThrow("the section worker failed: oops");
    void client.run({ ...(request as object), form } as never).catch(() => {});
    expect(workers).toHaveLength(2);
    expect(
      workers[1]!.messages.map((m) => (m as { type: string }).type),
    ).toEqual(["form", "section"]);
    client.dispose();
  });
});

describe("worker loss is per group (CS-969's watchdog)", () => {
  it("fails only the lost worker's jobs in its own group, not worker 0 of another", async () => {
    const { jobs, content, group, name } = setup();
    const contentJob = jobs.submit({ type: "t", payload: { name: "c" } });
    const groupJob = jobs.submit({
      type: "t",
      payload: { name: "g" },
      group: name,
    });
    expect(jobs.busy(0)).toBe(true);
    expect(jobs.busy(0, name)).toBe(true);
    jobs.workerLost(0, new Error("hung"));
    expect(await settle(contentJob.promise)).toEqual({ error: "hung" });
    expect(groupJob.state).toBe("running");
    expect(jobs.busy(0)).toBe(false);
    expect(jobs.busy(0, name)).toBe(true);
    jobs.workerLost(0, new Error("hung too"), name);
    expect(await settle(groupJob.promise)).toEqual({ error: "hung too" });
    // Both slots take jobs again.
    jobs.submit({ type: "t", payload: { name: "c2" } });
    jobs.submit({ type: "t", payload: { name: "g2" }, group: name });
    expect(content.names()).toEqual(["c", "c2"]);
    expect(group.names()).toEqual(["g", "g2"]);
  });

  it("replaces a hung app worker, failing its job and no content job", async () => {
    let clock = 0;
    const ticks: Array<() => void> = [];
    const pool = new WorkerPool(
      1,
      (index) => {
        const worker = new FakeWorker();
        // The content worker answers its pings; the app worker is stuck.
        worker.autoPong = index === 0;
        return worker as unknown as Worker;
      },
      {
        hangMs: 100,
        pingMs: 10,
        now: () => clock,
        every: (_ms, tick) => {
          ticks.push(tick);
          return () => {};
        },
      },
    );
    quiet(pool.jobs);
    const content = pool.jobs.submit({ type: "t", payload: { n: "c" } });
    const app = pool.jobs.submit({
      type: "t",
      payload: { n: "app" },
      group: APP_GROUP,
    });
    const tickAll = () => ticks.forEach((tick) => tick());
    // Ticks 40 ms apart (a longer gap reads as the page stalling): the
    // app worker's first ping goes unanswered past 100 ms.
    for (clock = 0; clock <= 160; clock += 40) {
      tickAll();
    }
    expect(await settle(app.promise)).toMatchObject({
      error: expect.stringMatching(/an app worker gave no answer for 100 ms/),
    });
    const appWorker = FakeWorker.all[1]!;
    expect(appWorker.terminated).toBe(true);
    expect(content.state).toBe("running");
    expect(FakeWorker.all[0]!.terminated).toBe(false);
    // A fresh app worker takes the next app job.
    pool.jobs.submit({ type: "t", payload: { n: "next" }, group: APP_GROUP });
    expect(FakeWorker.all).toHaveLength(3);
    pool.destroy();
  });
});

describe("a worker group's port", () => {
  it("ends a worker whose reply can't be read, so a later message isn't taken for the next job", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    try {
      const jobs = quiet(Jobs.withoutContent());
      const request = { url: "https://moon.test/tileset.json", level: 2 };
      const first = settle(composeInWorker(request, { jobs }));
      const a = FakeWorker.all[0]!;
      a.onmessageerror?.();
      expect(await first).toEqual({
        error: "Moon map: the worker's reply could not be read",
      });
      expect(a.terminated).toBe(true);
      const second = composeInWorker(request, { jobs });
      // Worker A's late reply is no one's.
      a.reply({ ok: true, image: "old", warnings: [], mean: 0.9 });
      expect(FakeWorker.all).toHaveLength(2);
      FakeWorker.all[1]!.reply({
        ok: true,
        image: "new",
        warnings: [],
        mean: 0.2,
      });
      await expect(second).resolves.toMatchObject({ image: "new" });
      jobs.destroy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("starts no worker for a cancel to one that has ended, and frees the job's slot", async () => {
    const jobs = quiet(Jobs.withoutContent());
    const port = new WorkerGroupPort<FakeWorker>({
      size: 1,
      start: () => new FakeWorker(),
      reply: (data) => data as never,
    });
    const name = jobs.addGroup("g", port, { cpuPerWorker: 1 });
    const running = jobs.submit({ type: "t", group: name });
    jobs.submit({ type: "t", payload: { name: "next" }, group: name });
    port.end(0); // as the watchdog would, without failing anything
    running.cancel();
    expect(FakeWorker.all).toHaveLength(1);
    expect(await settle(running.promise)).toEqual({ error: "abort" });
    await Promise.resolve();
    // The slot is free: the next job starts the new worker.
    expect(FakeWorker.all).toHaveLength(2);
    expect(FakeWorker.all[1]!.messages).toMatchObject([{ name: "next" }]);
    jobs.destroy();
  });

  it("releases a canceled job's worker when its group fails, and fails each job once", async () => {
    const { jobs, group, name } = setup();
    const canceled = jobs.submit({
      type: "t",
      payload: { name: "a" },
      group: name,
    });
    const queued = jobs.submit({
      type: "t",
      payload: { name: "b" },
      group: name,
    });
    const rejections = { canceled: 0, queued: 0 };
    canceled.promise.catch(() => rejections.canceled++);
    queued.promise.catch(() => rejections.queued++);
    canceled.cancel(); // its worker still holds it
    group.sink!.fail(new Error("gone"));
    await Promise.resolve();
    await Promise.resolve();
    expect(rejections).toEqual({ canceled: 1, queued: 1 });
    expect(jobs.stats.groups[name]).toMatchObject({ running: 0, queued: 0 });
    jobs.submit({ type: "t", payload: { name: "c" }, group: name });
    expect(group.names()).toEqual(["a", "c"]);
  });
});

describe("the app group's requests", () => {
  it("serves an app worker's request on the page, as a content worker's", async () => {
    const pool = new WorkerPool(1, () => new FakeWorker() as unknown as Worker);
    quiet(pool.jobs);
    const app = pool.jobs.submit({
      type: "t",
      payload: { n: "app" },
      group: APP_GROUP,
    });
    const worker = FakeWorker.all[0]!;
    worker.reply({ fetch: 1, url: "data:text/plain,hi", kind: "content" });
    await vi.waitFor(() =>
      expect(worker.messages).toContainEqual(
        expect.objectContaining({ fetchReply: 1 }),
      ),
    );
    expect(app.state).toBe("running");
    pool.destroy();
  });
});

describe("Jobs.withoutContent", () => {
  it("refuses a job that names no group, rather than queue it forever", () => {
    expect(() => Jobs.withoutContent().submit({ type: "t" })).toThrow(
      /"content" has no workers/,
    );
  });
});

describe("the Moon map's timeout", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("runs from when the worker takes a load, not while it waits behind another", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Worker", FakeWorker);
    const jobs = quiet(Jobs.withoutContent());
    const request = { url: "https://moon.test/tileset.json", level: 2 };
    const first = composeInWorker(request, { jobs, timeoutMs: 1000 });
    const second = settle(composeInWorker(request, { jobs, timeoutMs: 1000 }));
    await vi.advanceTimersByTimeAsync(900);
    FakeWorker.all[0]!.reply({ ok: true, image: 1, warnings: [], mean: 0.1 });
    await first;
    // The second waited 900 ms; its own second starts now.
    await vi.advanceTimersByTimeAsync(900);
    expect(FakeWorker.all[1]!.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(await second).toEqual({
      error: "Moon map: timed out after 1 s",
    });
    expect(FakeWorker.all[1]!.terminated).toBe(true);
    jobs.destroy();
  });
});

describe("a kernel worker that fails with STEP parts registered", () => {
  it("says the parts went with it, and refuses a recipe that names one", async () => {
    const worker = new FakeWorker();
    const client = new KernelClient({
      createWorker: () => worker as unknown as KernelWorkerLike,
    });
    const last = () => worker.messages.at(-1) as { id: number };
    const registered = client.registerStep(7, new Uint8Array(4));
    worker.reply({
      type: "stepRegistered",
      id: last().id,
      key: 7,
      part: {},
      loadMs: 0,
      importMs: 0,
      convertMs: 0,
    });
    await registered;
    const pending = client.load("occt");
    worker.emit("error", { message: "out of memory" });
    await expect(pending).rejects.toThrow(
      /out of memory; the STEP parts registered under 7 went with it/,
    );
    const recipe = {
      type: "boolean",
      operation: "union",
      operands: [
        { type: "step", tag: 1, step: 7 },
        { type: "primitive", tag: 2, primitive: {} },
      ],
    } as never;
    await expect(client.evaluate("occt", recipe)).rejects.toThrow(
      /registered under 7 were in a kernel worker that failed/,
    );
    // Nothing reached a new worker for it.
    expect(FakeWorker.all).toHaveLength(1);
    client.dispose();
  });
});

describe("CustomShader.fromSlang's jobs option", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const SOURCE = "void fragmentMain() {}";
  const slangUrl = "https://slang.test/slang-wasm.js";
  /** Answers each compile request the Slang workers have. */
  const answerAll = () => {
    for (const worker of FakeWorker.all) {
      for (const message of worker.messages as Array<{ id: number }>) {
        worker.reply({ id: message.id, wgsl: "fn x() {}" });
      }
      worker.messages = [];
    }
  };

  it("loads the compiler once for two compiles on one Jobs", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const jobs = quiet(Jobs.withoutContent());
    const options = { slangUrl, cache: false as const, jobs };
    const first = CustomShader.fromSlang(SOURCE, options);
    const second = CustomShader.fromSlang(SOURCE, options);
    await vi.waitFor(() => {
      answerAll();
      expect(jobs.stats.groups["slang"]).toMatchObject({
        running: 0,
        queued: 0,
      });
    });
    await Promise.all([first, second]).catch(() => {});
    expect(FakeWorker.all).toHaveLength(1);
    expect(FakeWorker.all[0]!.terminated).toBe(false);
    jobs.destroy();
    expect(FakeWorker.all[0]!.terminated).toBe(true);
  });

  it("without one, starts the compiler per compile (the cost CS-1403 removes)", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const options = { slangUrl, cache: false as const };
    const first = CustomShader.fromSlang(SOURCE, options);
    const second = CustomShader.fromSlang(SOURCE, options);
    await vi.waitFor(() => expect(FakeWorker.all).toHaveLength(2));
    answerAll();
    await Promise.all([first, second]).catch(() => {});
    expect(FakeWorker.all.every((w) => w.terminated)).toBe(true);
  });
});
