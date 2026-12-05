// CS-1880's instrument: what a crossing from 2.0's TypeScript into
// cesium-runtime's WebAssembly costs, per call and per batch, for the work a
// reference-frame graph in the runtime would do each tick (place every
// anchor of a view in its render root), against today's @cesium/frames.
// `npx @cesium/dyno lab framesCrossing`, or `dyno measure start lab
// framesCrossing`; the design it serves is
// docs/design/frames-graph-in-cesium-runtime.md.
//
// Each tick places N anchors (N = 1, 16, 256, 4096), each an east-north-up
// reference frame on WGS84 at a point on the Earth, in an inertial render
// root, at the tick's scene time (a new time each tick, as a running clock
// gives). The arms:
//
// - frames: today's @cesium/frames at analytic precision, the anchors'
//   reference frames under its ITRF, carried to GCRF by `frameTransform`,
//   one call per anchor, the ITRF edge made once per instant (its cache);
// - kernel: the module's own work written in TypeScript (one rotation a
//   tick, one 4×4 product an anchor), so the crossing is told apart from
//   the work;
// - wasm per call: one call into the module per anchor, its 16 values
//   copied out to the page's array;
// - wasm batch: one call a tick for all N, copied out (and the same read in
//   place, without the copy, as a GPU upload from the module's memory would);
// - worker batch: the same batch on a worker (CS-1649's session's thread),
//   a message there and the matrices transferred back: one round trip a tick;
// - noop: an empty call, the floor of a crossing.
//
// Points: P points (1 to 65,536) carried from one anchor's reference frame
// to the inertial one, in TypeScript and through the module (copied in,
// carried, copied out).
//
// The module's work is a stand-in, the same on both sides (the Earth
// rotation angle, UT1 as UTC); the crossing, not a model of Earth
// orientation, is measured. The module and the kernel are checked to agree
// within a stated bound; the frames arm runs a different model (precession
// and nutation too) and isn't compared with them.
//
// Test support: nothing under packages/ imports it.
import { Ellipsoid } from "../packages/core/src/math/ellipsoid.ts";
import { eastNorthUpToFixedFrame } from "../packages/core/src/math/transforms.ts";
import { createFrameCatalog } from "../packages/frames/src/catalog.ts";
import { Frame, frameTransform } from "../packages/frames/src/Frame.ts";
import { Instant, LeapSeconds } from "../packages/time/src/index.ts";
import type { Harness } from "../lab/harness.ts";
import {
  CROSSING_WASM,
  instantiateCrossing,
  type Crossing,
} from "./framesCrossingWasm.ts";

/** Anchors placed a tick. */
const TICK_SIZES = [1, 16, 256, 4096] as const;
/** The most anchors a tick places. */
const MAX_ANCHORS = 4096;
/** Points carried in one call. */
const POINT_COUNTS = [1, 16, 256, 4096, 65_536] as const;
/** The most points one call carries. */
const MAX_POINTS = 65_536;
/** Timed samples an arm (after one untimed warm-up). */
const SAMPLES = 9;
/** Anchors placed a sample, at every tick size, so each sample is long enough for the page's clock. */
const ANCHORS_PER_SAMPLE = 131_072;
/** Points carried a sample. */
const POINTS_PER_SAMPLE = 524_288;
/** Empty calls a sample. */
const NOOPS_PER_SAMPLE = 4_194_304;
/** Worker round trips a sample. */
const WORKER_TICKS = 256;
/** 2026-06-01T00:00:00Z, the first tick's scene time (seconds since 1970). */
const START_SECONDS = 1_780_272_000;
const TICK = 1 / 60;
/** How far the module and its TypeScript twin may differ: rotation entries (unitless), translations (meters). */
const AGREE_ROTATION = 1e-15;
const AGREE_METERS = 1e-8;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Anchors on a grid of latitudes and longitudes, on the surface, Earth-fixed meters. */
function anchorPositions(count: number): Float64Array {
  const out = new Float64Array(count * 3);
  const e = Ellipsoid.WGS84;
  const p = new Float64Array(3);
  for (let i = 0; i < count; i++) {
    const lon = ((i * 137.508) % 360) - 180;
    const lat = ((i * 61.803) % 160) - 80;
    e.cartographicToCartesian(
      {
        longitude: (lon * Math.PI) / 180,
        latitude: (lat * Math.PI) / 180,
        height: 0,
      },
      p,
    );
    out.set(p, i * 3);
  }
  return out;
}

