// The df64 center pass's bound and self-test (CS-955), without a GPU: the
// bound is the stated accuracy, the comparison holds records to it, and the
// self-test records its answer in the device's facts (the `routeCenters`
// path is chosen from it: test/centerPassRoutes.test.ts). The GPU's own
// answers are the Lab's (`dyno lab irWgsl`, the "center pass" rows).
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  checkCenterPass,
  runCenterPass,
} from "../packages/core/src/gpu/centerPassProbe.ts";
import { probeResultsFor } from "../packages/core/src/gpu/sampleRateProbe.ts";
import {
  CENTER_PASS_BOUND_M,
  CENTER_PASS_RELATIVE,
  centerPassRun,
  centerPassSelfTest,
  compareRecords,
  EARTH_SURFACE_M,
  recordScale,
  selfTestCase,
  type CenterPassCase,
} from "../packages/core/src/transform/centerPass.ts";
import { fixParts } from "../packages/core/src/transform/centerTerm.ts";
import { compileRoute } from "../packages/core/src/transform/compile.ts";
import { installGpuGlobals } from "./fakeGpu.ts";

let c: CenterPassCase;

beforeAll(() => {
  installGpuGlobals();
  c = selfTestCase(compileRoute);
});

/**
 * `records` with each draw's F(c) moved by `delta(draw, axis)` in its output
 * units: what a pass that erred by that much would write.
 */
function moved(
  records: Float32Array,
  delta: (draw: number, axis: number, value: number) => number,
): Float32Array {
  const out = Float32Array.from(records);
  const stride = c.compiled.perDrawLayout.floats;
  const at = c.compiled.perDrawLayout.fields.out!;
  for (let i = 0; i < c.centers.length; i++) {
    const image = c.route.forward(c.centers[i]!);
    for (let a = 0; a < 3; a++) {
      fixParts(
        image[a]! + delta(i, a, image[a]!),
        out,
        i * stride + at + 4 * a,
      );
    }
  }
  return out;
}

/** A device that runs nothing and hands back `records` as the pass's output. */
function deviceReturning(records: Float32Array | Error): GPUDevice {
  const bytes = records instanceof Error ? undefined : records.buffer;
  const stub = (): unknown =>
    new Proxy(() => {}, {
      get: (_t, key) => (key === "then" ? undefined : stub()),
      apply: () => stub(),
    });
  return {
    createBuffer: (d: GPUBufferDescriptor) => ({
      size: d.size,
      destroy: () => {},
      mapAsync: () =>
        records instanceof Error
          ? Promise.reject(records)
          : Promise.resolve(undefined),
      getMappedRange: () => bytes!.slice(0, d.size),
      unmap: () => {},
    }),
    queue: { writeBuffer: () => {}, submit: () => {} },
    createShaderModule: () => stub(),
    createComputePipelineAsync: () =>
      Promise.resolve({ getBindGroupLayout: () => stub() }),
    createBindGroup: () => stub(),
    createCommandEncoder: () => stub(),
  } as unknown as GPUDevice;
}

describe("the bound", () => {
  it("is the df64 library's stated accuracy, 10⁻⁷ m at the Earth's surface", () => {
    const library = readFileSync(
      new URL("../packages/core/src/transform/df64Wgsl.ts", import.meta.url),
      "utf8",
    );
    // The header's words, across its comment's line breaks.
    const header = library.replace(/\n\/\/ /g, " ");
    expect(header).toContain("a position on the Earth to 1e-7 m");
    expect(CENTER_PASS_BOUND_M).toBe(1e-7);
    expect(CENTER_PASS_RELATIVE * EARTH_SURFACE_M).toBeCloseTo(1e-7, 20);
  });

  it("is 10⁻⁷ m on the self-test's records, which sit at the Earth's surface", () => {
    const stride = c.compiled.perDrawLayout.floats;
    for (let i = 0; i < c.centers.length; i++) {
      const allowed =
        CENTER_PASS_RELATIVE *
        recordScale(c.compiled, c.values, c.cpu, i * stride);
      expect(allowed).toBeGreaterThan(0.99e-7);
      expect(allowed).toBeLessThan(1.01e-7);
    }
  });
});

