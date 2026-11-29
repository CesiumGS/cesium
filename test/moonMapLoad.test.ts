import { afterEach, describe, expect, it, vi } from "vitest";
import { Jobs } from "../packages/core/src/io/Jobs.ts";
import {
  composeInWorker,
  loadMoonMap,
} from "../packages/core/src/io/moonMapLoad.ts";
import {
  MemoryDataProvider,
  checkedDataProvider,
} from "../packages/core/src/io/dataResources.ts";

/** A stand-in for the Moon map's worker: replies when told to. */
class FakeWorker {
  static last: FakeWorker | undefined;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror:
    ((event: { message: string; preventDefault(): void }) => void) | null =
    null;
  onmessageerror: (() => void) | null = null;
  posted: unknown[] = [];
  terminated = false;
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(message: unknown): void {
    this.posted.push(message);
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(data: unknown): void {
    this.onmessage?.({ data });
  }
}

const request = {
  url: "https://moon.test/tileset.json",
  headers: {},
  level: 2,
};

describe("composeInWorker", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    FakeWorker.last = undefined;
  });

  it("gives the worker's map, warnings and mean, then stops the worker", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const image = { width: 2, height: 1 };
    const done = composeInWorker(request);
    const worker = FakeWorker.last!;
    expect(worker.posted).toEqual([request]);
    worker.reply({ ok: true, image, warnings: ["w"], mean: 0.12 });
    await expect(done).resolves.toEqual({ image, warnings: ["w"], mean: 0.12 });
    expect(worker.terminated).toBe(true);
  });

  it("rejects with the worker's error", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const done = composeInWorker(request);
    FakeWorker.last!.reply({ ok: false, error: "Moon map: bad tile" });
    await expect(done).rejects.toThrow("Moon map: bad tile");
    expect(FakeWorker.last!.terminated).toBe(true);
  });

  it("stops the worker and rejects when aborted", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const controller = new AbortController();
    const done = composeInWorker(request, { signal: controller.signal });
    controller.abort();
    await expect(done).rejects.toMatchObject({ name: "AbortError" });
    expect(FakeWorker.last!.terminated).toBe(true);
  });

  it("starts no worker when already aborted", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const controller = new AbortController();
    controller.abort();
    await expect(
      composeInWorker(request, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(FakeWorker.last).toBeUndefined();
  });

  it("stops a worker that never replies, after its timeout", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Worker", FakeWorker);
    const done = composeInWorker(request, { timeoutMs: 1000 });
    const caught = expect(done).rejects.toThrow(/timed out/);
    vi.advanceTimersByTime(1000);
    await caught;
    expect(FakeWorker.last!.terminated).toBe(true);
  });

  it("times out by default after two minutes", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Worker", FakeWorker);
    const done = composeInWorker(request);
    const caught = expect(done).rejects.toThrow(/timed out/);
    vi.advanceTimersByTime(119_999);
    expect(FakeWorker.last!.terminated).toBe(false);
    vi.advanceTimersByTime(1);
    await caught;
    expect(FakeWorker.last!.terminated).toBe(true);
  });
});

describe("loadMoonMap (CS-808)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeWorker.last = undefined;
  });

  it("reads the asset's files through the page's provider, checked, and credits what it is given", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const seen: string[] = [];
    const memory = new MemoryDataProvider({ "moon/tileset.json": "{}" });
    const done = loadMoonMap({
      provider: {
        read: (name, options) => {
          seen.push(name);
          return memory.read(name, options);
        },
      },
      root: "moon/tileset.json",
      level: 1,
      attributions: [{ html: "Host's Moon" } as never],
    });
    const worker = FakeWorker.last!;
    expect(worker.posted).toEqual([
      { url: "moon/tileset.json", level: 1, provided: true },
    ]);
    // The worker reads the root, then a name that climbs out: the page
    // serves the first and refuses the second before the provider sees it.
    worker.reply({ dataRead: 1, name: "moon/tileset.json", scope: 0 });
    worker.reply({ dataRead: 2, name: "moon/../x", scope: 0 });
    await vi.waitFor(() => expect(worker.posted).toHaveLength(3));
    const replies = worker.posted.slice(1) as {
      dataReply: number;
      body?: ArrayBuffer;
      error?: string;
    }[];
    const served = replies.find((r) => r.dataReply === 1);
    const refused = replies.find((r) => r.dataReply === 2);
    expect(new TextDecoder().decode(served!.body)).toBe("{}");
    expect(refused!.error).toMatch(/isn't a data resource's/);
    expect(seen).toEqual(["moon/tileset.json"]);
    const image = { width: 2, height: 1 };
    worker.reply({ ok: true, image, warnings: [], mean: 0.1 });
    await expect(done).resolves.toEqual({
      image,
      attributions: [{ html: "Host's Moon" }],
      warnings: [],
      mean: 0.1,
    });
    expect(worker.terminated).toBe(true);
  });
});

