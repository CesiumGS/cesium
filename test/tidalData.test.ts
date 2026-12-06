// Setup's optional tidal datums (scripts/tidalData.mjs, CS-1745), offline: zips
// made here stand in for NOAA's, so the flag, the pins, the stored files and
// the reader run without the network or the store.
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  TIDAL_COMMAND,
  TIDAL_FLAG,
  TIDAL_UNSCOPED_REGIONS,
  ensureTidalData,
  loadTidalSurfaces,
  tidalNotice,
  tidalRequested,
  tidalStored,
} from "../scripts/tidalData.mjs";
import { TIDAL_ORIGIN, TIDAL_REGIONS } from "../scripts/tidalRegions.mjs";
import { regionZip } from "./tidalFixture.ts";

describe("the pinned regions", () => {
  it("are NOAA's, each by length and SHA-256, with its published uncertainty", () => {
    expect(TIDAL_REGIONS.length).toBeGreaterThan(40);
    const names = TIDAL_REGIONS.map((r) => r.name);
    expect(new Set(names).size).toBe(names.length);
    for (const r of TIDAL_REGIONS) {
      expect(r.name).toMatch(/^[A-Za-z0-9]+_8301$/);
      expect(r.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(r.bytes).toBeGreaterThan(10_000);
      expect(r.mcuCm).toBeGreaterThan(5);
      expect(r.mcuCm).toBeLessThan(20);
      expect(r.title.length).toBeGreaterThan(10);
    }
    expect(TIDAL_ORIGIN).toBe("https://vdatum.noaa.gov/download/data/");
    const total = TIDAL_REGIONS.reduce((n, r) => n + r.bytes, 0);
    expect(total / 1e6).toBeGreaterThan(780);
    expect(total / 1e6).toBeLessThan(810);
  });

  it("leave out the regions whose base datum or layout isn't read, and name why in the file", () => {
    const names = TIDAL_REGIONS.map((r) => r.name);
    for (const left of [
      "PRVI01_8301",
      "PRVIis00_8301",
      "MDVAchb12_8301",
      "FLsouth01_8301",
    ]) {
      expect(names).not.toContain(left);
    }
    const source = readFileSync("scripts/tidalRegions.mjs", "utf8");
    expect(source).toMatch(/PRVD02 or VIVD09/);
  });

  it("carry NOAA's caveat where it states one", () => {
    const gulf = TIDAL_REGIONS.find((r) => r.name === "MENHMAgome23_8301");
    expect(gulf?.note).toMatch(/Bath, Maine/);
  });

  it("give TXoffshr00, which NOAA's table has no row for, TXLAgulf00's 6.6 cm, marked a stand-in", () => {
    const offshore = TIDAL_REGIONS.find((r) => r.name === "TXoffshr00_8301");
    const gulf = TIDAL_REGIONS.find((r) => r.name === "TXLAgulf00_8301");
    expect(offshore?.mcuCm).toBe(gulf?.mcuCm);
    expect(offshore?.mcuCm).toBe(6.6);
    expect(offshore?.note).toMatch(/a stand-in, not NOAA's figure/);
  });
});

describe("tidalRequested", () => {
  it("is off without the flag, all with it bare, and the names it is given", () => {
    expect(tidalRequested([])).toBeUndefined();
    expect(tidalRequested(["--no-sky", "--grids", "all"])).toBeUndefined();
    expect(tidalRequested([TIDAL_FLAG])).toEqual(
      TIDAL_REGIONS.map((r) => r.name),
    );
    expect(tidalRequested([`${TIDAL_FLAG}=all`])).toEqual(
      TIDAL_REGIONS.map((r) => r.name),
    );
    expect(
      tidalRequested([
        `${TIDAL_FLAG}=NYNJhbr34_8301,NYgr8bay34_8301,NYNJhbr34_8301`,
      ]),
    ).toEqual(["NYNJhbr34_8301", "NYgr8bay34_8301"]);
  });

  it("takes the regions after a space, as --grids does, and all of them only before another flag or at the end", () => {
    expect(tidalRequested([TIDAL_FLAG, "NYNJhbr34_8301"])).toEqual([
      "NYNJhbr34_8301",
    ]);
    expect(
      tidalRequested([
        TIDAL_FLAG,
        "NYNJhbr34_8301,NYgr8bay34_8301",
        "--no-sky",
      ]),
    ).toEqual(["NYNJhbr34_8301", "NYgr8bay34_8301"]);
    expect(tidalRequested([TIDAL_FLAG, "all"])).toEqual(
      TIDAL_REGIONS.map((r) => r.name),
    );
    expect(tidalRequested([TIDAL_FLAG, "--no-sky"])).toEqual(
      TIDAL_REGIONS.map((r) => r.name),
    );
  });

  it("refuses a stray word after the flag rather than take every region", () => {
    expect(() => tidalRequested([TIDAL_FLAG, "yes"])).toThrow(
      /yes isn't a pinned VDatum region/,
    );
  });

  it("refuses a region that isn't pinned, and an empty list", () => {
    expect(() => tidalRequested([`${TIDAL_FLAG}=Nowhere01_8301`])).toThrow(
      /Nowhere01_8301 isn't a pinned VDatum region/,
    );
    expect(() => tidalRequested([`${TIDAL_FLAG}=`])).toThrow(/names no region/);
  });
});

/** A small region, like NOAA's layout, with its pin. */
const extent = {
  south: 40,
  west: 286,
  dLat: 0.1,
  dLon: 0.1,
  rows: 11,
  cols: 11,
} as const;
const alpha = regionZip("Alpha01_8301", extent, {
  tss: () => 0.1,
  mllw: () => -0.8,
  mhw: () => 0.6,
});
const beta = regionZip(
  "Beta01_8301",
  { south: 30, west: 270, dLat: 0.1, dLon: 0.1, rows: 11, cols: 11 },
  { tss: () => 0.2, mllw: () => -0.5, mhw: () => 0.4 },
  12,
);
const regions = [alpha.pin, beta.pin];
const served = new Map([
  [`${TIDAL_ORIGIN}Alpha01_8301.zip`, alpha.zip],
  [`${TIDAL_ORIGIN}Beta01_8301.zip`, beta.zip],
]);

describe("ensureTidalData", () => {
  let store: string;
  let log: string[];
  let fetched: string[];
  const fetcher = (async (url: string | URL | Request) => {
    const key = String(url);
    fetched.push(key);
    const body = served.get(key);
    return body === undefined
      ? new Response("no", { status: 404 })
      : new Response(new Uint8Array(body));
  }) as typeof fetch;
  const run = (argv: string[], extra: object = {}) =>
    ensureTidalData({
      argv,
      store,
      regions,
      fetch: fetcher,
      download: { retries: 0, retryDelayMs: 0 },
      log: (line: string) => log.push(line),
      ...extra,
    });

  beforeEach(() => {
    store = join(mkdtempSync(join(tmpdir(), "tidal-")), "tidal");
    log = [];
    fetched = [];
  });
  afterEach(() => {
    rmSync(join(store, ".."), { recursive: true, force: true });
  });

  it("is off by default: it fetches nothing and writes nothing", async () => {
    expect(await run([])).toEqual({ state: "skipped" });
    expect(fetched).toEqual([]);
    expect(existsSync(store)).toBe(false);
    expect(log.join("\n")).toMatch(/tidal datums: off \(--tidal fetches/);
  });

  it("fetches every pinned region with the flag, kept as NOAA served them, with a notice", async () => {
    expect(await run([TIDAL_FLAG])).toEqual({ state: "fetched" });
    expect(fetched).toEqual([...served.keys()]);
    expect(readdirSync(store).sort()).toEqual([
      "Alpha01_8301.zip",
      "Beta01_8301.zip",
      "NOTICE.txt",
      "tidal.json",
    ]);
    expect(
      readFileSync(join(store, "Alpha01_8301.zip")).equals(alpha.zip),
    ).toBe(true);
    expect(tidalStored(store)).toEqual(["Alpha01_8301", "Beta01_8301"]);
    const notice = readFileSync(join(store, "NOTICE.txt"), "utf8");
    expect(notice).toMatch(/NOAA\/NOS VDatum/);
    expect(notice).toMatch(/download_agreement\.html/);
    expect(notice).toContain(alpha.pin.sha256);
    expect(notice).toBe(tidalNotice(regions));
    expect(log.join("\n")).toMatch(/2 regions ready, 2 fetched/);
  });

  it("fetches only the regions named, and a second run finds the store current", async () => {
    expect(await run([`${TIDAL_FLAG}=Beta01_8301`])).toEqual({
      state: "fetched",
    });
    expect(fetched).toEqual([`${TIDAL_ORIGIN}Beta01_8301.zip`]);
    expect(tidalStored(store)).toEqual(["Beta01_8301"]);
    fetched.length = 0;
    expect(await run([`${TIDAL_FLAG}=Beta01_8301`])).toEqual({
      state: "current",
    });
    expect(fetched).toEqual([]);
    // Asking for more fetches only what is missing.
    expect(await run([TIDAL_FLAG])).toEqual({ state: "fetched" });
    expect(fetched).toEqual([`${TIDAL_ORIGIN}Alpha01_8301.zip`]);
  });

  it("fetches again a stored zip that no longer matches its pin", async () => {
    await run([TIDAL_FLAG]);
    writeFileSync(join(store, "Alpha01_8301.zip"), "changed");
    fetched.length = 0;
    expect(await run([TIDAL_FLAG])).toEqual({ state: "fetched" });
    expect(fetched).toEqual([`${TIDAL_ORIGIN}Alpha01_8301.zip`]);
    expect(
      readFileSync(join(store, "Alpha01_8301.zip")).equals(alpha.zip),
    ).toBe(true);
  });

  it("keeps nothing NOAA served that isn't the pinned file, and warns with the command to retry", async () => {
    const other = new Map(served);
    other.set(
      `${TIDAL_ORIGIN}Alpha01_8301.zip`,
      Buffer.from(alpha.zip.map((b, i) => (i === 40 ? b ^ 1 : b))),
    );
    const wrong = (async (url: string | URL | Request) =>
      new Response(new Uint8Array(other.get(String(url))!))) as typeof fetch;
    const step = await run([TIDAL_FLAG], { fetch: wrong });
    expect(step.state).toBe("failed");
    expect(step).toHaveProperty("warning");
    const { warning } = step as { warning: string };
    expect(warning).toMatch(/Alpha01_8301\.zip: SHA-256 mismatch/);
    expect(warning).toContain(`\`${TIDAL_COMMAND}\``);
    expect(tidalStored(store)).toEqual([]);
    expect(
      readdirSync(store).filter(
        (f) => f.endsWith(".zip") || f.endsWith(".partial"),
      ),
    ).toEqual([]);
  });

  it("warns, and keeps the regions it had, when a later one fails", async () => {
    const broken = new Map(served);
    broken.delete(`${TIDAL_ORIGIN}Beta01_8301.zip`);
    const partial = (async (url: string | URL | Request) => {
      const body = broken.get(String(url));
      return body === undefined
        ? new Response("gone", { status: 404 })
        : new Response(new Uint8Array(body));
    }) as typeof fetch;
    const step = await run([TIDAL_FLAG], { fetch: partial });
    expect(step.state).toBe("failed");
    expect((step as { warning: string }).warning).toMatch(
      /Beta01_8301\.zip: HTTP 404/,
    );
    expect(tidalStored(store)).toEqual(["Alpha01_8301"]);
  });

  it("warns, never throws, for a region that isn't pinned", async () => {
    const step = await run([`${TIDAL_FLAG}=Nowhere01_8301`]);
    expect(step.state).toBe("failed");
    expect((step as { warning: string }).warning).toMatch(
      /isn't a pinned VDatum region/,
    );
    expect(fetched).toEqual([]);
  });
});

describe("loadTidalSurfaces", () => {
  let store: string;
  beforeEach(async () => {
    store = join(mkdtempSync(join(tmpdir(), "tidal-")), "tidal");
    await ensureTidalData({
      argv: [TIDAL_FLAG],
      store,
      regions,
      fetch: (async (url: string | URL | Request) =>
        new Response(new Uint8Array(served.get(String(url))!))) as typeof fetch,
      log: () => {},
    });
  });
  afterEach(() => {
    rmSync(join(store, ".."), { recursive: true, force: true });
  });
  const load = (options: object = {}) =>
    loadTidalSurfaces({ directory: store, registry: regions, ...options });

  it("reads the stored zips into surfaces, with NOAA's uncertainty in meters", () => {
    const surfaces = load();
    expect(surfaces.regions.map((r) => r.name)).toEqual([
      "Alpha01_8301",
      "Beta01_8301",
    ]);
    expect(surfaces.at(-73.5, 40.5, "MLLW")).toMatchObject({
      region: "Alpha01_8301",
      sigma: 0.09,
    });
    expect(surfaces.at(-73.5, 40.5, "MLLW")!.offset).toBeCloseTo(0.9, 6);
    expect(surfaces.at(-89.5, 30.5, "MHW")).toMatchObject({
      region: "Beta01_8301",
      sigma: 0.12,
    });
    expect(surfaces.at(-89.5, 30.5, "MHW")!.offset).toBeCloseTo(0.2 - 0.4, 6);
  });

  it("reads only what is asked: an area, and the datums", () => {
    const inAlpha = load({
      areaOfInterest: { west: -73.8, south: 40.2, east: -73.2, north: 40.8 },
    });
    expect(inAlpha.regions.map((r) => r.name)).toEqual(["Alpha01_8301"]);
    const oneDatum = load({ datums: ["MLLW"] });
    expect(Object.keys(oneDatum.regions[0]!.datums)).toEqual(["MLLW"]);
    expect(oneDatum.at(-73.5, 40.5, "MHW")).toBeUndefined();
    expect(
      load({ regions: ["Beta01_8301"] }).regions.map((r) => r.name),
    ).toEqual(["Beta01_8301"]);
    expect(() =>
      load({ areaOfInterest: { west: 0, south: 0, east: 1, north: 1 } }),
    ).toThrow(/none of the stored VDatum regions meets the area of interest/);
  });

  it("says the surfaces are unavailable and to run setup with its flag when the store has none", () => {
    const empty = join(store, "..", "empty");
    expect(() => loadTidalSurfaces({ directory: empty })).toThrow(
      /unavailable, run setup with its flag \(`npm run setup -- --tidal`\)/,
    );
  });

  it("refuses a zip that no longer matches its pin", () => {
    writeFileSync(join(store, "Alpha01_8301.zip"), "changed");
    expect(() => load()).toThrow(/Alpha01_8301\.zip .* doesn't match its pin/);
  });

  it("names the grid a zip lacks", () => {
    const lacking = regionZip(
      "Gamma01_8301",
      extent,
      { tss: () => 0.1, mllw: () => -0.8, mhw: () => 0.6 },
      9,
      ["_mhw.gtx"],
    );
    writeFileSync(join(store, "Gamma01_8301.zip"), lacking.zip);
    writeFileSync(
      join(store, "tidal.json"),
      JSON.stringify({
        format: 1,
        regions: ["Alpha01_8301", "Beta01_8301", "Gamma01_8301"],
      }),
    );
    const registry = [...regions, lacking.pin];
    expect(() =>
      load({ registry, regions: ["Gamma01_8301"], datums: ["MHW"] }),
    ).toThrow(
      /Gamma01_8301\.zip: zip: no member Gamma01_8301\/Gamma01_8301_mhw\.gtx/,
    );
    // The datums it has still load.
    expect(
      load({ registry, regions: ["Gamma01_8301"], datums: ["MLLW"] }).regions,
    ).toHaveLength(1);
  });

  it("asks for an area or the regions rather than read more than a few stored ones whole", () => {
    const more = Array.from({ length: TIDAL_UNSCOPED_REGIONS + 1 }, (_, i) =>
      regionZip(
        `Many${i}_8301`,
        { ...extent, south: 20 + i },
        { tss: () => 0.1, mllw: () => -0.8, mhw: () => 0.6 },
      ),
    );
    for (const { zip, pin } of more) {
      writeFileSync(join(store, `${pin.name}.zip`), zip);
    }
    writeFileSync(
      join(store, "tidal.json"),
      JSON.stringify({ format: 1, regions: more.map(({ pin }) => pin.name) }),
    );
    const registry = more.map(({ pin }) => pin);
    expect(() => load({ registry })).toThrow(
      /5 VDatum regions are stored, .*all fifty, about 7\.6 GB\)\. Pass areaOfInterest or regions/,
    );
    expect(load({ registry, regions: ["Many0_8301"] }).regions).toHaveLength(1);
    expect(
      load({
        registry,
        areaOfInterest: { west: -73.8, south: 21.2, east: -73.2, north: 21.8 },
      }).regions.map((r) => r.name),
    ).toEqual(["Many1_8301"]);
  });
});