/** The module's rotation (crossing_wasm.rs's `rotation_at`), with JavaScript's Math. */
function rotationAt(seconds: number, out: Float64Array): Float64Array {
  const days = (seconds - 946_728_000) / 86_400;
  const turns = 0.779057273264 + 1.0027378119113546 * days;
  const theta = 2 * Math.PI * (turns - Math.floor(turns));
  const s = Math.sin(theta);
  const c = Math.cos(theta);
  out.fill(0);
  out[0] = c;
  out[1] = s;
  out[4] = -s;
  out[5] = c;
  out[10] = 1;
  out[15] = 1;
  return out;
}

/** `a · b` into `out` at `at`, 4×4 column-major, in the module's order of operations. */
function multiplyInto(
  out: Float64Array,
  at: number,
  a: Float64Array,
  b: Float64Array,
  bAt: number,
): void {
  for (let col = 0; col < 4; col++) {
    const b0 = b[bAt + col * 4]!;
    const b1 = b[bAt + col * 4 + 1]!;
    const b2 = b[bAt + col * 4 + 2]!;
    const b3 = b[bAt + col * 4 + 3]!;
    for (let row = 0; row < 4; row++) {
      out[at + col * 4 + row] =
        a[row]! * b0 + a[4 + row]! * b1 + a[8 + row]! * b2 + a[12 + row]! * b3;
    }
  }
}

/** Times `body` (which does `units` units of work) over SAMPLES samples; nanoseconds a unit, median. */
async function time(
  units: number,
  body: () => void | Promise<void>,
): Promise<{ nsPerUnit: number; spread: number }> {
  await body(); // warm-up, untimed
  const per: number[] = [];
  for (let s = 0; s < SAMPLES; s++) {
    const t0 = performance.now();
    await body();
    per.push(((performance.now() - t0) * 1e6) / units);
  }
  const m = median(per);
  return { nsPerUnit: m, spread: (Math.max(...per) - Math.min(...per)) / m };
}

interface Row {
  arm: string;
  size: number;
  /** Nanoseconds per anchor placed, per point carried, or per call (noop). */
  nsPerUnit: number;
  /** (max − min) / median over the samples. */
  spread: number;
}

