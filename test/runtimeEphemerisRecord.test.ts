// 2.0's @cesium/frames against cesium-runtime's ephemeris vector record
// (CS-1928: the DAF, SPK and PCK readers ported into the runtime's frames
// crate, where the reference-frame graph moves under the owner's answer to
// CS-1924).
//
// The frames crate writes `cesium-runtime/crates/frames/vectors/
// ephemeris.txt` (its `src/ephemeris/record.rs` says what each line holds):
// two kernels it builds by hand from seeded coefficients (an SPK with type-2
// segments for the Sun, the Earth-Moon barycenter and the Moon and one each
// of types 8, 9, 12 and 13, and a PCK for the Moon's principal axes), what
// its readers make of them and of hostile variants, and evaluations at fixed
// instants. They hold no ephemeris data. This test reads the record as test
// data (no Rust is needed to run it) and checks 2.0's readers where 2.0 has
// the same reader, failing by line:
//
// - `readSpk` and `readDaf` read the same segments with the same summaries,
//   trailers and expanded epochs, bit for bit.
// - Each hostile variant 2.0 refuses too is refused by 2.0, with the
//   message for the same check. Where only the runtime refuses (its stated
//   limits and stricter checks), 2.0 reads the variant: the test says so,
//   so a change on either side shows.
// - `chebyshev` gives the record's outputs bit for bit: both sides use only
//   + - * / and floor, in the same order.
// - `Ephemeris`, built from packs `writePack` cuts from the same segments
//   (as setup cuts them from NAIF's kernels), gives the record's Sun,
//   barycenter, Earth, Moon and Euler angles bit for bit, and refuses the
//   same instants. The Moon's principal-axis and mean-Earth matrices and
//   `MOON_PA_TO_ME` take sines and cosines, which the runtime takes from
//   pxfm and 2.0 from JavaScript's `Math`: each entry agrees within 2⁻⁵⁰
//   (fitted: eight times the largest difference measured on Node 24 (V8) on
//   2026-12-05, 2⁻⁵³, at 30 of the 1,566 matrix entries; `MOON_PA_TO_ME`
//   agreed bit for bit). V8's trig is its own software, so the result
//   doesn't vary run to run, but a Node or V8 upgrade that changes it could
//   fail this test deterministically.
//
// The record is a sample: agreement here is agreement at these inputs, not a
// property of every input, and says nothing of accuracy, which
// `test/data/ephemeris.test.ts` and `test/data/runtimeEphemeris.test.ts`
// check against SPICE and jplephem.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  Ephemeris,
  MOON_PA_TO_ME,
} from "../packages/frames/src/ephemeris/Ephemeris.ts";
import { chebyshev } from "../packages/frames/src/ephemeris/chebyshev.ts";
import { writePack } from "../packages/frames/src/ephemeris/pack.ts";
import {
  readDaf,
  readSpk,
  type StateSegment,
  type Type2Segment,
} from "../packages/frames/src/ephemeris/spk.ts";
import type { Instant } from "../packages/time/src/Instant.ts";

const RECORD = resolve(
  import.meta.dirname,
  "..",
  "cesium-runtime/crates/frames/vectors/ephemeris.txt",
);

const view = new DataView(new ArrayBuffer(8));

function fromHex(hex: string): number {
  view.setBigUint64(0, BigInt(`0x${hex}`));
  return view.getFloat64(0);
}

function toHex(x: number): string {
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
}

function bytesFromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  }
  return out;
}

/** Bit for bit, except that a NaN matches any NaN. */
function same(got: number, want: number): boolean {
  return (
    (Number.isNaN(got) && Number.isNaN(want)) || toHex(got) === toHex(want)
  );
}

/** The bound for a matrix entry that takes sines and cosines; see the header. */
const MATRIX_BOUND = 2 ** -50;

interface Line {
  readonly at: number;
  readonly text: string;
  readonly words: readonly string[];
}

const lines: Line[] = readFileSync(RECORD, "utf8")
  .split("\n")
  .map((text, i) => ({ at: i + 1, text, words: text.split(" ") }))
  .filter((l) => l.text !== "" && !l.text.startsWith("#"));
const of = (kind: string): Line[] => lines.filter((l) => l.words[0] === kind);

/** The record's two kernels, each in its own `ArrayBuffer`. */
const kernels: ArrayBuffer[] = of("daf").map((l) => {
  const k = l.words[1]!;
  const out = new Uint8Array(Number(l.words[3]));
  for (const h of of("hex").filter((h) => h.words[1] === k)) {
    out.set(bytesFromHex(h.words[3]!), Number(h.words[2]));
  }
  return out.buffer;
});

