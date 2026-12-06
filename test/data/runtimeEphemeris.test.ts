// Needs the frames data store `npm run setup` fills, and Rust's cargo with
// cesium-runtime's pinned toolchain; `npm run test:data` runs it. Without
// cargo, without the pinned toolchain, or without the workspace's crates in
// cargo's offline registry, the tests skip and their names say why: the
// test never downloads a toolchain or a crate.
//
// The frames data tests against cesium-runtime's ported readers (CS-1928).
// The runtime's frames crate reads NAIF's kernels themselves, not 2.0's
// packs: its `ephemeris_probe` example reads the store's `de440s.bsp` and
// `moon_pa_de440_200625.bpc`, writes SPK and PCK excerpts of them over the
// packs' span (the default ephemeris package's format, CS-1940 A), and
// answers from both at the instants this test sends. The test checks:
//
// - The kernels, against the same outside references and bounds as
//   `test/data/ephemeris.test.ts`: positions against jplephem within 1 mm
//   and 10⁻⁶ m/s, the Moon's Euler angles and matrices against SPICE within
//   10⁻¹², and from UTC end to end within 1 cm.
// - The excerpts, against 2.0's `Ephemeris` over the store's packs, which
//   setup cut from the same kernels: the same segments, and the same
//   answers, positions and angles bit for bit and matrix entries within the
//   bound `test/runtimeEphemerisRecord.test.ts` states (2⁻⁵⁰: the runtime
//   takes sines from pxfm, 2.0 from JavaScript's `Math`).
// - That every answer names the ephemeris it came from.
import { execFileSync, type ExecFileSyncOptions } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { Ephemeris } from "../../packages/frames/src/ephemeris/Ephemeris.ts";
import { readPack } from "../../packages/frames/src/ephemeris/pack.ts";
import { Instant } from "../../packages/time/src/Instant.ts";
import { LeapSeconds } from "../../packages/time/src/leapSeconds.ts";
import { framesDataDirectory } from "../../scripts/frameData.mjs";
import ephemerisRows from "../fixtures/frames/ephemeris.json";
import moonRows from "../fixtures/frames/moon.json";
import utcRows from "../fixtures/frames/utc.json";

const WORKSPACE = resolve(import.meta.dirname, "..", "..", "cesium-runtime");
const dir = framesDataDirectory();
const PLANETS = join(dir, "de440s.bsp");
const MOON = join(dir, "moon_pa_de440_200625.bpc");

const view = new DataView(new ArrayBuffer(8));
const fromHex = (hex: string): number => {
  view.setBigUint64(0, BigInt(`0x${hex}`));
  return view.getFloat64(0);
};
const toHex = (x: number): string => {
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
};
const same = (a: number, b: number): boolean =>
  (Number.isNaN(a) && Number.isNaN(b)) || toHex(a) === toHex(b);
const text = (hex: string): string => Buffer.from(hex, "hex").toString("utf8");

const bytes = (file: string): ArrayBuffer => {
  const b = readFileSync(join(dir, file));
  return b.buffer.slice(
    b.byteOffset,
    b.byteOffset + b.byteLength,
  ) as ArrayBuffer;
};
const planetsPack = bytes("planets-de440-2000-2050.pack");
const moonPack = bytes("moon-pa-de440-2000-2050.pack");
const eph = Ephemeris.fromPacks(planetsPack, moonPack);
const manifests = [readPack(planetsPack), readPack(moonPack)].map(
  (p) => p.manifest,
);
const sun = manifests[0]!.segments.find((s) => s.name === "sun")!;
const moonPa = manifests[1]!.segments.find((s) => s.name === "moonPa")!;

const leap = LeapSeconds.fromIers(
  readFileSync(join(dir, "Leap_Second.dat"), "utf8"),
);
const utcTdb = utcRows.map((r) => Instant.fromUtc(r.utcMs, leap).tdb());

/** The instants sent: the fixtures', from UTC, seeded ones across the packs' span, and outside it. */
const seeded: number[] = [];
let state = 0x1928;
for (let i = 0; i < 200; i++) {
  state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
  seeded.push(eph.span[0] + ((eph.span[1] - eph.span[0]) * state) / 2 ** 31);
}
const outside = [eph.span[0] - 86_400, eph.span[1] + 86_400];
const instants = [
  ...ephemerisRows.map((r) => r.tdb),
  ...moonRows.map((r) => r.tdb),
  ...utcTdb,
  ...seeded,
  ...outside,
];

/** cargo's options: in the workspace, and never installing a toolchain. */
const cargoOptions: ExecFileSyncOptions = {
  cwd: WORKSPACE,
  env: { ...process.env, RUSTUP_AUTO_INSTALL: "0" },
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
  timeout: 120_000,
};

