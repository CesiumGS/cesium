// The frame catalog over the frames store `npm run setup` fills, served by a
// stubbed `fetch` from the store's directory. `npm run test:data` runs it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { framesDataDirectory } from "../../scripts/frameData.mjs";
import {
  ANALYTIC_ACCURACY,
  MEEUS_MOON_METERS,
  MEEUS_MOON_RADIANS,
} from "../../packages/frames/src/analytic.ts";
import {
  createFrameCatalog,
  type CatalogFrameName,
  type FrameCatalog,
} from "../../packages/frames/src/catalog.ts";
import { frameTransform } from "../../packages/frames/src/Frame.ts";
import { createFrames, type Frames } from "../../packages/frames/src/frames.ts";
import {
  loadFrameData,
  type FrameData,
} from "../../packages/frames/src/ephemeris/loadFrameData.ts";
import { icrfToFixed } from "../../packages/time/src/celestial.ts";
import { toParentMatrix } from "../../packages/frames/src/matrix.ts";
import {
  c2ixys,
  c2tcio,
  era00,
  pom00,
  sp00,
} from "../../packages/frames/src/time/erfa/rotation.ts";
import { s06 } from "../../packages/frames/src/time/erfa/s06.ts";
import { xy06 } from "../../packages/frames/src/time/erfa/xy06.ts";
import type { EopSample } from "../../packages/frames/src/time/eop.ts";
import { Instant } from "../../packages/time/src/Instant.ts";

const BASE = "/frames-data/";
const dir = framesDataDirectory();

let data: FrameData;
let reference: Frames;
let catalog: FrameCatalog;
let precise: Frames;

beforeAll(async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const b = readFileSync(
        join(dir, decodeURIComponent(input.slice(BASE.length))),
      );
      return new Response(b);
    }),
  );
  data = await loadFrameData(BASE);
  reference = createFrames(data);
  catalog = createFrameCatalog({ data: BASE });
  precise = await catalog.tree();
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const KEYS: Record<CatalogFrameName, keyof Frames> = {
  ICRF: "icrf",
  HCRS: "hcrs",
  GCRF: "gcrf",
  EARTH_ICRF: "earthIcrf",
  EME2000: "eme2000",
  MOON_ICRF: "moonIcrf",
  ITRF: "itrf",
  MOON_ME: "moonMe",
  MOON_PA: "moonPa",
};

/** The rotation angle between two Mat4s' linear parts (column-major), radians. */
function angleBetween(a: ArrayLike<number>, b: ArrayLike<number>): number {
  // trace(Aᵀ B) over the 3 × 3 parts (column-major, stride 4).
  let trace = 0;
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 3; row++) {
      trace += a[col * 4 + row]! * b[col * 4 + row]!;
    }
  }
  return Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2)));
}

const DAY_MS = 86_400_000;

/** The rotation angle between two row-major 3 × 3 rotations, radians. */
function rowAngle(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let trace = 0;
  for (let i = 0; i < 9; i++) {
    trace += a[i]! * b[i]!;
  }
  return Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2)));
}

const NO_EOP: EopSample = {
  ut1MinusUtc: 0,
  ut1MinusTai: 0,
  xp: 0,
  yp: 0,
  dX: 0,
  dY: 0,
  predicted: false,
  degraded: false,
};
const fixed = new Float64Array(9);
const model = new Float64Array(9);
const terrestrial = new Float64Array(9);

/** Seconds past J2000 as a two-part JD: J2000 plus whole days, then the rest. */
function splitJd(seconds: number): [number, number] {
  const days = Math.floor(seconds / 86_400);
  return [2_451_545.0 + days, (seconds - days * 86_400) / 86_400];
}

/** The CIP's X and Y and the CIO locator s at `instant`, from the series. */
function seriesAt(instant: Instant): [number, number, number] {
  const [tt1, tt2] = splitJd(instant.tt);
  const [x, y] = xy06(tt1, tt2);
  return [x, y, s06(tt1, tt2, x, y)];
}

/**
 * GCRS to ITRS (row-major 3 × 3) by IAU 2006/2000A, as ERFA's
 * `c2tcio(c2ixys(X + dX, Y + dY, s), era, pom00(xp, yp, s'))`, from X, Y
 * and s given (`seriesAt`), so one evaluation of the series serves both of
 * a day's references.
 */
function iau2006(
  instant: Instant,
  [x, y, s]: readonly [number, number, number],
  eop: EopSample,
  out: Float64Array,
): Float64Array {
  const [tt1, tt2] = splitJd(instant.tt);
  const [ut11, ut12] = splitJd(instant.tai() + eop.ut1MinusTai);
  return c2tcio(
    c2ixys(x + eop.dX, y + eop.dY, s),
    era00(ut11, ut12),
    pom00(eop.xp, eop.yp, sp00(tt1, tt2)),
    out,
  );
}