async function runFramesCrossing(status: (text: string) => void) {
  const positions = anchorPositions(MAX_ANCHORS);
  const failures: string[] = [];
  const rows: Row[] = [];
  // Mutable state the timed bodies share: the scene time, and a sink so no
  // answer goes unread.
  const run = { seconds: START_SECONDS, sink: 0 };

  status("Loading the module…");
  const wasm: Crossing = await instantiateCrossing(CROSSING_WASM, positions);

  // Today's frames: each anchor a constant child of ITRF, carried to GCRF.
  const catalog = createFrameCatalog();
  const itrf = catalog.get("ITRF");
  const gcrf = catalog.get("GCRF");
  const leap = LeapSeconds.builtIn();
  const enu = new Float64Array(MAX_ANCHORS * 16);
  const frames: Frame[] = [];
  const m = new Float64Array(16);
  for (let i = 0; i < MAX_ANCHORS; i++) {
    eastNorthUpToFixedFrame(
      positions.subarray(i * 3, i * 3 + 3),
      Ellipsoid.WGS84,
      m,
    );
    enu.set(m, i * 16);
    frames.push(Frame.constant(`anchor${i}`, itrf, Float64Array.from(m)));
  }

  const out = new Float64Array(MAX_ANCHORS * 16);
  const rotation = new Float64Array(16);

  // Agreement: the module against its TypeScript twin, at one tick.
  {
    rotationAt(run.seconds, rotation);
    for (let i = 0; i < MAX_ANCHORS; i++) {
      multiplyInto(out, i * 16, rotation, enu, i * 16);
    }
    if (wasm.placeBatch(MAX_ANCHORS, run.seconds) !== 0) {
      failures.push("the module refused the agreement batch");
    }
    const view = wasm.view();
    let rot = 0;
    let meters = 0;
    for (let i = 0; i < MAX_ANCHORS * 16; i++) {
      const d = Math.abs(view[i]! - out[i]!);
      if (i % 16 >= 12) {
        meters = Math.max(meters, d);
      } else {
        rot = Math.max(rot, d);
      }
    }
    if (!(rot <= AGREE_ROTATION && meters <= AGREE_METERS)) {
      failures.push(
        `the module and its TypeScript twin differ by ${rot} in a rotation entry and ${meters} m in a translation (bounds ${AGREE_ROTATION}, ${AGREE_METERS} m)`,
      );
    }
    rows.push({
      arm: "agreement-rotation",
      size: MAX_ANCHORS,
      nsPerUnit: rot,
      spread: 0,
    });
    rows.push({
      arm: "agreement-meters",
      size: MAX_ANCHORS,
      nsPerUnit: meters,
      spread: 0,
    });
  }

  status("An empty call…");
  {
    const r = await time(NOOPS_PER_SAMPLE, () => {
      let acc = 0;
      for (let i = 0; i < NOOPS_PER_SAMPLE; i++) {
        acc += wasm.noop();
      }
      run.sink += acc;
    });
    rows.push({ arm: "noop", size: 1, ...r });
  }

  for (const n of TICK_SIZES) {
    const ticks = Math.max(1, ANCHORS_PER_SAMPLE / n);
    status(`${n} anchors a tick: today's frames…`);
    rows.push({
      arm: "frames",
      size: n,
      ...(await time(ticks * n, () => {
        for (let t = 0; t < ticks; t++) {
          run.seconds += TICK;
          const instant = Instant.fromUtc(run.seconds * 1000, leap);
          for (let i = 0; i < n; i++) {
            frameTransform(frames[i]!, gcrf, instant, m);
            out.set(m, i * 16);
          }
        }
        run.sink += out[12]!;
      })),
    });

    status(`${n} anchors a tick: the kernel in TypeScript…`);
    rows.push({
      arm: "kernel",
      size: n,
      ...(await time(ticks * n, () => {
        for (let t = 0; t < ticks; t++) {
          run.seconds += TICK;
          rotationAt(run.seconds, rotation);
          for (let i = 0; i < n; i++) {
            multiplyInto(out, i * 16, rotation, enu, i * 16);
          }
        }
        run.sink += out[12]!;
      })),
    });

    status(`${n} anchors a tick: a call each…`);
    rows.push({
      arm: "wasm-per-call",
      size: n,
      ...(await time(ticks * n, () => {
        const view = wasm.view();
        const one = view.subarray(0, 16);
        for (let t = 0; t < ticks; t++) {
          run.seconds += TICK;
          for (let i = 0; i < n; i++) {
            if (wasm.placeOne(i, run.seconds) !== 0) {
              throw new Error("the module refused an anchor");
            }
            out.set(one, i * 16);
          }
        }
        run.sink += out[12]!;
      })),
    });

    status(`${n} anchors a tick: one batch, copied out…`);
    rows.push({
      arm: "wasm-batch",
      size: n,
      ...(await time(ticks * n, () => {
        const all = wasm.view().subarray(0, n * 16);
        for (let t = 0; t < ticks; t++) {
          run.seconds += TICK;
          if (wasm.placeBatch(n, run.seconds) !== 0) {
            throw new Error("the module refused a batch");
          }
          out.set(all);
        }
        run.sink += out[12]!;
      })),
    });

    status(`${n} anchors a tick: one batch, read in place…`);
    rows.push({
      arm: "wasm-batch-in-place",
      size: n,
      ...(await time(ticks * n, () => {
        const view = wasm.view();
        let acc = 0;
        for (let t = 0; t < ticks; t++) {
          run.seconds += TICK;
          if (wasm.placeBatch(n, run.seconds) !== 0) {
            throw new Error("the module refused a batch");
          }
          acc += view[(n - 1) * 16 + 12]!;
        }
        run.sink += acc;
      })),
    });
  }

  status("A worker's round trip a tick…");
  {
    const worker = new Worker(
      new URL("./framesCrossingWorker.ts", import.meta.url),
      {
        type: "module",
      },
    );
    try {
      let pending:
        | ((data: {
            kind: string;
            message?: string;
            out?: Float64Array;
          }) => void)
        | undefined;
      worker.onmessage = (event) => {
        const settle = pending;
        pending = undefined;
        settle?.(event.data);
      };
      const ask = (message: unknown, transfer: Transferable[] = []) =>
        new Promise<{ kind: string; message?: string; out?: Float64Array }>(
          (resolve) => {
            pending = resolve;
            worker.postMessage(message, transfer);
          },
        );
      const started = await ask({
        kind: "start",
        wasm: new URL(CROSSING_WASM, location.href).href,
        anchors: positions.slice(),
      });
      if (started.kind !== "started") {
        throw new Error(started.message ?? "the worker didn't start");
      }
      for (const n of TICK_SIZES) {
        status(`${n} anchors a tick on a worker…`);
        const r = await time(WORKER_TICKS * n, async () => {
          for (let t = 0; t < WORKER_TICKS; t++) {
            run.seconds += TICK;
            const answer = await ask({
              kind: "tick",
              seconds: run.seconds,
              count: n,
            });
            if (answer.kind !== "placed" || !answer.out) {
              throw new Error(answer.message ?? "no answer");
            }
            run.sink += answer.out[12]!;
          }
        });
        rows.push({ arm: "worker-batch", size: n, ...r });
      }
    } catch (error) {
      failures.push(
        `worker: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      worker.terminate();
    }
  }

  const points = new Float64Array(MAX_POINTS * 3);
  for (let i = 0; i < points.length; i++) {
    points[i] = ((i * 7919) % 1000) - 500;
  }
  const carried = new Float64Array(points.length);
  for (const p of POINT_COUNTS) {
    const calls = Math.max(1, POINTS_PER_SAMPLE / p);
    status(`${p} points in one call: TypeScript…`);
    rows.push({
      arm: "points-kernel",
      size: p,
      ...(await time(calls * p, () => {
        for (let c = 0; c < calls; c++) {
          run.seconds += TICK;
          rotationAt(run.seconds, rotation);
          multiplyInto(m, 0, rotation, enu, 0);
          for (let i = 0; i < p * 3; i += 3) {
            const x = points[i]!;
            const y = points[i + 1]!;
            const z = points[i + 2]!;
            carried[i] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
            carried[i + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
            carried[i + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
          }
        }
        run.sink += carried[0]!;
      })),
    });
    status(`${p} points in one call: through the module…`);
    rows.push({
      arm: "points-wasm",
      size: p,
      ...(await time(calls * p, () => {
        const column = wasm.view().subarray(0, p * 3);
        const input = points.subarray(0, p * 3);
        for (let c = 0; c < calls; c++) {
          run.seconds += TICK;
          column.set(input);
          if (wasm.points(0, run.seconds, p) !== 0) {
            throw new Error("the module refused the points");
          }
          carried.set(column);
        }
        run.sink += carried[0]!;
      })),
    });
  }

  return {
    crossOriginIsolated: globalThis.crossOriginIsolated,
    samples: SAMPLES,
    rows,
    sink: Number.isFinite(run.sink),
    failures,
  };
}

type Result = Awaited<ReturnType<typeof runFramesCrossing>>;

/** The summary table, built with DOM methods (no markup from data). */
function render(table: HTMLTableElement, result: Result): void {
  const head = document.createElement("thead");
  const hr = document.createElement("tr");
  for (const label of ["Arm", "Size", "ns a unit (median)", "Spread"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    hr.append(th);
  }
  head.append(hr);
  const body = document.createElement("tbody");
  for (const row of result.rows) {
    const tr = document.createElement("tr");
    const agreement = row.arm.startsWith("agreement");
    for (const text of [
      row.arm,
      row.size.toLocaleString("en-US"),
      agreement ? row.nsPerUnit.toExponential(2) : row.nsPerUnit.toFixed(1),
      agreement ? "–" : `${(row.spread * 100).toFixed(0)}%`,
    ]) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    body.append(tr);
  }
  table.replaceChildren(head, body);
}

export const harness: Harness = {
  mount(root) {
    const title = document.createElement("h1");
    title.textContent = "Crossing into cesium-runtime: per call and per batch";
    const note = document.createElement("p");
    note.textContent = `Anchors placed in an inertial render root each tick, by today's @cesium/frames, by the same work in TypeScript, and through cesium-runtime's WebAssembly one call an anchor, one batch a tick, or a worker's round trip; then points carried through one call. Each figure is the median of ${SAMPLES} samples, in nanoseconds an anchor, a point or a call. The agreement rows give the largest difference between the module and its TypeScript twin (unitless, and meters).`;
    const statusLine = document.createElement("p");
    statusLine.className = "status";
    statusLine.setAttribute("role", "status");
    const table = document.createElement("table");
    root.append(title, note, statusLine, table);
    const status = (text: string): void => {
      statusLine.textContent = text;
    };
    return {
      run: async () => {
        const result = await runFramesCrossing(status);
        render(table, result);
        status(
          result.failures.length === 0
            ? "Done."
            : `Done, with problems: ${result.failures.join("; ")}`,
        );
        return result;
      },
    };
  },
};