/**
 * Why the probe can't run here, or undefined when it can: cargo is on the
 * PATH, it is the pinned toolchain's, and the workspace's crates resolve
 * from the offline registry. A failure past these (a build error, a wrong
 * answer) fails the tests instead.
 */
const unavailable = ((): string | undefined => {
  const pinned = /^channel\s*=\s*"([^"]+)"/m.exec(
    readFileSync(join(WORKSPACE, "rust-toolchain.toml"), "utf8"),
  )?.[1];
  let version: string;
  try {
    version = String(execFileSync("cargo", ["--version"], cargoOptions));
  } catch {
    return "cargo isn't on the PATH, or the pinned toolchain isn't installed";
  }
  if (pinned === undefined || !version.startsWith(`cargo ${pinned} `)) {
    return `cargo is ${version.trim()}, not the pinned toolchain's ${pinned ?? "(unknown)"}`;
  }
  try {
    execFileSync(
      "cargo",
      ["metadata", "--offline", "--locked", "--format-version", "1"],
      { ...cargoOptions, maxBuffer: 64 << 20 },
    );
  } catch {
    return "the workspace's crates aren't in cargo's offline registry (cargo fetch --locked in cesium-runtime)";
  }
  return undefined;
})();
const skip = unavailable === undefined ? "" : ` (skipped: ${unavailable})`;

/** The probe's answers: `eph` lines by source, function and instant. */
const output =
  unavailable !== undefined
    ? ""
    : execFileSync(
        "cargo",
        [
          "run",
          "--offline",
          "--locked",
          "--quiet",
          "-p",
          "cesium-frames",
          "--example",
          "ephemeris_probe",
          "--",
          PLANETS,
          MOON,
          toHex(sun.start),
          toHex(sun.end),
          toHex(moonPa.start),
          toHex(moonPa.end),
        ],
        {
          cwd: WORKSPACE,
          env: { ...process.env, RUSTUP_AUTO_INSTALL: "0" },
          input: instants.map(toHex).join("\n"),
          encoding: "utf8",
          maxBuffer: 64 << 20,
          timeout: 600_000,
          stdio: ["pipe", "pipe", "inherit"],
        },
      );
const lines = output.split("\n").map((l) => l.split(" "));
const answers = new Map<string, number[] | undefined>();
for (const [kind, source, name, t, ...values] of lines) {
  if (kind === "eph") {
    answers.set(
      `${source} ${name} ${t}`,
      values[0] === "refused" ? undefined : values.map(fromHex),
    );
  }
}
const answer = (
  source: "full" | "excerpt",
  name: string,
  tdb: number,
): number[] | undefined => {
  const key = `${source} ${name} ${toHex(tdb)}`;
  if (!answers.has(key)) {
    throw new Error(`the probe gave no answer for ${key}`);
  }
  return answers.get(key);
};

type State = number[];
const meters = (v: State): number[] => v.map((x) => x * 1000);
const add = (a: State, b: State, k = 1): number[] =>
  a.map((x, i) => (x + k * b[i]!) * 1000);
const maxDiff = (
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  from: number,
  to: number,
) => {
  let m = 0;
  for (let i = from; i < to; i++) {
    m = Math.max(m, Math.abs(a[i]! - b[i]!));
  }
  return m;
};

describe.skipIf(unavailable !== undefined)(
  `the runtime's readers on the store's kernels (jplephem and SPICE)${skip}`,
  () => {
    it.each([
      ["sun", (r: (typeof ephemerisRows)[0]) => meters(r.sun)],
      ["emb", (r: (typeof ephemerisRows)[0]) => meters(r.emb)],
      [
        "moon_from_earth",
        (r: (typeof ephemerisRows)[0]) => add(r.moonWrtEmb, r.earthWrtEmb, -1),
      ],
      ["earth", (r: (typeof ephemerisRows)[0]) => add(r.emb, r.earthWrtEmb)],
      ["moon", (r: (typeof ephemerisRows)[0]) => add(r.emb, r.moonWrtEmb)],
    ] as const)("%s within 1 mm and 1e-6 m/s", (name, expected) => {
      for (const r of ephemerisRows) {
        const got = answer("full", name, r.tdb)!;
        expect(maxDiff(got, expected(r), 0, 3)).toBeLessThan(1e-3);
        expect(maxDiff(got, expected(r), 3, 6)).toBeLessThan(1e-6);
      }
    });

    it("the Moon's Euler angles, principal axes and mean-Earth axes within 1e-12 of SPICE", () => {
      const paToMe = lines
        .find((l) => l[0] === "pa_to_me")!
        .slice(1)
        .map(fromHex);
      expect(maxDiff(paToMe, moonRows[0]!.paToMe, 0, 9)).toBeLessThan(1e-12);
      for (const r of moonRows) {
        expect(
          maxDiff(answer("full", "euler", r.tdb)!, r.euler, 0, 3),
        ).toBeLessThan(1e-12);
        expect(maxDiff(answer("full", "pa", r.tdb)!, r.pa, 0, 9)).toBeLessThan(
          1e-12,
        );
        expect(maxDiff(answer("full", "me", r.tdb)!, r.me, 0, 9)).toBeLessThan(
          1e-12,
        );
      }
    });

    it("from UTC end to end within 1 cm of jplephem at pyerfa's TDB", () => {
      let worst = 0;
      utcRows.forEach((r, i) => {
        const t = utcTdb[i]!;
        worst = Math.max(
          worst,
          maxDiff(answer("full", "sun", t)!, meters(r.sun), 0, 3),
          maxDiff(answer("full", "earth", t)!, meters(r.earth), 0, 3),
          maxDiff(
            answer("full", "moon_from_earth", t)!,
            meters(r.moonFromEarth),
            0,
            3,
          ),
        );
      });
      expect(worst).toBeLessThan(1e-2);
    });
  },
);

