// The engine's one-off loads (CS-88): the glare kernel, a star map and a sky
// pack run as jobs (`EngineScene.backgroundLoad`) queued below visible content, and
// each is canceled when the engine is destroyed, quietly. A star map and a
// sky pack are a fetch (an io job) and a decode (a CPU job after it). The
// pool's job system runs on a port that records what each worker was sent;
// the worker never replies on its own, and replies are made up here, so no
// sky data is involved.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Jobs, type JobMessage } from "../packages/core/src/io/Jobs.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import {
  BACKGROUND_PRIORITY,
  OCCLUDED,
  PREFETCH,
} from "../packages/core/src/streaming/Budgeted.ts";
import { fakeEngine } from "./fakeGpu.ts";

const FACES = ["a.png", "b.png", "c.png", "d.png", "e.png", "f.png"];

interface Load {
  name: string;
  /** The job posted first: the glare kernel's one, or a fetch. */
  first: string;
  /** The CPU job that decodes what was fetched; none for the glare kernel. */
  decode?: string;
  /** What the fetch replies with. */
  fetched?: Record<string, unknown>;
  start: (engine: Engine) => unknown;
}

/** The three loads, each started the way the engine starts it. */
const LOADS: Load[] = [
  {
    name: "glareKernel",
    first: "glareKernel",
    start: (e) => e.raster.glareKernels.get("round"),
  },
  {
    name: "stars",
    first: "starMapFetch",
    decode: "starMapDecode",
    fetched: { faces: [new ArrayBuffer(1)] },
    start: (e) => e.setStarMap(FACES),
  },
  {
    name: "skyPack",
    first: "skyPackFetch",
    decode: "skyPackDecode",
    fetched: {
      manifest: { name: "synthetic", distributable: true },
      notes: [],
      points: new ArrayBuffer(1),
      background: new ArrayBuffer(1),
    },
    start: (e) => e.setSkyPack("https://p.test/pack/"),
  },
];
const FETCHED = LOADS.filter((load) => load.decode !== undefined);

/** A visible request's priority (`Budgeted`: the occluded band plus a distance). */
const VISIBLE = OCCLUDED + 2_000;
/** The Moon's distance, m: far for a view of Earth. */
const MOON = 4e8;

let engine: Engine;
let posted: Array<{ worker: number; message: JobMessage }>;
let jobs: Jobs;
let warn: ReturnType<typeof vi.spyOn>;

/** Puts a job system on a recording port in front of the engine's workers. */
function recordingJobs(size: number, cpuPerWorker: number): Jobs {
  posted = [];
  const recorded = new Jobs(
    { size, post: (worker, message) => posted.push({ worker, message }) },
    cpuPerWorker,
  );
  (engine.scene.workers as unknown as { jobs: Jobs }).jobs = recorded;
  return recorded;
}

const sent = () =>
  posted.filter((p) => p.message.type !== "cancel").map((p) => p.message.type);
const idOf = (type: string) =>
  posted.find((p) => p.message.type === type)!.message.id;
const canceled = () =>
  posted.filter((p) => p.message.type === "cancel").map((p) => p.message.id);

