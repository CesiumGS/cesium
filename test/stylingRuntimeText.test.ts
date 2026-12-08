// The runtime's text jobs through its WebAssembly package (CS-1326): text
// shaping, label candidates, line windows and a font's glyph table, as job
// types on the worker pool's workers, on transferred buffers, with no shared
// memory. The Rust crate's own tests check the same numbers
// (cesium-runtime/crates/text/tests/jobs.rs, the last test), so a change to
// the font, the shaper or the layout shows in both.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker as NodeWorker } from "node:worker_threads";
import { afterEach, describe, expect, it } from "vitest";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import {
  STYLING_GLYPH_TABLE_JOB,
  STYLING_SHAPE_LABELS_JOB,
  STYLING_RUNTIME_VERSION,
  StylingRuntime,
  stylingJobTypesUrl,
  type StylingRuntimeModules,
  type StylingShapeLabelsInput,
} from "../packages/core/src/io/stylingRuntime.ts";

const THREAD = new URL("./fixtures/sources/runtimeThread.mjs", import.meta.url);

/** Resolves the package as @cesium/core does: by its name, never a path into cesium-runtime/. */
const fromCore = createRequire(
  new URL("../packages/core/package.json", import.meta.url),
);
const JOBS = fromCore.resolve("@cesium/runtime-wasm/cesium_runtime_jobs.js");
const WASM_BYTES = readFileSync(
  fromCore.resolve("@cesium/runtime-wasm/cesium_runtime.wasm"),
);
// The default font sits in the package's folder, beside its manifest; the
// manifest lists no export for it yet (that comes with shipping it in
// @cesium/core's build), so it is read by that folder.
const FONT = new Uint8Array(
  readFileSync(
    join(
      dirname(fromCore.resolve("@cesium/runtime-wasm/package.json")),
      "fonts",
      "NotoSans-Latin-Regular.ttf",
    ),
  ),
);

const WASM_DATA_URL = `data:application/wasm;base64,${WASM_BYTES.toString("base64")}`;
const MODULES: StylingRuntimeModules = {
  jobs: pathToFileURL(JOBS),
  wasm: WASM_DATA_URL,
};

/** A pool of `size` Node threads running the content worker's decoder host. */
function threadPool(size: number): WorkerPool {
  return new WorkerPool(size, () => {
    const thread = new NodeWorker(THREAD, {
      workerData: { wasm: WASM_DATA_URL },
    });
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
  });
}

const encoder = new TextEncoder();

interface LabelSpec {
  readonly text: string;
  readonly placement: 0 | 1 | 2;
  readonly line?: readonly (readonly [number, number])[];
  readonly distance?: number;
  readonly size?: number;
  readonly maxSize?: number;
}

/** Labels as the job's columns. */
function input(
  specs: readonly LabelSpec[],
  overrides: Partial<StylingShapeLabelsInput> = {},
): StylingShapeLabelsInput {
  const texts = specs.map((s) => encoder.encode(s.text));
  const textOffsets = new Uint32Array(specs.length + 1);
  texts.forEach((t, i) => (textOffsets[i + 1] = textOffsets[i]! + t.length));
  const text = new Uint8Array(textOffsets[specs.length]!);
  texts.forEach((t, i) => text.set(t, textOffsets[i]!));
  const lineOffsets = new Uint32Array(specs.length + 1);
  specs.forEach(
    (s, i) => (lineOffsets[i + 1] = lineOffsets[i]! + (s.line?.length ?? 0)),
  );
  const line = new Float64Array(lineOffsets[specs.length]! * 2);
  specs.forEach((s, i) =>
    s.line?.forEach(([x, y], k) => {
      line[(lineOffsets[i]! + k) * 2] = x;
      line[(lineOffsets[i]! + k) * 2 + 1] = y;
    }),
  );
  return {
    font: FONT,
    text,
    textOffsets,
    anchors: Float64Array.from(specs.flatMap((_, i) => [10 * i, 20 * i, 30])),
    featureKeys: Uint32Array.from(specs.map((_, i) => 100 + i)),
    sizes: Float32Array.from(specs.map((s) => s.size ?? 12)),
    maxSizes: Float32Array.from(specs.map((s) => s.maxSize ?? s.size ?? 12)),
    placements: Uint32Array.from(specs.map((s) => s.placement)),
    lineOffsets,
    line,
    anchorDistances: Float64Array.from(specs.map((s) => s.distance ?? 0)),
    unitsPerPixel: 1,
    padding: 0.25,
    ...overrides,
  };
}