describe("compareRecords", () => {
  it("finds the CPU's records within the bound of themselves", () => {
    const r = compareRecords(c.compiled, c.values, c.cpu, c.cpu, 16);
    expect(r.worstRatio).toBe(0);
    expect(r.maxError).toBe(0);
  });

  it("passes a pass half the bound off and fails one twice the bound off", () => {
    const half = moved(c.cpu, (i, a) => (a === i % 3 ? 0.5e-7 : 0));
    const twice = moved(c.cpu, (i, a) => (i === 5 && a === 1 ? 2e-7 : 0));
    const ok = compareRecords(c.compiled, c.values, half, c.cpu, 16);
    const bad = compareRecords(c.compiled, c.values, twice, c.cpu, 16);
    expect(ok.worstRatio).toBeGreaterThan(0.45);
    expect(ok.worstRatio).toBeLessThanOrEqual(1);
    expect(bad.worstRatio).toBeGreaterThan(1.9);
    expect(Math.abs(bad.errors[5]! - 2e-7)).toBeLessThan(1e-9);
  });

  it("fails a pass that folded to float32: tenths of a meter at the Earth's surface", () => {
    const folded = moved(c.cpu, (_i, _a, v) => Math.fround(v) - v);
    const r = compareRecords(c.compiled, c.values, folded, c.cpu, 16);
    expect(r.maxError).toBeGreaterThan(0.05);
    expect(r.maxError).toBeLessThan(0.5);
    expect(r.worstRatio).toBeGreaterThan(1e5);
  });

  it("counts a record that isn't finite as the worst error", () => {
    const broken = Float32Array.from(c.cpu);
    broken[c.compiled.perDrawLayout.fields.out! + 3] = NaN;
    const r = compareRecords(c.compiled, c.values, broken, c.cpu, 16);
    expect(r.worstRatio).toBe(Infinity);
  });
});

describe("the self-test", () => {
  it("is a dynamic route at the Earth's surface with a center pass", () => {
    expect(c.compiled.dynamicParams).toEqual([
      "centerPassSelfTest.a",
      "centerPassSelfTest.e2",
    ]);
    expect(c.compiled.centerConstantsWgsl).toContain("fn centerConstants(");
    expect(c.centers).toHaveLength(16);
    // The CPU's records are the route's float64 map, to a float64 ulp or two.
    const stride = c.compiled.perDrawLayout.floats;
    const at = c.compiled.perDrawLayout.fields.out!;
    c.centers.forEach((center, i) => {
      const image = c.route.forward(center);
      for (let a = 0; a < 3; a++) {
        const o = i * stride + at + 4 * a;
        const value =
          65536 * c.cpu[o]! +
          c.cpu[o + 1]! +
          c.cpu[o + 2]! * 2 ** -24 +
          c.cpu[o + 3]!;
        expect(Math.abs(value - image[a]!)).toBeLessThan(1e-8);
      }
    });
  });

  it("runs the pass's dispatch and reads its records back", async () => {
    const out = await runCenterPass(
      deviceReturning(c.cpu),
      centerPassRun(c.compiled, c.route, c.centers, c.values),
    );
    expect(Array.from(out.subarray(0, c.cpu.length))).toEqual(
      Array.from(c.cpu),
    );
  });

  it("refuses a run whose draw count the uniforms and the buffers disagree on", async () => {
    const run = centerPassRun(c.compiled, c.route, c.centers, c.values);
    await expect(
      runCenterPass(deviceReturning(c.cpu), { ...run, draws: 8 }),
    ).rejects.toThrow(/8 draws, but the uniforms ask for 16/);
    await expect(
      runCenterPass(deviceReturning(c.cpu), {
        ...run,
        centers: run.centers.subarray(0, 8 * 15),
      }),
    ).rejects.toThrow(/the centers hold 15/);
  });

  it("hands the GPU layer plain data: structured-cloneable, with no function", () => {
    const run = centerPassRun(c.compiled, c.route, c.centers, c.values);
    expect(Object.values(run).some((v) => typeof v === "function")).toBe(false);
    expect(structuredClone(run).draws).toBe(16);
  });

  it("records a device whose pass keeps the bound, and the path takes the pass", async () => {
    const device = deviceReturning(moved(c.cpu, () => 3e-8));
    const check = await checkCenterPass(
      device,
      centerPassSelfTest(compileRoute),
    );
    expect(check.pass).toBe(true);
    expect(probeResultsFor(device).df64CenterPass).toBe(true);
    // 3 × 10⁻⁸ m, as fixParts' 2⁻²⁴ units and float32 rest hold it.
    const error = probeResultsFor(device).df64CenterPassErrorM!;
    expect(Math.abs(error - 3e-8)).toBeLessThan(1e-10);
    // Once a device: a second call shares the answer.
    expect(
      await checkCenterPass(device, centerPassSelfTest(compileRoute)),
    ).toBe(check);
  });

  it("records a device whose pass folded, and the path is the CPU's", async () => {
    const device = deviceReturning(
      moved(c.cpu, (_i, _a, v) => Math.fround(v) - v),
    );
    const check = await checkCenterPass(
      device,
      centerPassSelfTest(compileRoute),
    );
    expect(check.pass).toBe(false);
    expect(probeResultsFor(device).df64CenterPass).toBe(false);
    expect(probeResultsFor(device).df64CenterPassErrorM).toBeGreaterThan(0.05);
  });

  it("says unknown where it can't run, and the path is the CPU's", async () => {
    const device = deviceReturning(new Error("lost"));
    const check = await checkCenterPass(
      device,
      centerPassSelfTest(compileRoute),
    );
    expect(check.pass).toBe("unknown");
    expect(check.error).toBe("lost");
    expect(probeResultsFor(device).df64CenterPass).toBe("unknown");
  });
});
