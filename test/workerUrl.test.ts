// `Engine.create({ workerUrl })` (CS-363): an application serves the content
// workers' script itself, so a page that loads the library from a CDN keeps
// WebAssembly out of its own policy.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import {
  fakeDevice,
  installFakeNavigator,
  installGpuGlobals,
} from "./fakeGpu.ts";

/** Records what each worker started from. */
class RecordingWorker {
  static started: { script: string | URL; options: unknown }[] = [];
  onmessage: unknown = null;
  onerror: unknown = null;
  constructor(script: string | URL, options?: unknown) {
    RecordingWorker.started.push({ script, options });
  }
  postMessage(): void {}
  terminate(): void {}
  addEventListener(): void {}
  removeEventListener(): void {}
}

const page = {
  origin: "https://app.test",
  href: "https://app.test/a/page.html",
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  RecordingWorker.started = [];
});

function stubPage(): void {
  vi.stubGlobal("Worker", RecordingWorker);
  vi.stubGlobal("location", page);
}

describe("WorkerPool.useScript", () => {
  it("starts every worker from the named script, as a module worker", () => {
    stubPage();
    const pool = new WorkerPool(2);
    pool.useScript("https://app.test/vendor/assets/worker.mjs");
    pool.warm();
    expect(RecordingWorker.started).toEqual([
      {
        script: "https://app.test/vendor/assets/worker.mjs",
        options: { type: "module" },
      },
      {
        script: "https://app.test/vendor/assets/worker.mjs",
        options: { type: "module" },
      },
    ]);
    pool.destroy();
  });

  it("reads a path against the page", () => {
    stubPage();
    const pool = new WorkerPool(1);
    pool.useScript("../vendor/worker.mjs");
    pool.warm();
    expect(RecordingWorker.started[0]!.script).toBe(
      "https://app.test/vendor/worker.mjs",
    );
    pool.destroy();
  });

  it("starts a script from another origin through a same-origin blob", async () => {
    stubPage();
    const made: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      made.push(blob as Blob);
      return "blob:https://app.test/1";
    });
    const pool = new WorkerPool(1);
    pool.useScript(new URL("https://cdn.test/lib/worker.mjs"));
    pool.warm();
    expect(RecordingWorker.started[0]!.script).toBe("blob:https://app.test/1");
    expect(made).toHaveLength(1);
    expect(await made[0]!.text()).toBe(
      'import "https://cdn.test/lib/worker.mjs";\n',
    );
    pool.destroy();
  });

  it("refuses once a worker has started", () => {
    stubPage();
    const pool = new WorkerPool(1);
    pool.warm();
    expect(() => pool.useScript("/w.mjs")).toThrow(/before the first one does/);
    pool.destroy();
  });

  it("without a name, starts the built script, as before", () => {
    stubPage();
    const pool = new WorkerPool(1);
    pool.warm();
    expect(RecordingWorker.started).toHaveLength(1);
    expect(String(RecordingWorker.started[0]!.script)).not.toContain("vendor");
    pool.destroy();
  });
});

describe("Engine.create's workerUrl", () => {
  beforeAll(() => {
    installGpuGlobals();
    installFakeNavigator(fakeDevice({}));
  });

  it("starts the content workers from it", async () => {
    stubPage();
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    const engine = await Engine.create({
      limits: "adapter",
      workerUrl: "/vendor/worker.mjs",
    });
    const scripts = RecordingWorker.started.map((w) => String(w.script));
    expect(scripts.length).toBeGreaterThan(0);
    expect(new Set(scripts)).toEqual(
      new Set(["https://app.test/vendor/worker.mjs"]),
    );
    engine.destroy();
  });

  it("rejects a workerUrl that isn't a URL before it opens a device", async () => {
    stubPage();
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    const gpu = (globalThis.navigator as unknown as { gpu: GPU }).gpu;
    const asked = vi.spyOn(gpu, "requestAdapter");
    await expect(
      Engine.create({ limits: "adapter", workerUrl: "http://[bad" }),
    ).rejects.toThrow(/workerUrl "http:\/\/\[bad" is not a URL or a path/);
    expect(asked).not.toHaveBeenCalled();
    expect(RecordingWorker.started).toEqual([]);
  });
});
