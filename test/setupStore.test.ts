// Where `npm run setup` writes (CS-1728, scripts/setupStore.mjs): every store
// follows BENCH_STORE, so an empty temporary store is a fresh machine, and a
// store's own variable still wins for that store. Temporary folders and
// made-up stores only: no network, nothing from the person's real stores.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeFormat } from "../scripts/dataFormats.mjs";
import { setupStorePath, setupStoreRoot } from "../scripts/setupStore.mjs";

const OWN = [
  "BENCH_STORE",
  "BENCH_CESIUM_DIR",
  "FRAMES_DATA_DIR",
  "SKY_DATA_DIR",
  "SLANGC",
  "SLANG_WASM_DIR",
  "SMLIB_DIR",
  "OCCT_DIR",
  "STEP_SAMPLES_DIR",
];

let saved: Record<string, string | undefined> = {};
let store = "";
beforeEach(() => {
  saved = Object.fromEntries(OWN.map((name) => [name, process.env[name]]));
  for (const name of OWN) {
    delete process.env[name];
  }
  store = mkdtempSync(join(tmpdir(), "setup-store-"));
  process.env.BENCH_STORE = store;
  vi.resetModules();
});
afterEach(() => {
  for (const name of OWN) {
    if (saved[name] === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = saved[name];
    }
  }
  rmSync(store, { recursive: true, force: true });
});

describe("the setup store's root", () => {
  it("is BENCH_STORE when set, else ~/.cesium-bench", () => {
    expect(setupStoreRoot({ BENCH_STORE: "/a/b" })).toBe("/a/b");
    expect(setupStoreRoot({})).toBe(join(homedir(), ".cesium-bench"));
    expect(setupStoreRoot({ BENCH_STORE: "" })).toBe(
      join(homedir(), ".cesium-bench"),
    );
    expect(setupStorePath({ BENCH_STORE: "/a/b" }, "occt", "1")).toBe(
      join("/a/b", "occt", "1"),
    );
  });
});

describe("every store setup writes follows BENCH_STORE", () => {
  it("puts the releases, frames data, sky store and Slang tools under it", async () => {
    const { releasesDirectory } = await import("../bench/suite/release.mjs");
    const { framesDataDirectory } = await import("../scripts/frameData.mjs");
    const { skyStoreDirectory } = await import("../scripts/skyStore.mjs");
    const { slangWasmDirectory } = await import("../scripts/slangTools.mjs");
    expect(releasesDirectory()).toBe(join(store, "cesium"));
    expect(framesDataDirectory()).toBe(join(store, "frames"));
    expect(skyStoreDirectory()).toBe(join(store, "sky"));
    expect(slangWasmDirectory().startsWith(join(store, "slang-wasm"))).toBe(
      true,
    );
  });

  it("finds Open CASCADE and the STEP samples where BENCH_STORE puts them", async () => {
    const occt = join(store, "occt", "1.2.1");
    mkdirSync(occt, { recursive: true });
    for (const file of ["replicad_single.js", "replicad_single.wasm"]) {
      writeFileSync(join(occt, file), "");
    }
    writeFormat("occt", occt);
    const { occtDirectory } = await import("../scripts/occtTools.mjs");
    expect(occtDirectory()).toBe(occt);

    const { STEP_DATASET, STEP_SAMPLES, stepSamplesDirectory } =
      await import("../scripts/stepSamples.mjs");
    const step = join(store, "step", "nist-pmi", STEP_DATASET.version);
    mkdirSync(step, { recursive: true });
    writeFileSync(join(step, "NOTICE.txt"), "");
    for (const { file } of STEP_SAMPLES) {
      writeFileSync(join(step, file), "");
    }
    writeFormat("step", step);
    expect(stepSamplesDirectory()).toBe(step);
  });

  it("reads nothing from the person's own folder: an empty store has every dataset missing", async () => {
    const { occtStatus } = await import("../scripts/occtTools.mjs");
    const { smlibStatus } = await import("../scripts/smlibTools.mjs");
    const { slangcStatus, slangWasmStatus } =
      await import("../scripts/slangTools.mjs");
    const { stepSamplesStatus } = await import("../scripts/stepSamples.mjs");
    for (const status of [
      occtStatus(),
      smlibStatus(),
      slangcStatus(),
      slangWasmStatus(),
      stepSamplesStatus(),
    ]) {
      expect(status.state).toBe("missing");
    }
  });

  it("names no home folder in the scripts that pick a store", () => {
    for (const file of [
      "scripts/slangTools.mjs",
      "scripts/smlibTools.mjs",
      "scripts/occtTools.mjs",
      "scripts/stepSamples.mjs",
      "scripts/frameData.mjs",
      "scripts/skyStore.mjs",
      "bench/suite/release.mjs",
    ]) {
      expect(
        readFileSync(join(__dirname, "..", file), "utf8"),
        file,
      ).not.toMatch(/homedir|\.cesium-bench"/);
    }
  });

  it("serves the releases folder setup writes: Dyno's readers ask the same helper", async () => {
    const { releasesDirectory } = await import("../bench/suite/release.mjs");
    expect(releasesDirectory()).toBe(join(store, "cesium"));
    const served = {
      "vite.config.ts": /const cesiumReleases = releasesDirectory\(\);/,
      "bench/suite/commands/suite.mjs":
        /"\/cesium-release": releasesDirectory\(\)/,
      "scripts/handbookData.mjs": /const store = setupStoreRoot\(\);/,
    };
    for (const [file, call] of Object.entries(served)) {
      const text = readFileSync(join(__dirname, "..", file), "utf8");
      expect(text, file).toMatch(call);
      expect(text, file).not.toMatch(/"\.cesium-bench", "cesium"/);
    }
    process.env.BENCH_CESIUM_DIR = join(store, "elsewhere");
    expect(releasesDirectory()).toBe(join(store, "elsewhere"));
  });

  it("lets a store's own variable win for that store only", async () => {
    process.env.BENCH_CESIUM_DIR = join(store, "elsewhere");
    const { releasesDirectory } = await import("../bench/suite/release.mjs");
    const { framesDataDirectory } = await import("../scripts/frameData.mjs");
    expect(releasesDirectory()).toBe(join(store, "elsewhere"));
    expect(framesDataDirectory()).toBe(join(store, "frames"));
  });
});