describe.skipIf(unavailable !== undefined)(
  `the runtime's excerpts against 2.0's packs${skip}`,
  () => {
    it("cut the same segments", () => {
      const segments = lines.filter((l) => l[0] === "segment");
      const packed = manifests.flatMap((m) => m.segments);
      expect(segments).toHaveLength(packed.length);
      segments.forEach(
        ([, target, center, start, end, init, interval, size, count], i) => {
          const p = packed[i]!;
          expect([
            Number(target),
            Number(center),
            Number(size),
            Number(count),
          ]).toEqual([p.target, p.center, p.recordSize, p.count]);
          for (const [hex, value] of [
            [start, p.start],
            [end, p.end],
            [init, p.init],
            [interval, p.intervalLength],
          ] as const) {
            expect(toHex(fromHex(hex!))).toBe(toHex(value));
          }
        },
      );
    });

    it("answer as 2.0 does: positions and angles bit for bit, matrices within 2^-50, the same refusals", () => {
      const at = (tdb: number): Instant =>
        ({ tdb: () => tdb }) as unknown as Instant;
      const run: Readonly<Record<string, (t: Instant) => ArrayLike<number>>> = {
        sun: (t) => eph.sun(t),
        emb: (t) => eph.earthMoonBarycenter(t),
        earth: (t) => eph.earth(t),
        moon: (t) => eph.moon(t),
        moon_from_earth: (t) => eph.moonFromEarth(t),
        euler: (t) => eph.moonEulerAngles(t),
        pa: (t) => eph.moonPrincipalAxes(t),
        me: (t) => eph.moonMeanEarth(t),
      };
      const problems: string[] = [];
      for (const t of instants) {
        for (const [name, f] of Object.entries(run)) {
          let want: ArrayLike<number> | undefined;
          try {
            want = f(at(t));
          } catch {
            want = undefined;
          }
          const got = answer("excerpt", name, t);
          if (got === undefined || want === undefined) {
            if ((got === undefined) !== (want === undefined)) {
              problems.push(
                `${name} at ${t}: ${got === undefined ? "the runtime" : "2.0"} refuses`,
              );
            }
            continue;
          }
          for (let i = 0; i < got.length; i++) {
            const ok =
              name === "pa" || name === "me"
                ? Math.abs(got[i]! - want[i]!) <= 2 ** -50
                : same(got[i]!, want[i]!);
            if (!ok) {
              problems.push(
                `${name} at ${t}: output ${i} ${toHex(got[i]!)}, 2.0 ${toHex(want[i]!)}`,
              );
            }
          }
        }
      }
      expect(problems).toEqual([]);
      for (const t of outside) {
        expect(answer("excerpt", "sun", t)).toBeUndefined();
      }
    });

    it("agree with the kernels they were cut from, and every answer names its ephemeris", () => {
      for (const t of seeded) {
        expect(answer("excerpt", "moon", t)).toEqual(answer("full", "moon", t));
        expect(answer("excerpt", "me", t)).toEqual(answer("full", "me", t));
      }
      const names = lines.filter((l) => l[0] === "name");
      const name = (source: string, which: string) =>
        names.find((l) => l[1] === source && l[2] === which)!;
      expect(text(name("full", "planets")[3]!)).toBe("de440s.bsp");
      expect(Number(name("full", "planets")[5])).toBe(
        readFileSync(PLANETS).length,
      );
      expect(text(name("full", "orientation")[3]!)).toBe(
        "moon_pa_de440_200625.bpc",
      );
      expect(text(name("excerpt", "planets")[3]!)).toBe(
        "excerpt of de440s.bsp",
      );
      expect(text(name("excerpt", "orientation")[4]!)).toBe(
        "EPHEMERIS PROBE EXCERPT",
      );
    });
  },
);
