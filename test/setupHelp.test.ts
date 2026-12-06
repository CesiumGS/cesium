// `npm run setup -- --help` (CS-1745): setup lists its flags, tidal datums
// included, and stops before it fetches or writes anything.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { helpRequested, setupUsage } from "../scripts/setupHelp.mjs";

describe("setup's usage text", () => {
  it("is asked for by --help or -h only", () => {
    expect(helpRequested(["--help"])).toBe(true);
    expect(helpRequested(["--no-sky", "-h"])).toBe(true);
    expect(helpRequested(["--tidal"])).toBe(false);
    expect(helpRequested([])).toBe(false);
  });

  it("names every flag setup reads, the tidal datums' among them, and says they're off by default", () => {
    const usage = setupUsage();
    const source = [
      "scripts/setup.mjs",
      "scripts/setupSky.mjs",
      "scripts/tidalData.mjs",
    ]
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    const read = new Set(
      [...source.matchAll(/["'`](--[a-z][a-z-]+)(?:=|["'`])/g)].map(
        (m) => m[1],
      ),
    );
    // The flags the sources read as strings.
    for (const flag of ["--frames-span", "--grids", "--no-sky", "--tidal"]) {
      expect(read.has(flag)).toBe(true);
      expect(usage).toContain(flag);
    }
    expect(usage).toMatch(
      /--tidal\[=<regions>\]\s+Also fetch NOAA's VDatum tidal surfaces/,
    );
    expect(usage).toMatch(/off by\s+default/);
    expect(usage).toMatch(/794 MB/);
    expect(usage).toMatch(/--tidal <regions>/);
  });

  it("names each store's own variable, the tidal store's among them", () => {
    const usage = setupUsage();
    for (const variable of [
      "BENCH_STORE",
      "BENCH_CESIUM_DIR",
      "FRAMES_DATA_DIR",
      "SKY_DATA_DIR",
      "TIDAL_DATA_DIR",
    ]) {
      expect(usage).toContain(variable);
    }
  });
});

describe("node scripts/setup.mjs --help", () => {
  it("prints the flags and exits 0 without writing to the store", () => {
    const store = mkdtempSync(join(tmpdir(), "setup-help-"));
    try {
      const run = spawnSync(process.execPath, ["scripts/setup.mjs", "--help"], {
        encoding: "utf8",
        env: { ...process.env, BENCH_STORE: store },
        timeout: 60_000,
      });
      expect(run.status).toBe(0);
      expect(run.stdout).toBe(`${setupUsage()}\n`);
      expect(run.stdout).not.toMatch(/downloading|benchmark machine:/);
      expect(readdirSync(store)).toEqual([]);
    } finally {
      rmSync(store, { recursive: true, force: true });
    }
  });
});

describe("node scripts/setup.mjs --tidal <a region that isn't pinned>", () => {
  it("stops before any work, naming the region, and writes nothing", () => {
    const store = mkdtempSync(join(tmpdir(), "setup-tidal-"));
    try {
      const run = spawnSync(
        process.execPath,
        ["scripts/setup.mjs", "--tidal", "Nowhere01_8301"],
        {
          encoding: "utf8",
          env: { ...process.env, BENCH_STORE: store },
          timeout: 60_000,
        },
      );
      expect(run.status).not.toBe(0);
      expect(run.stderr).toMatch(/Nowhere01_8301 isn't a pinned VDatum region/);
      expect(run.stdout).not.toMatch(/downloading|benchmark machine:/);
      expect(readdirSync(store)).toEqual([]);
    } finally {
      rmSync(store, { recursive: true, force: true });
    }
  });
});