/** Read kernel `k` with the reader 2.0 uses for it, touching every type-2 segment's records. */
function read(
  bytes: ArrayBuffer,
  reader: string,
): (Type2Segment | StateSegment)[] {
  const { segments } = reader === "spk" ? readSpk(bytes) : readDaf(bytes);
  for (const s of segments) {
    if (s.type === 2) {
      s.coefficients(); // 2.0 checks the records' range when they are first used.
    }
  }
  return segments;
}

/** 2.0's message for each refusal the two sides share. */
const MESSAGES: Readonly<Record<string, RegExp>> = {
  short: /DAF: file is shorter than its file record/,
  unknown_id: /DAF: unrecognized file id/,
  not_little_endian: /DAF: only little-endian/,
  bad_summary_format: /DAF: bad summary format/,
  corrupt_chain: /DAF: corrupt summary record chain/,
  corrupt_summary_record: /DAF: corrupt summary record$/,
  data_outside_file: /DAF: segment data lies outside the file/,
  wrong_summary_size: /summaries must have ND=2/,
  not_spk: /SPK: not an SPK file/,
  unsupported_type: /segment type \d+ is not supported/,
  type2_too_short: /type-2 segment is too short for its trailer/,
  type2_interval: /type-2 segment intervalLength must be positive/,
  type2_trailer: /type-2 segment trailer is inconsistent/,
  state_address_range: /segment has a bad address range/,
  state_trailer: /type-(8|9|12|13) segment trailer is inconsistent/,
  state_window: /segment window of \d+ states exceeds/,
  state_step: /segment step must be positive/,
  state_epochs: /segment epochs must strictly increase/,
  state_times: /has a non-finite summary time/,
};

function patched(bytes: ArrayBuffer, patches: readonly string[]): ArrayBuffer {
  let out = new Uint8Array(bytes.slice(0));
  for (const patch of patches) {
    const [what, a, b] = patch.split(":");
    if (what === "cut") {
      out = out.slice(0, Number(a));
    } else {
      const data = bytesFromHex(b!);
      for (let k = 0; k < data.length && Number(a) + k < out.length; k++) {
        out[Number(a) + k] = data[k]!;
      }
    }
  }
  return out.buffer;
}