/** The largest difference between two matrices' entries. */
function maxEntryDiff(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let most = 0;
  for (let i = 0; i < a.length; i++) {
    most = Math.max(most, Math.abs(a[i]! - b[i]!));
  }
  return most;
}

describe("the frame catalog over the store", () => {
  it("runs every reference frame at precise, the catalog's own frames", () => {
    for (const name of catalog.names) {
      expect(catalog.precisionOf(name)).toBe("precise");
      expect(precise[KEYS[name]]).toBe(catalog.get(name));
    }
    expect(precise.data.leapSeconds.expires).toBe(data.leapSeconds.expires);
  });

  it("agrees with createFrames to the bit at 20 instants inside the span", () => {
    const first = Math.max(Date.UTC(2000, 0, 2), data.eop.first);
    const last = Math.min(Date.UTC(2049, 11, 30), data.eop.last);
    for (let k = 0; k < 20; k++) {
      const ms = Math.round(first + ((last - first) * (k + 0.5)) / 20);
      const instant = Instant.fromUtc(ms, data.leapSeconds);
      for (const name of catalog.names) {
        const key = KEYS[name];
        const ours = frameTransform(
          precise[key] as Frames["icrf"],
          precise.icrf,
          instant,
        );
        const theirs = frameTransform(
          reference[key] as Frames["icrf"],
          reference.icrf,
          instant,
        );
        expect(ours, `${name} at ${new Date(ms).toISOString()}`).toEqual(
          theirs,
        );
      }
      expect(precise.itrf.accuracy(instant)).toEqual(
        reference.itrf.accuracy(instant),
      );
    }
  });

  it("composes the IAU 2006/2000A reference as the precise ITRF edge does, at 20 instants", () => {
    // The daily test below composes its own reference from one evaluation
    // of the series per day; here it agrees with the precise tree's edge,
    // which interpolates the series on a 60 s grid (under 1 µas).
    const first = Math.max(Date.UTC(2000, 0, 2), data.eop.first);
    const last = Math.min(Date.UTC(2049, 11, 30), data.eop.lastObserved);
    const edge = new Float64Array(16);
    const ours = new Float64Array(16);
    for (let k = 0; k < 20; k++) {
      const ms = Math.round(first + ((last - first) * (k + 0.5)) / 20);
      const instant = Instant.fromUtc(ms, data.leapSeconds);
      frameTransform(catalog.get("ITRF"), catalog.get("GCRF"), instant, edge);
      const eop = data.eop.atInstant(instant, data.leapSeconds);
      toParentMatrix(
        iau2006(instant, seriesAt(instant), eop, terrestrial),
        undefined,
        ours,
      );
      expect(maxEntryDiff(ours, edge), new Date(ms).toISOString()).toBeLessThan(
        1e-11,
      );
    }
  });

  it("states each analytic stand-in's accuracy truly over 2000 to 2050 (daily)", () => {
    // The stand-ins, in a catalog of their own, against the precise tree
    // (DE440's positions, the Moon's libration) and IAU 2006/2000A with
    // the store's EOP, composed from one evaluation of its series a day.
    const analytic = createFrameCatalog({ data: BASE });
    const worst: Record<string, number> = {};
    const note = (name: string, value: number) => {
      worst[name] = Math.max(worst[name] ?? 0, value);
    };
    const apart = (a: ArrayLike<number>, b: ArrayLike<number>) =>
      Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
    const minus = (a: ArrayLike<number>, b: ArrayLike<number>) => [
      a[0]! - b[0]!,
      a[1]! - b[1]!,
      a[2]! - b[2]!,
    ];
    const ORIGINS = ["HCRS", "GCRF", "EARTH_ICRF", "MOON_ICRF"] as const;
    type Origins = Record<(typeof ORIGINS)[number], number[]>;
    const m = new Float64Array(16);
    /** Each origin in ICRF, once per tree and day. */
    const origins = (tree: FrameCatalog, instant: Instant): Origins => {
      const out = {} as Origins;
      for (const name of ORIGINS) {
        frameTransform(tree.get(name), tree.get("ICRF"), instant, m);
        out[name] = [m[12]!, m[13]!, m[14]!];
      }
      return out;
    };
    const start = Date.UTC(2000, 0, 2);
    const end = Date.UTC(2049, 11, 30);
    const reference = new Float64Array(16);
    for (let ms = start; ms <= end; ms += DAY_MS) {
      const instant = Instant.fromUtc(ms, data.leapSeconds);
      const a = origins(analytic, instant);
      const p = origins(catalog, instant);
      for (const name of ["HCRS", "GCRF", "EARTH_ICRF", "MOON_ICRF"] as const) {
        note(name, apart(a[name], p[name]));
      }
      // The Moon from the Earth: Meeus's ELP-2000/82 series against DE440,
      // in meters and in direction.
      const ma = minus(a.MOON_ICRF, a.EARTH_ICRF);
      const mp = minus(p.MOON_ICRF, p.EARTH_ICRF);
      note("moonFromEarth", apart(ma, mp));
      note(
        "moonDirection",
        Math.acos(
          Math.min(
            1,
            (ma[0]! * mp[0]! + ma[1]! * mp[1]! + ma[2]! * mp[2]!) /
              (Math.hypot(ma[0]!, ma[1]!, ma[2]!) *
                Math.hypot(mp[0]!, mp[1]!, mp[2]!)),
          ),
        ),
      );
      // The Sun from the Earth: Meeus against DE440.
      note(
        "sunFromEarth",
        apart(minus(a.HCRS, a.EARTH_ICRF), minus(p.HCRS, p.EARTH_ICRF)),
      );
      note(
        "MOON_ME",
        angleBetween(
          frameTransform(
            analytic.get("MOON_ME"),
            analytic.get("MOON_ICRF"),
            instant,
          ),
          frameTransform(
            catalog.get("MOON_ME"),
            catalog.get("MOON_ICRF"),
            instant,
          ),
        ),
      );
      // The analytic model alone against IAU 2006/2000A: UT1 = UTC, no
      // polar motion, no celestial pole offsets.
      const xys = seriesAt(instant);
      const dat = data.leapSeconds.taiMinusUtc(ms);
      note(
        "itrfModel",
        rowAngle(
          icrfToFixed(ms, fixed),
          iau2006(instant, xys, { ...NO_EOP, ut1MinusTai: -dat }, model),
        ),
      );
      if (ms >= data.eop.first && ms <= data.eop.lastObserved) {
        const eop = data.eop.atInstant(instant, data.leapSeconds);
        note("ut1MinusUtc", Math.abs(eop.ut1MinusUtc));
        toParentMatrix(
          iau2006(instant, xys, eop, terrestrial),
          undefined,
          reference,
        );
        note(
          "ITRF",
          angleBetween(
            frameTransform(analytic.get("ITRF"), analytic.get("GCRF"), instant),
            reference,
          ),
        );
      }
    }
    const arcsec = (rad: number) => `${((rad * 648000) / Math.PI).toFixed(2)}″`;
    const km = (m: number) => `${(m / 1000).toFixed(0)} km`;
    const within = (
      name: string,
      measured: number,
      stated: number,
      show: (v: number) => string,
    ) =>
      expect(
        measured,
        `${name}: measured ${show(measured)}, stated ${show(stated)}`,
      ).toBeLessThanOrEqual(stated);
    within(
      "MOON_ME",
      worst.MOON_ME!,
      ANALYTIC_ACCURACY.MOON_ME.radians,
      arcsec,
    );
    // Rounded up from the measured figure, not padded past the next arcsecond.
    expect(
      worst.MOON_ME!,
      `MOON_ME: measured ${arcsec(worst.MOON_ME!)}`,
    ).toBeGreaterThan(ANALYTIC_ACCURACY.MOON_ME.radians - Math.PI / 648000);
    // ITRF's bound is derived from its parts; check each part and the whole.
    within("ITRF", worst.ITRF!, ANALYTIC_ACCURACY.ITRF.radians, arcsec);
    within(
      "ITRF's model part",
      worst.itrfModel!,
      (10 * Math.PI) / 648000,
      arcsec,
    );
    expect(
      worst.ut1MinusUtc!,
      "|UT1 - UTC| over the EOP table, s",
    ).toBeLessThan(0.9);
    within("HCRS", worst.HCRS!, ANALYTIC_ACCURACY.HCRS.meters, km);
    within("GCRF", worst.GCRF!, ANALYTIC_ACCURACY.GCRF.meters, km);
    within(
      "EARTH_ICRF",
      worst.EARTH_ICRF!,
      ANALYTIC_ACCURACY.EARTH_ICRF.meters,
      km,
    );
    within(
      "MOON_ICRF",
      worst.MOON_ICRF!,
      ANALYTIC_ACCURACY.MOON_ICRF.meters,
      km,
    );
    // The parts the notes state: the Sun's offset from the barycenter (about
    // 1.5 million km), Meeus's Sun (33,000 km) and Meeus's Moon (27 km,
    // 16″) from the Earth.
    within("the barycenter's offset", worst.HCRS!, 1.5e9, km);
    within("Meeus's Sun", worst.sunFromEarth!, 3.3e7, km);
    within("Meeus's Moon", worst.moonFromEarth!, MEEUS_MOON_METERS, km);
    within(
      "Meeus's Moon's direction",
      worst.moonDirection!,
      MEEUS_MOON_RADIANS,
      arcsec,
    );
    // Rounded up from the measured figures, not padded past the next
    // kilometer and arcsecond.
    expect(worst.moonFromEarth!).toBeGreaterThan(MEEUS_MOON_METERS - 1000);
    expect(worst.moonDirection!).toBeGreaterThan(
      MEEUS_MOON_RADIANS - Math.PI / 648000,
    );
    expect(analytic.precisionOf("MOON_ME")).toBe("analytic");
  }, 120_000);
});
