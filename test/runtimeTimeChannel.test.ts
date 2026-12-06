// cesium-runtime's time side channel (CS-1804) from TypeScript, through the
// WebAssembly module's job type `cesium-runtime:time-evaluate`: a channel
// written here from the format's text (cesium-runtime/crates/time-channel/
// README.md), evaluated at a scene time, and read back as columns.
//
// The channel holds the record's satellite case (`lagrange5_orbit`), its
// availability case (`touching_and_open`) and its values over intervals,
// with one object per case, so the WebAssembly build's answers are checked
// bit for bit against the native build's record
// (`vectors/time-channel.txt`). `test/runtimeTimeChannelRecord.test.ts`
// checks that record against CesiumJS 1.x and `@cesium/time`.
//
// The job runs on Node worker threads through 2.0's `WorkerPool` and the
// content worker's decoder host, as test/runtimeSourceFramework.test.ts
// runs the source jobs: a worker imports the job types by their pinned URL,
// and the host answers only the module's own bytes (a data: URL).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker as NodeWorker } from "node:worker_threads";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";

type JobsModule =
  typeof import("../cesium-runtime/wasm/cesium_runtime_jobs.js");
type TimeValues =
  import("../cesium-runtime/wasm/cesium_runtime_jobs.js").TimeValues;

/** Resolves the package as @cesium/core does: by its name. */
const fromCore = createRequire(
  new URL("../packages/core/package.json", import.meta.url),
);
const JOBS = fromCore.resolve("@cesium/runtime-wasm/cesium_runtime_jobs.js");
const WASM_BYTES = readFileSync(
  fromCore.resolve("@cesium/runtime-wasm/cesium_runtime.wasm"),
);
const WASM_DATA_URL = `data:application/wasm;base64,${WASM_BYTES.toString("base64")}`;
// The decoder host the styling runtime's and the source framework's tests use.
const THREAD = new URL("./fixtures/sources/runtimeThread.mjs", import.meta.url);
const RECORD = readFileSync(
  resolve(
    import.meta.dirname,
    "..",
    "cesium-runtime/crates/time-channel/vectors/time-channel.txt",
  ),
  "utf8",
);

/** A pool of Node threads running the content worker's decoder host. */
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

let jobs: JobsModule;
let pool: WorkerPool;
let evaluate: (channel: Uint8Array, tt: number) => Promise<TimeValues>;
beforeAll(async () => {
  jobs = (await import(pathToFileURL(JOBS).href)) as JobsModule;
  pool = threadPool(1);
  pool.loadDecoder(
    jobs.TIME_EVALUATE_JOB,
    jobs.jobTypesUrl(
      pathToFileURL(JOBS),
      WASM_DATA_URL,
      jobs.TIME_EVALUATE_JOB,
    ),
  );
  evaluate = (channel, tt) =>
    pool.submit<TimeValues>({
      type: jobs.TIME_EVALUATE_JOB,
      payload: { channel, tt },
      transfer: () => [],
    }).promise;
});
afterAll(() => pool?.destroy());

// --- The record --------------------------------------------------------------

const view = new DataView(new ArrayBuffer(8));
function fromHex(hex: string): number {
  view.setBigUint64(0, BigInt(`0x${hex}`));
  return view.getFloat64(0);
}
function toHex(x: number): string {
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
}

/** The record's lines from `heading` to the next case. */
function caseLines(heading: string): string[][] {
  const lines = RECORD.split("\n");
  const start = lines.findIndex(
    (l) => l.startsWith(`${heading} `) || l === heading,
  );
  if (start < 0) {
    throw new Error(`time-channel.txt has no ${heading}`);
  }
  const out: string[][] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^(sampled|intervals|segments) /.test(line) || line === "") {
      break;
    }
    out.push(line.split(" "));
  }
  return [lines[start]!.split(" "), ...out];
}

// --- A channel, written from the format's text -------------------------------

interface IntervalIn {
  start: number;
  stop: number;
  startClosed: boolean;
  stopClosed: boolean;
}
type ValuesIn =
  | { constant: number[] }
  | {
      times: number[];
      values: number[];
      derivatives: number;
      algorithm: number;
      degree: number;
      backward: number;
      backwardDuration: number;
      forward: number;
      forwardDuration: number;
    };
interface SegmentIn {
  interval: IntervalIn;
  frame: number;
  values: ValuesIn;
}
interface PropertyIn {
  name: string;
  kind: number;
  components: number;
  /** One row of segments per object. */
  rows: SegmentIn[][];
}

