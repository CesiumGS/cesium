// The worker-to-page data bridge (CS-808, workerData.ts), both halves in
// one thread: the worker's posts go to a page server, whose replies settle
// the worker's reads.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DataResourceError,
  MemoryDataProvider,
  type DataResourceProvider,
} from "../packages/core/src/io/dataResources.ts";
import { FetchError } from "../packages/core/src/io/fetchFailure.ts";
import {
  isWorkerDataMessage,
  settleWorkerData,
  WorkerDataServer,
  workerDataProvider,
  type WorkerDataReply,
} from "../packages/core/src/io/workerData.ts";

let server: WorkerDataServer;
let posted: unknown[];
let replies: WorkerDataReply[];

beforeEach(() => {
  posted = [];
  replies = [];
  server = new WorkerDataServer({
    postMessage: (reply, transfer) => {
      replies.push(reply);
      if ("body" in reply) {
        expect(transfer).toEqual([reply.body]);
      }
      // As a real port does: the transferred buffers are detached here.
      const sent = structuredClone(reply, {
        transfer: transfer as Transferable[],
      });
      queueMicrotask(() => settleWorkerData(sent));
    },
  });
  vi.stubGlobal("postMessage", (message: unknown) => {
    posted.push(message);
    expect(isWorkerDataMessage(message)).toBe(true);
    server.serve(message as never);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe("the data bridge", () => {
  it("reads through the scope's provider on the page", async () => {
    server.open(3, new MemoryDataProvider({ "a/b.txt": "hello" }));
    const calls: [number, number | undefined][] = [];
    const bytes = await workerDataProvider(3).read("a/b.txt", {
      onProgress: (r, t) => calls.push([r, t]),
    });
    expect(text(bytes)).toBe("hello");
    expect(calls).toEqual([
      [0, 5],
      [5, 5],
    ]);
    expect(posted).toEqual([
      { dataRead: expect.any(Number), name: "a/b.txt", scope: 3 },
    ]);
  });

  it("refuses a read for a scope with no provider, and after close", async () => {
    await expect(workerDataProvider(4).read("x")).rejects.toBeInstanceOf(
      DataResourceError,
    );
    server.open(4, new MemoryDataProvider({ x: "1" }));
    server.close(4);
    await expect(workerDataProvider(4).read("x")).rejects.toThrow(
      /no data provider/,
    );
  });

  it("carries a missing resource's status and the engine's message", async () => {
    server.open(1, new MemoryDataProvider());
    const error = await workerDataProvider(1)
      .read("gone")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DataResourceError);
    expect((error as DataResourceError).status).toBe(404);
    expect((error as DataResourceError).resource).toBe("gone");
    expect((error as Error).message).toBe(
      "gone could not be read (status 404)",
    );
  });

  it("never carries a host provider's own message (it may name a key)", async () => {
    server.open(1, {
      read: async () => {
        throw new TypeError("https://x.test/?key=secret failed");
      },
    });
    const error = (await workerDataProvider(1)
      .read("f")
      .catch((e: unknown) => e)) as Error;
    expect(error.message).toBe("f: the read failed (TypeError)");
    expect(JSON.stringify(replies)).not.toContain("secret");
  });

  it("stops the page's read past the worker's maxBytes", async () => {
    let seen = 0;
    const big: DataResourceProvider = {
      read: async (_name, options) => {
        // A provider that reports as it reads: it stops at the cap.
        for (let i = 1; i <= 10; i++) {
          seen = i * 100;
          options?.onProgress?.(seen, undefined);
        }
        return new Uint8Array(1000);
      },
    };
    server.open(2, big);
    await expect(
      workerDataProvider(2).read("big", { maxBytes: 250 }),
    ).rejects.toThrow(/longer than the 250 bytes expected/);
    expect(seen).toBe(300);
  });

  it("cancels the page's read when the worker aborts, and on close", async () => {
    const aborted: string[] = [];
    const hanging: DataResourceProvider = {
      read: (name, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => {
            aborted.push(name);
            reject(options.signal!.reason);
          });
        }),
    };
    server.open(5, hanging);
    const abort = new AbortController();
    const read = workerDataProvider(5).read("one", { signal: abort.signal });
    await Promise.resolve();
    abort.abort(new Error("stop"));
    await expect(read).rejects.toThrow("stop");
    const second = workerDataProvider(5).read("two");
    await Promise.resolve();
    server.close(5);
    await expect(second).rejects.toThrow(/Aborted/);
    expect(aborted).toEqual(["one", "two"]);
  });
});

describe("the data bridge's checks on the page (CS-808)", () => {
  it("checks a worker's name on the page before any provider sees it", async () => {
    const seen: string[] = [];
    server.open(6, {
      read: async (name) => {
        seen.push(name);
        return new Uint8Array(1);
      },
    });
    for (const name of [
      "../x",
      "a\\b",
      "a%2F..%2Fx/..",
      "CON",
      "a.",
      "%2E%2E/%2E%2E/secret",
      "%252e%252e/x",
      "a?x",
      "a#x",
      "CONIN$",
      "con .b",
    ]) {
      const error = (await workerDataProvider(6)
        .read(name)
        .catch((e: unknown) => e)) as DataResourceError;
      expect(error).toBeInstanceOf(DataResourceError);
      expect(error.resource).toBe(name);
      expect(error.message).toMatch(/isn't a data resource's/);
    }
    expect(seen).toEqual([]);
  });

  it("refuses bytes past maxBytes after the read, from a provider that ignores onProgress", async () => {
    server.open(8, { read: async () => new Uint8Array(1000) });
    await expect(
      workerDataProvider(8).read("big", { maxBytes: 999 }),
    ).rejects.toThrow(/longer than the 999 bytes expected/);
  });

  it("names a host's DataResourceError by name and status alone", async () => {
    server.open(9, {
      read: async (name) => {
        throw new DataResourceError(
          name,
          "https://x.test/?key=secret 403",
          403,
        );
      },
    });
    const error = (await workerDataProvider(9)
      .read("f")
      .catch((e: unknown) => e)) as DataResourceError;
    expect(error.message).toBe("f could not be read (status 403)");
    expect(error.status).toBe(403);
    expect(JSON.stringify(replies)).not.toContain("secret");
  });

  it("copies a host's buffer rather than detaching it", async () => {
    const held = new Uint8Array([1, 2, 3]);
    server.open(10, { read: async () => held });
    const read = await workerDataProvider(10).read("f");
    expect([...read]).toEqual([1, 2, 3]);
    expect(held.byteLength).toBe(3);
  });
});

describe("round 4: a provider's name and status, and a reply's failure (CS-808)", () => {
  const URL_NAME = "https://h.test/?key=K";
  const PATH_STATUS = "/Users/me/store";

  it("names a provider's error by a safe name only", async () => {
    server.open(11, {
      read: async () => {
        throw Object.assign(new Error("x"), { name: URL_NAME });
      },
    });
    const error = (await workerDataProvider(11)
      .read("f")
      .catch((e: unknown) => e)) as Error;
    expect(error.message).toBe("f: the read failed (error)");
    expect(JSON.stringify(replies)).not.toContain("h.test");
  });

  it("keeps a provider's status only when it is a whole HTTP status", async () => {
    server.open(12, {
      read: async (name) => {
        throw new DataResourceError(name, "m", PATH_STATUS as never);
      },
    });
    const error = (await workerDataProvider(12)
      .read("f")
      .catch((e: unknown) => e)) as DataResourceError;
    expect(error.message).toBe("f could not be read");
    expect(error.status).toBeUndefined();
    expect(JSON.stringify(replies)).not.toContain("/Users/me");
  });

  it("reads a reply's failure and status as data, as workerFetch's bridge does", async () => {
    // Settled by hand: the ids count up from the last read.
    const reads: Promise<Uint8Array>[] = [];
    const posted: { dataRead: number }[] = [];
    vi.stubGlobal("postMessage", (m: { dataRead: number }) => posted.push(m));
    reads.push(workerDataProvider(13).read("a"));
    reads.push(workerDataProvider(13).read("b"));
    reads.push(workerDataProvider(13).read("c"));
    const [a, b, c] = posted.map((m) => m.dataRead);
    settleWorkerData({
      dataReply: a,
      name: "a",
      error: "a: the read failed (TimeoutError)",
      failure: { kind: "timeout", phase: "bogus", url: "https://h.test/" },
    });
    settleWorkerData({
      dataReply: b,
      name: "b",
      error: "b could not be read",
      failure: "nonsense",
      status: 503,
    });
    settleWorkerData({
      dataReply: c,
      name: "c",
      error: "c could not be read",
      status: 1.5,
    });
    const [ea, eb, ec] = await Promise.all(
      reads.map((r) => r.catch((e: unknown) => e as Error)),
    );
    expect(ea).toBeInstanceOf(FetchError);
    expect((ea as FetchError).failure).toEqual({ kind: "timeout" });
    expect(eb).toBeInstanceOf(DataResourceError);
    expect((eb as DataResourceError).status).toBe(503);
    expect(ec).not.toBeInstanceOf(DataResourceError);
    expect(ec).not.toBeInstanceOf(FetchError);
  });
});

describe("closeAll, when the pool's watchdog replaces a worker (CS-808)", () => {
  it("stops every read and forgets every scope's provider", async () => {
    const aborted: string[] = [];
    const hanging: DataResourceProvider = {
      read: (name, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => {
            aborted.push(name);
            reject(options.signal!.reason);
          });
        }),
    };
    server.open(20, hanging);
    server.open(21, hanging);
    const reads = [
      workerDataProvider(20).read("one"),
      workerDataProvider(21).read("two"),
    ];
    await Promise.resolve();
    server.closeAll();
    for (const read of reads) {
      await expect(read).rejects.toThrow(/Aborted/);
    }
    expect(aborted.sort()).toEqual(["one", "two"]);
    await expect(workerDataProvider(20).read("three")).rejects.toThrow(
      /no data provider/,
    );
  });
});