describe("2.0's DAF, SPK and PCK readers against the runtime's record", () => {
  it("holds both kernels and every line kind", () => {
    expect(kernels).toHaveLength(2);
    for (const kind of ["segment", "states", "case", "cheb", "eph"]) {
      expect(of(kind).length, kind).toBeGreaterThan(0);
    }
  });

  it("reads the same type-2 segments, bit for bit", () => {
    const problems: string[] = [];
    for (const l of of("segment")) {
      const [
        ,
        k,
        index,
        ,
        target,
        center,
        frame,
        start,
        end,
        init,
        interval,
        size,
        count,
      ] = l.words;
      const segments = read(kernels[Number(k)]!, k === "0" ? "spk" : "daf");
      const s = segments[Number(index)];
      if (s?.type !== 2) {
        problems.push(`line ${l.at}: 2.0 has no type-2 segment ${index}`);
        continue;
      }
      const got = [s.target, s.center, s.frame, s.recordSize, s.count];
      const want = [target, center, frame, size, count].map(Number);
      const doubles = [s.start, s.end, s.init, s.intervalLength];
      const wanted = [start, end, init, interval].map((h) => fromHex(h!));
      if (
        got.some((g, i) => g !== want[i]) ||
        doubles.some((d, i) => !same(d, wanted[i]!))
      ) {
        problems.push(`line ${l.at}: 2.0 reads ${JSON.stringify(s)}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("reads the same discrete-state segments, epochs bit for bit", () => {
    const problems: string[] = [];
    const segments = read(kernels[0]!, "spk");
    for (const l of of("states")) {
      const [
        ,
        ,
        index,
        type,
        target,
        center,
        frame,
        start,
        end,
        window,
        method,
        count,
        ...epochs
      ] = l.words;
      const s = segments[Number(index)];
      if (s === undefined || s.type === 2) {
        problems.push(`line ${l.at}: 2.0 has no state segment ${index}`);
        continue;
      }
      const ok =
        s.type === Number(type) &&
        s.target === Number(target) &&
        s.center === Number(center) &&
        s.frame === Number(frame) &&
        same(s.start, fromHex(start!)) &&
        same(s.end, fromHex(end!)) &&
        s.windowSize === Number(window) &&
        s.method === method &&
        s.epochs.length === Number(count) &&
        s.states.length === 6 * Number(count) &&
        epochs.every((e, i) => same(s.epochs[i]!, fromHex(e)));
      if (!ok) {
        problems.push(`line ${l.at}: 2.0 reads segment ${index} otherwise`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("refuses each hostile variant the runtime refuses for the same reason", () => {
    const problems: string[] = [];
    for (const l of of("case")) {
      const [, name, k, reader, outcome, shared, ...patches] = l.words;
      const bytes = patched(kernels[Number(k)]!, patches);
      let error: unknown;
      try {
        read(bytes, reader!);
      } catch (e) {
        error = e;
      }
      const message = error instanceof Error ? error.message : undefined;
      if (outcome === "accepted" || shared === "runtime") {
        // The runtime's own limits and stricter checks: 2.0 reads these.
        if (error !== undefined) {
          problems.push(
            `line ${l.at} (${name}): 2.0 refuses: ${String(message)}`,
          );
        }
        continue;
      }
      const expected = MESSAGES[outcome!];
      if (expected === undefined) {
        problems.push(
          `line ${l.at} (${name}): no message known for ${outcome}`,
        );
      } else if (message === undefined || !expected.test(message)) {
        problems.push(
          `line ${l.at} (${name}): the runtime refuses ${outcome}, 2.0 ${message === undefined ? "reads it" : `says "${message}"`}`,
        );
      }
    }
    expect(problems).toEqual([]);
  });

  it("evaluates each segment's Chebyshev records bit for bit", () => {
    const problems: string[] = [];
    const out = new Float64Array(6);
    for (const l of of("cheb")) {
      const [, k, index, t, ...want] = l.words;
      const s = read(kernels[Number(k)]!, k === "0" ? "spk" : "daf")[
        Number(index)
      ] as Type2Segment;
      chebyshev(
        s.coefficients(),
        s.recordSize,
        s.init,
        s.intervalLength,
        fromHex(t!),
        out,
      );
      want.forEach((w, i) => {
        if (!same(out[i]!, fromHex(w))) {
          problems.push(
            `line ${l.at}: output ${i} is ${toHex(out[i]!)} in 2.0`,
          );
        }
      });
    }
    expect(problems).toEqual([]);
  });
});

describe("2.0's Ephemeris against the runtime's record", () => {
  const pack = (
    segments: { segment: Type2Segment; name: string }[],
    frame: "ICRF" | "MOON_PA",
    kind: "position" | "euler",
  ) =>
    writePack(
      {
        format: "cesium-chebyshev-pack/1",
        source: "the runtime's record",
        sourceSha256: "",
        span: ["", ""],
        derivedFrom: "hand-built: no ephemeris data",
      },
      segments.map(({ segment, name }) => ({
        segment,
        name,
        frame,
        kind,
        start: segment.start,
        end: segment.end,
      })),
    );
  const planets = read(kernels[0]!, "spk").filter(
    (s): s is Type2Segment => s.type === 2,
  );
  const find = (target: number) => planets.find((s) => s.target === target)!;
  const moonPa = read(kernels[1]!, "daf")[0] as Type2Segment;
  const toBuffer = (b: Uint8Array): ArrayBuffer => b.slice().buffer;
  const eph = Ephemeris.fromPacks(
    toBuffer(
      pack(
        [
          { segment: find(10), name: "sun" },
          { segment: find(3), name: "emb" },
          { segment: find(301), name: "moon" },
        ],
        "ICRF",
        "position",
      ),
    ),
    toBuffer(pack([{ segment: moonPa, name: "moonPa" }], "MOON_PA", "euler")),
  );
  /** An `Instant` with exactly the record's TDB. */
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
  const MATRICES = new Set(["pa", "me"]);

  it("answers and refuses as the runtime does, positions and angles bit for bit", () => {
    const problems: string[] = [];
    for (const l of of("eph")) {
      const [, name, t, ...want] = l.words;
      let got: ArrayLike<number> | undefined;
      try {
        got = run[name!]!(at(fromHex(t!)));
      } catch {
        got = undefined;
      }
      if (want[0] === "refused" || got === undefined) {
        if ((want[0] === "refused") !== (got === undefined)) {
          problems.push(
            `line ${l.at}: 2.0 ${got === undefined ? "refuses" : "answers"}`,
          );
        }
        continue;
      }
      for (const [i, w] of want.entries()) {
        const expected = fromHex(w);
        if (MATRICES.has(name!)) {
          const d = Math.abs(got[i]! - expected);
          if (!(d <= MATRIX_BOUND)) {
            problems.push(`line ${l.at}: entry ${i} differs by ${d}`);
          }
        } else if (!same(got[i]!, expected)) {
          problems.push(
            `line ${l.at}: output ${i} is ${toHex(got[i]!)} in 2.0`,
          );
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("MOON_PA_TO_ME agrees within the matrices' bound", () => {
    const want = of("pa_to_me")[0]!.words.slice(1).map(fromHex);
    expect(want).toHaveLength(9);
    want.forEach((w, i) => {
      expect(Math.abs(MOON_PA_TO_ME[i]! - w)).toBeLessThanOrEqual(MATRIX_BOUND);
    });
  });
});