const ALWAYS: IntervalIn = {
  start: -Infinity,
  stop: Infinity,
  startClosed: true,
  stopClosed: true,
};
const NONE = 0xffffffff;

/** Packs a channel (`CRTC` 0.1) as the README lays it out. */
function writeChannel(
  availability: (IntervalIn[] | undefined)[],
  properties: PropertyIn[],
): Uint8Array {
  const strings: number[] = [];
  const objects: number[][] = [];
  const intervals: IntervalIn[] = [];
  const props: number[][] = [];
  const rows: number[][] = [];
  const segments: number[][] = [];
  const sampled: { words: number[]; durations: [number, number] }[] = [];
  const numbers: number[] = [];
  for (const a of availability) {
    if (a === undefined) {
      objects.push([NONE, 0]);
    } else {
      objects.push([intervals.length, a.length]);
      intervals.push(...a);
    }
  }
  const encoder = new TextEncoder();
  for (const p of properties) {
    const name = encoder.encode(p.name);
    props.push([
      strings.length,
      name.length,
      p.kind,
      p.components,
      rows.length,
      0,
    ]);
    strings.push(...name);
    for (const row of p.rows) {
      if (row.length === 0) {
        rows.push([NONE, 0]);
        continue;
      }
      rows.push([segments.length, row.length]);
      for (const s of row) {
        const interval = intervals.length;
        intervals.push(s.interval);
        if ("constant" in s.values) {
          segments.push([interval, s.frame, 1, numbers.length]);
          numbers.push(...s.values.constant);
        } else {
          const v = s.values;
          const times = numbers.length;
          numbers.push(...v.times);
          const values = numbers.length;
          numbers.push(...v.values);
          sampled.push({
            words: [
              times,
              v.times.length,
              values,
              v.derivatives,
              v.algorithm,
              v.degree,
              v.backward,
              v.forward,
            ],
            durations: [v.backwardDuration, v.forwardDuration],
          });
          segments.push([interval, s.frame, 2, sampled.length - 1]);
        }
      }
    }
  }
  const strides = [1, 8, 24, 24, 8, 16, 48, 8];
  const counts = [
    strings.length,
    objects.length,
    intervals.length,
    props.length,
    rows.length,
    segments.length,
    sampled.length,
    numbers.length,
  ];
  const offsets: number[] = [];
  let at = 120;
  for (let t = 0; t < 8; t++) {
    offsets.push(at);
    at += Math.ceil((counts[t]! * strides[t]!) / 8) * 8;
  }
  const out = new Uint8Array(at);
  const d = new DataView(out.buffer);
  d.setUint32(0, 0x43545243, true);
  d.setUint16(4, 0, true);
  d.setUint16(6, 1, true);
  d.setUint32(8, 120, true);
  d.setUint32(12, at, true);
  d.setUint32(16, availability.length, true);
  for (let t = 0; t < 8; t++) {
    d.setUint32(24 + 12 * t, offsets[t]!, true);
    d.setUint32(28 + 12 * t, counts[t]!, true);
    d.setUint32(32 + 12 * t, strides[t]!, true);
  }
  out.set(strings, offsets[0]);
  const words = (t: number, i: number, w: number[]) =>
    w.forEach((v, k) =>
      d.setUint32(offsets[t]! + i * strides[t]! + 4 * k, v, true),
    );
  objects.forEach((w, i) => words(1, i, w));
  intervals.forEach((v, i) => {
    const base = offsets[2]! + 24 * i;
    d.setFloat64(base, v.start, true);
    d.setFloat64(base + 8, v.stop, true);
    d.setUint32(
      base + 16,
      (v.startClosed ? 1 : 0) | (v.stopClosed ? 2 : 0),
      true,
    );
  });
  props.forEach((w, i) => words(3, i, w));
  rows.forEach((w, i) => words(4, i, w));
  segments.forEach((w, i) => words(5, i, w));
  sampled.forEach((s, i) => {
    words(6, i, s.words);
    d.setFloat64(offsets[6]! + 48 * i + 32, s.durations[0], true);
    d.setFloat64(offsets[6]! + 48 * i + 40, s.durations[1], true);
  });
  numbers.forEach((v, i) => d.setFloat64(offsets[7]! + 8 * i, v, true));
  return out;
}

const ALGORITHM: Record<string, number> = {
  linear: 1,
  lagrange: 2,
  hermite: 3,
};
const EXTRAPOLATION: Record<string, number> = {
  none: 0,
  hold: 1,
  extrapolate: 2,
};
const STATUS = [
  "value",
  "no-interval",
  "before-samples",
  "after-samples",
  "too-few-samples",
  "inertial",
  "time-not-finite",
];

