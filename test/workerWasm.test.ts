// One compile of a WebAssembly module for a pool's workers (CS-2004,
// packages/core/src/io/workerWasm.ts): the page's half and the worker's,
// wired to each other here with no threads.
import { describe, expect, it } from "vitest";
import {
  WasmModuleServer,
  WorkerWasmModules,
  type WasmModuleReply,
} from "../packages/core/src/io/workerWasm.ts";

/** The smallest valid module: its header alone. */
const EMPTY = new WebAssembly.Module(
  Uint8Array.of(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0),
);

/** `count` workers on one page server; each worker's messages go through `deliver`. */
function wired(count: number) {
  const server = new WasmModuleServer();
  const queue: Array<() => void> = [];
  const workers: WorkerWasmModules[] = [];
  for (let index = 0; index < count; index++) {
    const worker = new WorkerWasmModules((message) =>
      queue.push(() =>
        server.serve(index, message, (reply: WasmModuleReply) =>
          queue.push(() => void workers[index]!.settle(reply)),
        ),
      ),
    );
    workers.push(worker);
  }
  /** Delivers every message, in order, until none is left. */
  const deliver = async (): Promise<void> => {
    for (let i = 0; i < 100; i++) {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const next = queue.shift();
      if (!next) {
        return;
      }
      next();
    }
  };
  return { server, workers, deliver };
}

describe("one compile of a WebAssembly module for the pool's workers", () => {
  it("compiles once, on the first worker to ask, and hands the module to the others", async () => {
    const { workers, deliver } = wired(3);
    let compiles = 0;
    const compile = async () => {
      compiles++;
      return EMPTY;
    };
    const asks = workers.map((w) => w.get("m.wasm", compile));
    // The same worker asking again (another job type) waits on its first ask.
    const again = workers[1]!.get("m.wasm", compile);
    await deliver();
    const modules = await Promise.all([...asks, again]);
    expect(compiles).toBe(1);
    for (const module of modules) {
      expect(module).toBe(EMPTY);
    }
  });

  it("sends the waiting workers to compile when the first compile fails, and keeps the first module offered", async () => {
    const { workers, deliver } = wired(2);
    let compiles = 0;
    const failing = workers[0]!.get("m.wasm", async () => {
      compiles++;
      throw new Error("no such module");
    });
    failing.catch(() => {});
    const waiting = workers[1]!.get("m.wasm", async () => {
      compiles++;
      return EMPTY;
    });
    await deliver();
    await expect(failing).rejects.toThrow("no such module");
    await expect(waiting).resolves.toBe(EMPTY);
    expect(compiles).toBe(2);
    // The failed ask is forgotten: worker 0's next ask gets the kept module.
    const later = workers[0]!.get("m.wasm", async () => {
      compiles++;
      return EMPTY;
    });
    await deliver();
    await expect(later).resolves.toBe(EMPTY);
    expect(compiles).toBe(2);
  });

  it("sends the waiting workers to compile when the compiling worker ends", async () => {
    const { server, workers, deliver } = wired(2);
    // Worker 0 is told to compile, and never answers.
    const stuck = workers[0]!.get("m.wasm", () => new Promise(() => {}));
    void stuck;
    await deliver();
    let compiled = false;
    const waiting = workers[1]!.get("m.wasm", async () => {
      compiled = true;
      return EMPTY;
    });
    await deliver();
    expect(compiled).toBe(false);
    server.workerLost(0);
    await deliver();
    await expect(waiting).resolves.toBe(EMPTY);
    expect(compiled).toBe(true);
  });
});