const close = (a: number, b: number, tolerance = 1e-3) =>
  expect(Math.abs(a - b)).toBeLessThan(tolerance);

describe("the runtime's text jobs on the pool's workers", () => {
  let pool: WorkerPool | undefined;
  afterEach(() => pool?.destroy());

  it("shapes labels in WebAssembly on a worker and answers plain columns over one transferred buffer", async () => {
    pool = threadPool(2);
    const runtime = new StylingRuntime(pool, MODULES);
    const columns = input([
      { text: "Hello", placement: 0 },
      { text: "AV", placement: 1 },
    ]);
    const { anchors, textOffsets } = columns;
    const job = runtime.shapeLabels(columns);
    // Posted at once to an idle worker: the columns were handed over, not copied.
    expect(anchors.byteLength).toBe(0);
    expect(textOffsets.byteLength).toBe(0);
    expect(FONT.byteLength).toBeGreaterThan(0);
    const out = await job.promise;

    expect(out.version).toBe(STYLING_RUNTIME_VERSION);
    // The same values as the crate's own test (jobs.rs, the last test).
    expect([...out.glyphOffsets]).toEqual([0, 5, 7]);
    expect([...out.glyphId]).toEqual([41, 70, 77, 77, 80, 34, 55]);
    close(out.extent[0]!, 2.426);
    close(out.extent[1]!, 1.069);
    close(out.extent[2]!, 0.293);
    close(out.extent[3]!, 1.199);
    close(out.glyphAdvance[5]!, 0.599);
    expect([...out.candidateCount]).toEqual([8, 1]);
    close(out.candidates[0]!, 0.25);
    close(out.candidates[1]!, -0.388);
    // "AV" is kerned: its first glyph advances less than the font's 0.639.
    close(out.glyphOffset[12]!, 0.599);
    close(out.glyphOffset[10]!, 0);
    // The label's own columns come back, so the rows stand alone.
    expect([...out.featureKeys]).toEqual([100, 101]);
    expect([...out.anchors]).toEqual([0, 0, 30, 10, 20, 30]);
    expect([...out.sizes]).toEqual([12, 12]);
    expect([...out.flags]).toEqual([0, 0]);

    // One buffer holds every column, and it isn't shared memory.
    const buffers = new Set(
      [
        out.glyphOffsets,
        out.glyphId,
        out.glyphOffset,
        out.extent,
        out.candidates,
        out.window,
        out.anchors,
      ].map((c) => c.buffer),
    );
    expect(buffers.size).toBe(1);
    expect(Object.prototype.toString.call([...buffers][0])).toBe(
      "[object ArrayBuffer]",
    );
  }, 30_000);

  it("gives a line label a window of at most 16 simplified vertices, relative to its anchor on the line", async () => {
    pool = threadPool(1);
    const runtime = new StylingRuntime(pool, MODULES);
    // A road with a vertex every pixel and a small wobble, 2,000 pixels long.
    const road = Array.from(
      { length: 2000 },
      (_, i) => [i, i % 2 === 0 ? 0 : 0.2] as const,
    );
    const out = await runtime.shapeLabels(
      input([
        {
          text: "Main Street",
          placement: 2,
          line: road,
          distance: 1000,
          size: 14,
          maxSize: 28,
        },
        { text: "Dead end", placement: 2, line: [[5, 5]], distance: 0 },
      ]),
    ).promise;
    expect(out.flags[0]! & 1).toBe(1);
    expect(out.flags[0]! & 2).toBe(0);
    const count = out.windowCount[0]!;
    expect(count).toBeGreaterThanOrEqual(2);
    expect(count).toBeLessThanOrEqual(16);
    // The window spans the label at its largest size, along the road (the
    // wobble makes each unit of x 1.0198 long), centered on the anchor.
    const reach = (out.extent[0]! * 28) / Math.sqrt(1.04);
    const first = out.window[0]!;
    const last = out.window[(count - 1) * 2]!;
    close(last - first, reach, 1.5);
    close(first, -reach / 2, 1.5);
    close(out.windowAnchorDistance[0]!, reach / 2, 1.5);
    expect(out.windowError[0]!).toBeLessThanOrEqual(0.5);
    // A line with no length has no window, and says so.
    expect(out.flags[1]! & 16).toBe(16);
    expect(out.windowCount[1]).toBe(0);
  }, 30_000);

  it("builds a font's glyph table as quadratic curves in em, a row per glyph", async () => {
    pool = threadPool(1);
    const runtime = new StylingRuntime(pool, MODULES);
    const table = await runtime.glyphTable(FONT).promise;
    // The font is copied, not transferred: it still serves the next job.
    expect(FONT.byteLength).toBeGreaterThan(0);
    expect(table.curveOffsets.length).toBe(381);
    expect(table.advances.length).toBe(380);
    expect(table.bounds.length).toBe(380 * 4);
    expect(table.curves.length / 6).toBe(9875);
    expect(table.curveOffsets[380]).toBe(9875);
    // 'H' (glyph 41, as the labels' rows say) is twelve pieces.
    expect(table.curveOffsets[42]! - table.curveOffsets[41]!).toBe(12);
    close(table.bounds[41 * 4 + 2]!, 0.643);
    close(table.advances[34]!, 0.639);
    expect(table.curves.every((v) => Number.isFinite(v))).toBe(true);
    expect(table.version).toBe(STYLING_RUNTIME_VERSION);
  }, 30_000);

  it("refuses bad input by name and keeps serving", async () => {
    pool = threadPool(1);
    const runtime = new StylingRuntime(pool, MODULES);
    const bad = await runtime
      .shapeLabels(
        input([{ text: "x", placement: 0 }], {
          placements: Uint32Array.of(9),
        }),
      )
      .promise.catch((e: unknown) => e);
    expect((bad as Error).message).toMatch(
      /shape-labels: refused: a placement code is not 0, 1 or 2/,
    );
    const noFont = await runtime
      .glyphTable(new Uint8Array(40))
      .promise.catch((e: unknown) => e);
    expect((noFont as Error).message).toMatch(
      /glyph-table: refused: the font bytes hold no font/,
    );
    const notUtf8 = await runtime
      .shapeLabels(
        input([{ text: "xy", placement: 0 }], {
          text: Uint8Array.of(0xff, 0xfe),
        }),
      )
      .promise.catch((e: unknown) => e);
    expect((notUtf8 as Error).message).toMatch(/isn't UTF-8/);
    // The instance is still good.
    const ok = await runtime.shapeLabels(input([{ text: "ok", placement: 1 }]))
      .promise;
    expect(ok.glyphId.length).toBe(2);
  }, 30_000);

  it("runs many labels on two workers at once, and the same input gives the same bytes", async () => {
    pool = threadPool(2);
    const runtime = new StylingRuntime(pool, MODULES);
    const specs: LabelSpec[] = Array.from({ length: 2000 }, (_, i) => ({
      text: `Label ${i} über Köln`,
      placement: (i % 2) as 0 | 1,
    }));
    const [a, b] = await Promise.all([
      runtime.shapeLabels(input(specs)).promise,
      runtime.shapeLabels(input(specs)).promise,
    ]);
    expect(a.glyphOffsets.length).toBe(2001);
    expect(a.glyphId.length).toBeGreaterThan(30_000);
    const bytes = (c: Float32Array) =>
      new Uint8Array(c.buffer, c.byteOffset, c.byteLength);
    expect(bytes(a.glyphOffset)).toEqual(bytes(b.glyphOffset));
    expect(bytes(a.candidates)).toEqual(bytes(b.candidates));
  }, 60_000);

  it("refuses a column in shared memory before anything is posted", () => {
    const submitted: unknown[] = [];
    const runtime = new StylingRuntime(
      {
        loadDecoder: () => {},
        submit: (spec) => {
          submitted.push(spec);
          return {} as never;
        },
      },
      MODULES,
    );
    const shared = input([{ text: "x", placement: 0 }], {
      sizes: new Float32Array(new SharedArrayBuffer(4)),
    });
    expect(() => runtime.shapeLabels(shared)).toThrow(/not shared memory/);
    expect(submitted).toEqual([]);
  });

  it("refuses a font in shared memory, for either job", () => {
    const runtime = new StylingRuntime(
      { loadDecoder: () => {}, submit: () => ({}) as never },
      MODULES,
    );
    const sharedFont = new Uint8Array(new SharedArrayBuffer(FONT.length));
    sharedFont.set(FONT);
    expect(() =>
      runtime.shapeLabels(
        input([{ text: "x", placement: 0 }], { font: sharedFont }),
      ),
    ).toThrow(/not shared memory/);
    expect(() => runtime.glyphTable(sharedFont)).toThrow(/not shared memory/);
  });

  it("never transfers the font, even when it shares a buffer with a column that is", () => {
    const specs: {
      payload: Record<string, unknown>;
      transfer: () => ArrayBuffer[];
    }[] = [];
    const runtime = new StylingRuntime(
      {
        loadDecoder: () => {},
        submit: (spec) => {
          specs.push(spec as never);
          return {} as never;
        },
      },
      MODULES,
    );
    // The font and the text in one buffer: the text is transferred.
    const both = new Uint8Array(FONT.length + 1);
    both.set(FONT);
    both[FONT.length] = 0x78; // "x"
    const font = both.subarray(0, FONT.length);
    const text = both.subarray(FONT.length);
    runtime.shapeLabels(input([{ text: "x", placement: 0 }], { font, text }));
    const sent = specs[0]!.payload["font"] as Uint8Array;
    expect(specs[0]!.transfer()).not.toContain(sent.buffer);
    expect(sent.buffer).not.toBe(both.buffer);
    expect(sent).toEqual(FONT);
    // A font that is part of a larger buffer goes as its own bytes, so
    // posting doesn't copy the rest.
    runtime.glyphTable(font);
    const alone = specs[1]!.payload["font"] as Uint8Array;
    expect(alone.buffer.byteLength).toBe(FONT.length);
    expect(specs[1]!.transfer()).toEqual([]);
    // A font that is a whole buffer of its own goes as it is.
    runtime.glyphTable(FONT);
    expect(specs[2]!.payload["font"]).toBe(FONT);
  });

  it("loads the text jobs into the workers when first used, each with its job named in its URL", () => {
    const loads: [string, string][] = [];
    const runtime = new StylingRuntime(
      {
        loadDecoder: (type, url) => void loads.push([type, String(url)]),
        submit: () => ({}) as never,
      },
      MODULES,
    );
    expect(loads.map(([type]) => type)).toEqual(["cesium-runtime:scale"]);
    runtime.glyphTable(FONT);
    runtime.shapeLabels(input([{ text: "x", placement: 0 }]));
    expect(loads.map(([type]) => type)).toEqual([
      "cesium-runtime:scale",
      STYLING_SHAPE_LABELS_JOB,
      STYLING_GLYPH_TABLE_JOB,
    ]);
    const jobOf = (url: string) =>
      new URL(url).searchParams.get("cesium-runtime-job");
    expect(loads.map(([, url]) => jobOf(url))).toEqual([
      null,
      STYLING_SHAPE_LABELS_JOB,
      STYLING_GLYPH_TABLE_JOB,
    ]);
  });

  it("writes the text jobs' URLs as the job types' own helper does", async () => {
    const jobs = (await import(pathToFileURL(JOBS).href)) as {
      jobTypesUrl: (
        jobs: string | URL,
        wasm: string | URL,
        jobType?: string,
      ) => string;
      SHAPE_LABELS_JOB: string;
      GLYPH_TABLE_JOB: string;
    };
    expect(jobs.SHAPE_LABELS_JOB).toBe(STYLING_SHAPE_LABELS_JOB);
    expect(jobs.GLYPH_TABLE_JOB).toBe(STYLING_GLYPH_TABLE_JOB);
    for (const type of [STYLING_SHAPE_LABELS_JOB, STYLING_GLYPH_TABLE_JOB]) {
      expect(stylingJobTypesUrl(MODULES, type)).toBe(
        jobs.jobTypesUrl(MODULES.jobs, MODULES.wasm, type),
      );
    }
    expect(() =>
      jobs.jobTypesUrl(
        "https://x.test/j.js",
        "https://x.test/m.wasm",
        "no:such",
      ),
    ).toThrow(/no job type/);
  });
  it("loads a fresh instance for a job that awaited the same load as a job that trapped", async () => {
    // A stand-in module whose packet job always traps (`unreachable`), so
    // the test needs no input that makes the real module panic.
    // Vitest's module runner drops a module's query from `import.meta.url`,
    // so the job types run in a plain Node thread, as on a pool's worker.
    const url = new URL(
      stylingJobTypesUrl(
        { jobs: MODULES.jobs, wasm: "https://x.test/trap.wasm" },
        STYLING_GLYPH_TABLE_JOB,
      ),
    );
    const thread = new NodeWorker(
      `
      const { parentPort, workerData } = require("node:worker_threads");
      (async () => {
        const fetches = [];
        const context = {
          fetch: (url) => {
            fetches.push(url);
            return Promise.resolve(new Response(workerData.bytes));
          },
        };
        const { default: run } = await import(workerData.url);
        const payload = { font: new Uint8Array(8) };
        // Both await one load; the first traps and drops the instance.
        const settled = await Promise.allSettled([
          run(payload, context),
          run(payload, context),
        ]);
        parentPort.postMessage({
          fetches,
          errors: settled.map((r) => String(r.reason?.message)),
        });
      })();
      `,
      {
        eval: true,
        workerData: {
          url: url.href,
          bytes: trappingModule(STYLING_RUNTIME_VERSION),
        },
      },
    );
    const { fetches, errors } = await new Promise<{
      fetches: string[];
      errors: string[];
    }>((resolve, reject) => {
      thread.once("message", resolve);
      thread.once("error", reject);
    }).finally(() => void thread.terminate());
    // The second found its instance trapped and made another before its
    // call, which trapped in turn: two instances, not one. Both come from
    // the one compiled module, so the module is fetched once.
    expect(errors).toEqual([
      expect.stringMatching(/^cesium-runtime:glyph-table: the module trapped/),
      expect.stringMatching(/^cesium-runtime:glyph-table: the module trapped/),
    ]);
    expect(fetches).toEqual(["https://x.test/trap.wasm"]);
  });
});

// CS-2004: overflow checks make an integer that wraps on hostile input trap,
// in every job type, not only the text jobs' packets. And the pool shares one
// compiled module (`DecoderContext.wasmModule`), which must not hold a page
// to a module of another version.
describe("traps and module versions in every job type (CS-2004)", () => {
  /** Runs `script` (CommonJS) on a plain Node thread; its first message is the answer. */
  async function onThread<T>(script: string, workerData: unknown): Promise<T> {
    const thread = new NodeWorker(script, { eval: true, workerData });
    const answer = await new Promise<T & { error?: string }>(
      (resolve, reject) => {
        thread.once("message", resolve);
        thread.once("error", reject);
      },
    ).finally(() => void thread.terminate());
    if (answer.error) {
      throw new Error(answer.error);
    }
    return answer;
  }

  it("drops the instance after a trap in the scale job or a tileset decode, and reports the first trap", async () => {
    // A stand-in module whose scale job and tileset decode trap with an
    // integer division by zero on a marked input, and leave the instance
    // marked: any later call into it (a free, or the next job) traps with
    // `unreachable`. A fresh instance starts unmarked.
    const { out } = await onThread<{
      out: Record<string, { first: string; second: string }>;
    }>(
      `
      const { parentPort, workerData } = require("node:worker_threads");
      (async () => {
        const jobs = await import(workerData.jobs);
        const context = {
          fetch: () => Promise.resolve(new Response(workerData.bytes)),
        };
        const settle = (p) =>
          p.then(() => "resolved", (e) => String(e?.message ?? e));
        const out = {};
        for (const [name, type, bad, good] of [
          [
            "scale",
            jobs.SCALE_JOB,
            { values: Float32Array.of(1), factor: -1 },
            { values: Float32Array.of(1), factor: 2 },
          ],
          [
            "tileset",
            jobs.TILESET_DECODE_JOB,
            { json: Uint8Array.of(1) },
            { json: Uint8Array.of(1, 2) },
          ],
        ]) {
          const { default: run } = await import(
            jobs.jobTypesUrl(workerData.jobs, "https://x.test/trap.wasm", type)
          );
          out[name] = {
            first: await settle(run(bad, context)),
            second: await settle(run(good, context)),
          };
        }
        parentPort.postMessage({ out });
      })().catch((e) => parentPort.postMessage({ error: String(e?.stack ?? e) }));
      `,
      {
        jobs: pathToFileURL(JOBS).href,
        bytes: stubModule(STYLING_RUNTIME_VERSION),
      },
    );
    // The first trap is the one reported (no free ran in the trapped
    // instance), and the next job ran in a fresh instance.
    expect(out).toEqual({
      scale: {
        first: expect.stringMatching(
          /^cesium-runtime:scale: the module trapped \(.*divide by zero/,
        ),
        second: "resolved",
      },
      tileset: {
        first: expect.stringMatching(
          /^cesium-runtime:tileset-decode: the module trapped \(.*divide by zero/,
        ),
        second: "resolved",
      },
    });
  });

  it("compiles its own module when the pool's shared one is another version, so a redeploy loads without a reload", async () => {
    // One worker's half and the page's half of the shared compile, wired in
    // one thread. The first fetch answers with a module of another version
    // (a stale copy); every later one with this version's.
    const { out, fetches } = await onThread<{
      out: Record<string, string[]>;
      fetches: number;
    }>(
      `
      const { parentPort, workerData } = require("node:worker_threads");
      (async () => {
        const jobs = await import(workerData.jobs);
        const { WasmModuleServer, WorkerWasmModules } = await import(
          workerData.workerWasm
        );
        const server = new WasmModuleServer();
        const modules = new WorkerWasmModules((message) =>
          queueMicrotask(() =>
            server.serve(0, message, (reply) =>
              queueMicrotask(() => modules.settle(reply)),
            ),
          ),
        );
        let fetches = 0;
        const context = {
          fetch: () =>
            Promise.resolve(
              new Response(fetches++ === 0 ? workerData.stale : workerData.current),
            ),
          wasmModule: (url, compile) => modules.get(url, compile),
        };
        const settle = (p) =>
          p.then(() => "resolved", (e) => String(e?.message ?? e));
        const out = {};
        for (const [name, type, payload] of [
          ["scale", jobs.SCALE_JOB, () => ({ values: Float32Array.of(1), factor: 2 })],
          ["tileset", jobs.TILESET_DECODE_JOB, () => ({ json: Uint8Array.of(1, 2) })],
        ]) {
          const { default: run } = await import(
            jobs.jobTypesUrl(workerData.jobs, "https://x.test/m.wasm", type)
          );
          out[name] = [
            await settle(run(payload(), context)),
            await settle(run(payload(), context)),
          ];
        }
        parentPort.postMessage({ out, fetches });
      })().catch((e) => parentPort.postMessage({ error: String(e?.stack ?? e) }));
      `,
      {
        jobs: pathToFileURL(JOBS).href,
        workerWasm: new URL(
          "../packages/core/src/io/workerWasm.ts",
          import.meta.url,
        ).href,
        stale: stubModule("0.0.1"),
        current: stubModule(STYLING_RUNTIME_VERSION),
      },
    );
    const stale = expect.stringMatching(/is version 0\.0\.1; these job types/);
    // Each job type's instance gets the pool's stale module once, then
    // fetches and compiles its own.
    expect(out).toEqual({
      scale: [stale, "resolved"],
      tileset: [stale, "resolved"],
    });
    expect(fetches).toBe(3);
  });
});

/** A signed LEB128 number, as WebAssembly writes an `i32.const`. */
function sleb(value: number): number[] {
  const out: number[] = [];
  for (;;) {
    const byte = value & 0x7f;
    value >>= 7;
    const done =
      (value === 0 && (byte & 0x40) === 0) ||
      (value === -1 && (byte & 0x40) !== 0);
    out.push(done ? byte : byte | 0x80);
    if (done) {
      return out;
    }
  }
}

/** An unsigned LEB128 number, as WebAssembly writes a size. */
function uleb(value: number): number[] {
  const out: number[] = [];
  do {
    const byte = value & 0x7f;
    value >>>= 7;
    out.push(value === 0 ? byte : byte | 0x80);
  } while (value !== 0);
  return out;
}

/**
 * A minimal module for the scale job and the tileset decode: its version, a
 * bump allocator, and a scale job and tileset decode that trap (an integer
 * division by zero) on a marked input, leaving a mark in a global. While
 * the mark is set, a free, the scale job and the decode trap with
 * `unreachable`. Unmarked, the scale job leaves its values as they are and
 * the decode gives an empty table.
 */
function stubModule(version: string): Uint8Array {
  const [major, minor, patch] = version.split(".").map(Number);
  const packed = (major! << 16) | (minor! << 8) | patch!;
  const i32 = 0x7f;
  const f32 = 0x7d;
  const vec = (items: number[][]) => [...uleb(items.length), ...items.flat()];
  const part = (id: number, bytes: number[]) => [
    id,
    ...uleb(bytes.length),
    ...bytes,
  ];
  const types = vec([
    [0x60, 0, 1, i32], // 0: () -> i32
    [0x60, 1, i32, 1, i32], // 1: (i32) -> i32
    [0x60, 2, i32, i32, 0], // 2: (i32, i32) -> ()
    [0x60, 3, i32, i32, f32, 1, i32], // 3: the scale job
    [0x60, 2, i32, i32, 1, i32], // 4: the tileset decode
    [0x60, 1, i32, 0], // 5: (i32) -> ()
  ]);
  // Global 0 is the allocator's next address; global 1 the mark.
  const ifMarkedTrap = [0x23, 1, 0x04, 0x40, 0x00, 0x0b];
  const markAndDivideByZero = [
    ...[0x41, 1, 0x24, 1], // mark = 1
    ...[0x41, 1, 0x41, 0, 0x6d, 0x1a], // 1 / 0, dropped
  ];
  const body = (code: number[]) => [...uleb(code.length + 1), 0, ...code];
  const code = vec([
    // 0, the version, packed.
    body([0x41, ...sleb(packed), 0x0b]),
    // 1, alloc(n): the global, which then moves past n bytes, rounded to 8.
    body([
      ...[0x23, 0, 0x23, 0, 0x20, 0, 0x6a],
      ...[0x41, 7, 0x6a, 0x41, ...sleb(-8), 0x71, 0x24, 0, 0x0b],
    ]),
    // 2, free: nothing, unless marked.
    body([...ifMarkedTrap, 0x0b]),
    // 3, scale(ptr, len, factor): a negative factor marks and traps.
    body([
      ...ifMarkedTrap,
      ...[0x20, 2, 0x43, 0, 0, 0, 0, 0x5d, 0x04, 0x40],
      ...markAndDivideByZero,
      0x0b,
      ...[0x41, 0, 0x0b],
    ]),
    // 4, tileset_decode(ptr, len): one byte of JSON marks and traps;
    // otherwise result 1.
    body([
      ...ifMarkedTrap,
      ...[0x20, 1, 0x41, 1, 0x46, 0x04, 0x40],
      ...markAndDivideByZero,
      0x0b,
      ...[0x41, 1, 0x0b],
    ]),
    // 5 to 8: a result's status (ok), data (address 8), bytes (none), release.
    body([0x41, 0, 0x0b]),
    body([0x41, 8, 0x0b]),
    body([0x41, 0, 0x0b]),
    body([0x0b]),
  ]);
  const exports = vec([
    [...name("memory"), 2, 0],
    [...name("cesium_runtime_version"), 0, 0],
    [...name("cesium_runtime_alloc"), 0, 1],
    [...name("cesium_runtime_free"), 0, 2],
    [...name("cesium_runtime_scale_f32"), 0, 3],
    [...name("cesium_runtime_tileset_decode"), 0, 4],
    [...name("cesium_runtime_result_status"), 0, 5],
    [...name("cesium_runtime_result_data"), 0, 6],
    [...name("cesium_runtime_result_bytes"), 0, 7],
    [...name("cesium_runtime_result_release"), 0, 8],
  ]);
  return new Uint8Array([
    ...[0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0],
    ...part(1, types),
    ...part(3, vec([[0], [1], [2], [3], [4], [1], [1], [1], [5]])),
    ...part(5, vec([[0, 1]])),
    ...part(
      6,
      vec([
        [i32, 1, 0x41, 8, 0x0b],
        [i32, 1, 0x41, 0, 0x0b],
      ]),
    ),
    ...part(7, exports),
    ...part(10, code),
  ]);
}

/** A WebAssembly section: its id, size and bytes (each under 128 bytes). */
function section(id: number, bytes: number[]): number[] {
  return [id, bytes.length, ...bytes];
}

/** A name as WebAssembly writes one: its length and its bytes. */
function name(text: string): number[] {
  return [text.length, ...new TextEncoder().encode(text)];
}

/**
 * A minimal module with the exports the text jobs call: its version, a bump
 * allocator, a free that does nothing, and a packet job that traps.
 */
function trappingModule(version: string): Uint8Array {
  const [major, minor, patch] = version.split(".").map(Number);
  const packed = (major! << 16) | (minor! << 8) | patch!;
  const i32 = 0x7f;
  const types = [
    4,
    ...[0x60, 0, 1, i32], // () -> i32
    ...[0x60, 1, i32, 1, i32], // (i32) -> i32
    ...[0x60, 2, i32, i32, 0], // (i32, i32) -> ()
    ...[0x60, 5, i32, i32, i32, i32, i32, 1, i32], // the packet job
  ];
  const body = (code: number[]) => [code.length + 1, 0, ...code];
  const code = [
    4,
    // The version, packed.
    ...body([0x41, ...sleb(packed), 0x0b]),
    // alloc(n): the global, which then moves past n bytes, rounded to 8.
    ...body([
      ...[0x23, 0, 0x23, 0, 0x20, 0, 0x6a],
      ...[0x41, 7, 0x6a, 0x41, ...sleb(-8), 0x71, 0x24, 0, 0x0b],
    ]),
    // free: nothing.
    ...body([0x0b]),
    // The packet job: unreachable.
    ...body([0x00, 0x0b]),
  ];
  const exports = [
    5,
    ...name("memory"),
    2,
    0,
    ...name("cesium_runtime_version"),
    0,
    0,
    ...name("cesium_runtime_alloc"),
    0,
    1,
    ...name("cesium_runtime_free"),
    0,
    2,
    ...name("cesium_runtime_job"),
    0,
    3,
  ];
  return new Uint8Array([
    ...[0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0],
    ...section(1, types),
    ...section(3, [4, 0, 1, 2, 3]),
    ...section(5, [1, 0, 4]),
    ...section(6, [1, i32, 1, 0x41, 8, 0x0b]),
    ...section(7, exports),
    ...section(10, code),
  ]);
}