const interval = (w: string[], at: number): IntervalIn => ({
  start: fromHex(w[at]!),
  stop: fromHex(w[at + 1]!),
  startClosed: w[at + 2] === "1",
  stopClosed: w[at + 3] === "1",
});

// Object 0: the satellite's samples. Object 1: the availability case.
// Object 2: the values over intervals.
const satellite = caseLines("sampled lagrange5_orbit");
const head = satellite[0]!;
const samples = satellite.filter((w) => w[0] === "sample");
const satelliteAt = satellite.filter((w) => w[0] === "at");
const availabilityCase = caseLines("intervals touching_and_open");
const segmentsCase = caseLines("segments touching_and_open");

function channel(frame: number): Uint8Array {
  const position: PropertyIn = {
    name: "position",
    kind: 1,
    components: 3,
    rows: [
      [
        {
          interval: ALWAYS,
          frame,
          values: {
            times: samples.map((w) => fromHex(w[1]!)),
            values: samples.flatMap((w) => w.slice(2).map(fromHex)),
            derivatives: Number(head[4]),
            algorithm: ALGORITHM[head[5]!]!,
            degree: Number(head[6]),
            backward: EXTRAPOLATION[head[7]!]!,
            backwardDuration: fromHex(head[8]!),
            forward: EXTRAPOLATION[head[9]!]!,
            forwardDuration: fromHex(head[10]!),
          },
        },
      ],
      [],
      [],
    ],
  };
  const scale: PropertyIn = {
    name: "billboard.scale",
    kind: 1,
    components: 1,
    rows: [
      [],
      [],
      segmentsCase
        .filter((w) => w[0] === "segment")
        .map((w) => ({
          interval: interval(w, 1),
          frame: 0,
          values: { constant: [fromHex(w[5]!)] },
        })),
    ],
  };
  const availability = availabilityCase
    .filter((w) => w[0] === "interval")
    .map((w) => interval(w, 1));
  return writeChannel([undefined, availability, undefined], [position, scale]);
}

describe("cesium-runtime's time-evaluate job", () => {
  it("evaluates a satellite's samples as the native build's record has them, bit for bit", async () => {
    const bytes = channel(1);
    for (const w of satelliteAt) {
      const t = fromHex(w[1]!);
      const out = await evaluate(bytes, t);
      expect(out.version).toBe(jobs.VERSION);
      expect(out.objects).toBe(3);
      const position = out.properties[0]!;
      expect(position.name).toBe("position");
      expect(STATUS[position.status[0]!], `at ${w[1]}`).toBe(w[2]);
      if (w[2] === "value") {
        const got = [0, 1, 2].map((c) => toHex(position.values[c]!));
        expect(got, `at ${w[1]}`).toEqual(w.slice(3));
      } else {
        expect(Number.isNaN(position.values[0])).toBe(true);
      }
      // Objects 1 and 2 have no position (a NaN time is named as such).
      const none = Number.isNaN(t) ? 6 : 1;
      expect([position.status[1], position.status[2]]).toEqual([none, none]);
    }
  });

  it("evaluates availability and values over intervals as the record has them", async () => {
    const bytes = channel(1);
    for (const w of availabilityCase.filter((l) => l[0] === "contains")) {
      const out = await evaluate(bytes, fromHex(w[1]!));
      expect(out.available[1], `at ${w[1]}`).toBe(Number(w[2]));
      expect(out.available[0]).toBe(1);
    }
    for (const w of segmentsCase.filter((l) => l[0] === "at")) {
      const out = await evaluate(bytes, fromHex(w[1]!));
      const scale = out.properties[1]!;
      expect(scale.name).toBe("billboard.scale");
      expect(STATUS[scale.status[2]!], `at ${w[1]}`).toBe(w[2]);
      if (w[2] === "value") {
        expect(toHex(scale.values[2]!)).toBe(w[3]);
      }
    }
  });

  it("refuses inertial positions by name, row by row", async () => {
    const out = await evaluate(channel(2), fromHex(samples[3]![1]!));
    expect(STATUS[out.properties[0]!.status[0]!]).toBe("inertial");
  });

  it("refuses bytes that aren't a channel with the runtime's fixed text", async () => {
    await expect(evaluate(new Uint8Array(16), 0)).rejects.toThrow(
      /cesium-runtime:time-evaluate: not a time side channel/,
    );
    const damaged = channel(1);
    new DataView(damaged.buffer).setUint16(4, 1, true);
    await expect(evaluate(damaged, 0)).rejects.toThrow(/another major version/);
  });
});
