// The decoders' WebAssembly provider belongs to an engine's worker pool
// (CS-808, CS-1049's rule 3): no module state, so two engines with two
// providers each read their own, and a worker learns of its pool's provider
// before its first job. The workers are stand-ins; the page's side is real.
import { describe, expect, it, vi } from "vitest";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import {
  MemoryDataProvider,
  checkedDataProvider,
  type DataResourceProvider,
} from "../packages/core/src/io/dataResources.ts";
import { DECODER_SCOPE } from "../packages/core/src/io/workerData.ts";
import {
  fakeDevice,
  installFakeNavigator,
  installGpuGlobals,
} from "./fakeGpu.ts";

class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  posted: unknown[] = [];
  postMessage(message: unknown): void {
    this.posted.push(message);
  }
  terminate(): void {}
}

/** A pool of one stand-in worker, with `decoders` when given. */
function pool(decoders?: DataResourceProvider) {
  const workers: FakeWorker[] = [];
  const workerPool = new WorkerPool(1, () => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker as unknown as Worker;
  });
  if (decoders) {
    workerPool.useDecoders(decoders);
  }
  return { workerPool, workers };
}

/** What the page answers the worker's read of `name` in the decoder scope. */
async function decoderRead(worker: FakeWorker, name: string) {
  const before = worker.posted.length;
  worker.onmessage!({ data: { dataRead: 1, name, scope: DECODER_SCOPE } });
  await expect.poll(() => worker.posted.length).toBe(before + 1);
  return worker.posted.at(-1) as { body?: ArrayBuffer; error?: string };
}

const text = (body: ArrayBuffer | Uint8Array | undefined) =>
  new TextDecoder().decode(body ?? new ArrayBuffer(0));

describe("the decoders' provider, per pool", () => {
  it("tells each worker its pool has one, and serves it from that pool's own", async () => {
    const a = pool(new MemoryDataProvider({ "draco_decoder.wasm": "from a" }));
    const b = pool(new MemoryDataProvider({ "draco_decoder.wasm": "from b" }));
    a.workerPool.warm();
    b.workerPool.warm();
    for (const { workers } of [a, b]) {
      expect(workers[0]!.posted[0]).toEqual({ type: "decoderData" });
    }
    expect(
      text((await decoderRead(a.workers[0]!, "draco_decoder.wasm")).body),
    ).toBe("from a");
    expect(
      text((await decoderRead(b.workers[0]!, "draco_decoder.wasm")).body),
    ).toBe("from b");
  });

  it("serves no decoder scope for a pool without one", async () => {
    const plain = pool();
    plain.workerPool.warm();
    expect(plain.workers[0]!.posted).not.toContainEqual({
      type: "decoderData",
    });
    expect(
      (await decoderRead(plain.workers[0]!, "draco_decoder.wasm")).error,
    ).toMatch(/no data provider/);
  });

  it("takes its provider only before a worker starts, behind the name check", async () => {
    const seen: string[] = [];
    const host: DataResourceProvider = {
      read: async (name) => {
        seen.push(name);
        return new Uint8Array(1);
      },
    };
    const { workerPool, workers } = pool(host);
    workerPool.warm();
    expect(() => workerPool.useDecoders(host)).toThrow(/before any worker/);
    expect((await decoderRead(workers[0]!, "../x.wasm")).error).toMatch(
      /isn't a data resource's/,
    );
    expect(seen).toEqual([]);
  });

  it("serves its workers' decoder reads through the checked wrapper of the provider", async () => {
    const host = new MemoryDataProvider({ "draco_decoder.wasm": "wasm" });
    const read = vi.spyOn(checkedDataProvider(host), "read");
    const { workerPool, workers } = pool(host);
    workerPool.warm();
    expect(
      text((await decoderRead(workers[0]!, "draco_decoder.wasm")).body),
    ).toBe("wasm");
    expect(read).toHaveBeenCalledWith("draco_decoder.wasm", expect.anything());
  });

  it("is an engine option: two engines each give their pool their own", async () => {
    installGpuGlobals();
    installFakeNavigator(fakeDevice({}));
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    const providers = [
      new MemoryDataProvider({ "draco_decoder.wasm": "engine 0" }),
      new MemoryDataProvider({ "draco_decoder.wasm": "engine 1" }),
    ];
    const engines = await Promise.all(
      providers.map((decoders) =>
        Engine.create({ limits: "adapter", decoders }),
      ),
    );
    for (const [i, engine] of engines.entries()) {
      const workers = engine.scene.workers as unknown as {
        decoderProvider: DataResourceProvider;
      };
      expect(
        text(await workers.decoderProvider.read("draco_decoder.wasm")),
      ).toBe(`engine ${i}`);
    }
    for (const engine of engines) {
      engine.stop();
    }
  });
});