describe("loadMoonMap's seam wrapper (CS-808)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeWorker.last = undefined;
  });

  it("serves the worker's reads through the checked wrapper of the host's provider", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const host = new MemoryDataProvider({ "tileset.json": "{}" });
    const wrapper = checkedDataProvider(host);
    const read = vi.spyOn(wrapper, "read");
    const done = loadMoonMap({ provider: host });
    const worker = FakeWorker.last!;
    worker.reply({ dataRead: 1, name: "tileset.json", scope: 0 });
    await vi.waitFor(() => expect(worker.posted).toHaveLength(2));
    expect(read).toHaveBeenCalledWith("tileset.json", expect.anything());
    worker.reply({ ok: true, image: {}, warnings: [], mean: 0 });
    await done;
  });
});

describe("loadMoonMap's data reads belong to their job (CS-808, CS-89's group)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeWorker.last = undefined;
  });

  /** The reply to the worker's read `id`, once the page has answered it. */
  const answer = async (worker: FakeWorker, id: number, after: number) => {
    await vi.waitFor(() => expect(worker.posted.length).toBeGreaterThan(after));
    return worker.posted.find(
      (m) => (m as { dataReply?: number }).dataReply === id,
    ) as { dataReply: number; body?: ArrayBuffer; error?: string } | undefined;
  };

  it("refuses a read that comes after its job ended, ended by a reply or by an abort", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const seen: string[] = [];
    const memory = new MemoryDataProvider({ "tileset.json": "{}" });
    const provider = {
      read: (name: string, options?: Parameters<typeof memory.read>[1]) => {
        seen.push(name);
        return memory.read(name, options);
      },
    };
    // Ended by its reply.
    const done = loadMoonMap({ provider });
    const first = FakeWorker.last!;
    first.reply({ ok: true, image: {}, warnings: [], mean: 0 });
    await done;
    expect(first.terminated).toBe(true);
    first.reply({ dataRead: 1, name: "tileset.json", scope: 0 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(first.posted).toHaveLength(1); // the request only: no reply
    // Ended by an abort.
    const controller = new AbortController();
    const aborted = loadMoonMap({ provider, signal: controller.signal });
    const second = FakeWorker.last!;
    controller.abort();
    await expect(aborted).rejects.toMatchObject({ name: "AbortError" });
    second.reply({ dataRead: 2, name: "tileset.json", scope: 0 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(second.posted).toHaveLength(1);
    expect(seen).toEqual([]);
  });

  it("stops a read that is still going when its job ends", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    let stopped = false;
    const provider = {
      read: (_name: string, options?: { signal?: AbortSignal }) =>
        new Promise<Uint8Array>((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => {
            stopped = true;
            reject(options.signal!.reason);
          });
        }),
    };
    const controller = new AbortController();
    const done = loadMoonMap({ provider, signal: controller.signal });
    const worker = FakeWorker.last!;
    worker.reply({ dataRead: 1, name: "tileset.json", scope: 0 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(stopped).toBe(false);
    controller.abort();
    await expect(done).rejects.toMatchObject({ name: "AbortError" });
    expect(stopped).toBe(true);
  });

  it("serves a read from its own job's provider, whatever scope the worker names", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const jobs = Jobs.withoutContent();
    try {
      const a = new MemoryDataProvider({ "tileset.json": "from a" });
      const b = new MemoryDataProvider({ "tileset.json": "from b" });
      const first = loadMoonMap({ provider: a, jobs });
      const workerA = FakeWorker.last!;
      workerA.reply({ dataRead: 1, name: "tileset.json", scope: 12345 });
      const readA = await answer(workerA, 1, 1);
      expect(new TextDecoder().decode(readA!.body)).toBe("from a");
      workerA.reply({ ok: true, image: {}, warnings: [], mean: 0 });
      await first;
      // The next load, on the same jobs, reads b's files, never a's.
      const second = loadMoonMap({ provider: b, jobs });
      await vi.waitFor(() => expect(FakeWorker.last).not.toBe(workerA));
      const workerB = FakeWorker.last!;
      workerB.reply({ dataRead: 1, name: "tileset.json", scope: 12345 });
      const readB = await answer(workerB, 1, 1);
      expect(new TextDecoder().decode(readB!.body)).toBe("from b");
      workerB.reply({ ok: true, image: {}, warnings: [], mean: 0 });
      await second;
    } finally {
      jobs.destroy();
    }
  });

  it("keeps the provider on the page: the worker is sent the request and no provider", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const done = loadMoonMap({ provider: new MemoryDataProvider(), level: 3 });
    const worker = FakeWorker.last!;
    expect(worker.posted).toEqual([
      { url: "tileset.json", level: 3, provided: true },
    ]);
    worker.reply({ ok: true, image: {}, warnings: [], mean: 0 });
    await done;
  });
});