beforeEach(async () => {
  vi.stubGlobal("location", { href: "https://app.test/" });
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  engine = await fakeEngine();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("one-off engine loads queue below visible content", () => {
  it.each(LOADS)(
    "$name: its CPU job waits behind visible content submitted after it",
    ({ first, decode, fetched, start }) => {
      jobs = recordingJobs(1, 1);
      // Visible content holds the one CPU slot.
      jobs.submit({ type: "busy", priority: () => VISIBLE });
      void start(engine);
      jobs.submit({ type: "visible", priority: () => VISIBLE });
      if (decode) {
        expect(sent()).toEqual(["busy", first]); // a fetch is io: posted at once
        jobs.reply({ id: idOf(first), ok: true, result: fetched });
      }
      expect(sent()).not.toContain(decode ?? first);
      jobs.reply({ id: idOf("busy"), ok: true });
      expect(sent().slice(-1)).toEqual(["visible"]);
      jobs.reply({ id: idOf("visible"), ok: true });
      expect(sent().slice(-1)).toEqual([decode ?? first]);
      engine.destroy();
    },
  );

  it.each(FETCHED)(
    "$name: a fetch that stalls holds no CPU slot a visible job needs",
    ({ first, start }) => {
      jobs = recordingJobs(1, 1);
      void start(engine); // its fetch is out, and never replies
      jobs
        .submit({ type: "visible", priority: () => VISIBLE })
        .promise.catch(() => {}); // canceled with the engine, below
      expect(sent()).toEqual([first, "visible"]);
      engine.destroy();
    },
  );

  it("sits after every visible band and before content outside the view", () => {
    expect(BACKGROUND_PRIORITY).toBeGreaterThan(OCCLUDED + MOON);
    expect(BACKGROUND_PRIORITY).toBeLessThan(PREFETCH);
  });
});

describe("one-off engine loads finish through both jobs", () => {
  it("a star map: the fetched faces go to the decode, whose field is set", async () => {
    jobs = recordingJobs(1, 1);
    const field = { count: 0 };
    const setField = vi
      .spyOn(engine.raster.sky, "setStarField")
      .mockImplementation(() => {});
    engine.setStarMap(FACES);
    const result = LOADS[1]!.fetched!;
    jobs.reply({ id: idOf("starMapFetch"), ok: true, result });
    expect(
      posted.find((p) => p.message.type === "starMapDecode")!.message.faces,
    ).toBe(result.faces);
    jobs.reply({ id: idOf("starMapDecode"), ok: true, result: field });
    await new Promise((resolve) => setImmediate(resolve));
    expect(setField).toHaveBeenLastCalledWith(field);
    engine.destroy();
  });

  it("a sky pack: the fetched files go to the decode, whose manifest is returned", async () => {
    jobs = recordingJobs(1, 1);
    const field = { count: 0 };
    vi.spyOn(engine.raster.sky, "setStarField").mockImplementation(() => {});
    const loading = engine.setSkyPack("https://p.test/pack/");
    const result = LOADS[2]!.fetched!;
    jobs.reply({ id: idOf("skyPackFetch"), ok: true, result });
    expect(
      posted.find((p) => p.message.type === "skyPackDecode")!.message.fetched,
    ).toBe(result);
    jobs.reply({
      id: idOf("skyPackDecode"),
      ok: true,
      result: { manifest: result.manifest, notes: [], field },
    });
    expect(await loading).toBe(result.manifest);
    engine.destroy();
  });

  it("a fetch that fails warns with its own message, not the dependency's", async () => {
    jobs = recordingJobs(1, 1);
    const loading = engine.setSkyPack("https://p.test/pack/");
    jobs.reply({
      id: idOf("skyPackFetch"),
      ok: false,
      error: "sky pack points.bin, fetch: status 404",
    });
    expect(await loading).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]![0])).toContain("status 404");
    expect(String(warn.mock.calls[0]![0])).not.toContain("runs after");
    engine.destroy();
  });
});

describe("one-off engine loads are canceled when the engine is destroyed", () => {
  it.each(LOADS)(
    "$name: canceled, its worker told to stop, with nothing reported",
    async ({ first, start }) => {
      jobs = recordingJobs(1, 4);
      const failed = vi.fn();
      (engine.raster.glareKernels as unknown as { failed: unknown }).failed =
        failed;
      const result = start(engine);
      expect(sent()).toEqual([first]);
      engine.destroy();
      expect(canceled()).toEqual([idOf(first)]);
      expect(await result).toBeUndefined(); // a sky pack's promise settles
      await new Promise((resolve) => setImmediate(resolve));
      expect(failed).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    },
  );

  it("a star map replaced while it is read is canceled", () => {
    jobs = recordingJobs(1, 4);
    engine.setStarMap(FACES);
    const first = idOf("starMapFetch");
    engine.setStarMap(["g.png", ...FACES.slice(1)]);
    expect(canceled()).toEqual([first]);
    expect(sent()).toEqual(["starMapFetch", "starMapFetch"]);
    engine.destroy();
  });

  it("a star map still read is canceled when a sky pack replaces it", async () => {
    jobs = recordingJobs(1, 4);
    const field = { count: 0 };
    (engine.scene as unknown as { backgroundLoad: unknown }).backgroundLoad = (
      kind: string,
      payload: Record<string, unknown>,
      signal?: AbortSignal,
    ) =>
      kind === "skyPack"
        ? Promise.resolve({
            manifest: { name: "synthetic", distributable: true },
            notes: [],
            field,
          })
        : jobs.submit({
            type: "starMapFetch",
            payload,
            io: true,
            ...(signal ? { signal } : {}),
          }).promise;
    const setField = vi
      .spyOn(engine.raster.sky, "setStarField")
      .mockImplementation(() => {});
    engine.setStarMap(FACES);
    const stars = idOf("starMapFetch");
    await engine.setSkyPack("https://p.test/pack/");
    expect(canceled()).toEqual([stars]);
    expect(setField).toHaveBeenLastCalledWith(field);
    engine.destroy();
  });
});
