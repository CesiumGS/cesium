// The df64 center pass's self-test (CS-955): once a device, on the pass's
// first use, it runs a compiled route's center pass on a fixed case and holds
// the records against the CPU's float64 ones. Its answer goes in the device's
// facts (`DeviceFacts.probes.df64CenterPass`), and the `routeCenters` path is
// chosen from it (src/profile/paths.ts): where the pass is further off than
// its stated accuracy, the engine makes those records on the CPU, and the
// support report says so.
//
// This is GPU-layer code and imports nothing above it. What the pass runs
// (`CenterPassRun`, plain data) and how its records are judged
// (`CenterPassSelfTest.judge`, a function) come from the transform tier
// (transform/centerPass.ts `centerPassSelfTest`), which the scene hands to the
// render context's `checkRouteCenters`. The interfaces here are the seam: the
// transform side has no `gpu/` import, and its objects fit them by shape.
//
// It runs on first use rather than when the device starts: a default view has
// no curvilinear map, and the pass needs Cesium IR (lazyIr.ts), which only a
// curvilinear route loads. Until it has answered, the records are the CPU's.
//
// `runCenterPass` is also the Lab's (bench/irWgsl.ts), so the readback and the
// self-test run the same dispatch. The kernel is the compiler's: no loops,
// every index under the draw count it reads from its uniforms, which is the
// number of centers its buffers hold.
import { destroyGpu } from "./deferredDestroys.ts";
import { recordProbe } from "./sampleRateProbe.ts";

/** What one dispatch of a compiled route's center pass needs, as plain data. */
export interface CenterPassRun {
  /** The compute module (`CompiledRoute.centerConstantsWgsl`), entry point `centerConstants`, with no `centerRows`. */
  readonly code: string;
  /** Binding 0: the uniform buffer (`CompiledRoute.centerUniforms`). */
  readonly uniforms: Float32Array;
  /** Binding 1: the draw centers as hi and lo parts (`CompiledRoute.packCenters`). */
  readonly centers: Float32Array;
  /** How many draws `centers` holds. */
  readonly draws: number;
  /** Floats in one draw's record (`CompiledRoute.perDrawLayout.floats`). */
  readonly recordFloats: number;
}

/** What judging a pass's records found. */
export interface CenterPassVerdict {
  /** The records keep the stated bound. */
  readonly within: boolean;
  /** The largest error, in meters at the Earth's surface. */
  readonly maxErrorM: number;
  /** The largest error over what the bound allows it. */
  readonly worstRatio: number;
}

/** A fixed case for the self-test: the pass to run, and how to judge what it wrote. */
export interface CenterPassSelfTest<
  V extends CenterPassVerdict = CenterPassVerdict,
> {
  readonly run: CenterPassRun;
  /** Holds the records the pass wrote (`run.recordFloats` a draw) against the CPU's. */
  judge(records: Float32Array): V;
}

/**
 * Runs the center pass `run` describes on the GPU and reads its records back:
 * `run.recordFloats` a draw, one after another.
 */
export async function runCenterPass(
  device: GPUDevice,
  run: CenterPassRun,
  label = "route.centers check",
): Promise<Float32Array> {
  // The kernel reads its draw count from the uniforms' first word and stops
  // at it, so that count must be the one its buffers hold: 8 floats a center
  // (hi then lo), `recordFloats` a record.
  const count = Math.max(0, Math.floor(run.draws));
  const asked = new Uint32Array(
    run.uniforms.buffer,
    run.uniforms.byteOffset,
    1,
  )[0];
  if (asked !== count || run.centers.length < 8 * count) {
    throw new Error(
      `${label}: ${count} draws, but the uniforms ask for ${asked} and the centers hold ${run.centers.length / 8}`,
    );
  }
  const recordBytes = Math.max(16, 4 * run.recordFloats * count);
  const buffers: GPUBuffer[] = [];
  const upload = (data: Float32Array, usage: number) => {
    const buffer = device.createBuffer({
      label,
      size: Math.max(16, Math.ceil(data.byteLength / 16) * 16),
      usage: usage | GPUBufferUsage.COPY_DST,
    });
    buffers.push(buffer);
    device.queue.writeBuffer(buffer, 0, data as Float32Array<ArrayBuffer>);
    return buffer;
  };
  try {
    const uniforms = upload(run.uniforms, GPUBufferUsage.UNIFORM);
    const input = upload(run.centers, GPUBufferUsage.STORAGE);
    const records = device.createBuffer({
      label,
      size: recordBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    buffers.push(records);
    const read = device.createBuffer({
      label,
      size: recordBytes,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    buffers.push(read);
    const pipeline = await device.createComputePipelineAsync({
      label,
      layout: "auto",
      compute: {
        module: device.createShaderModule({ label, code: run.code }),
        entryPoint: "centerConstants",
      },
    });
    const encoder = device.createCommandEncoder({ label });
    const pass = encoder.beginComputePass({ label });
    pass.setPipeline(pipeline);
    pass.setBindGroup(
      0,
      device.createBindGroup({
        label,
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: uniforms } },
          { binding: 1, resource: { buffer: input } },
          { binding: 2, resource: { buffer: records } },
        ],
      }),
    );
    pass.dispatchWorkgroups(Math.ceil(count / 64));
    pass.end();
    encoder.copyBufferToBuffer(records, 0, read, 0, recordBytes);
    device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const out = new Float32Array(read.getMappedRange().slice(0));
    read.unmap();
    return out;
  } finally {
    for (const buffer of buffers) {
      destroyGpu(buffer);
    }
  }
}

/** What the self-test found on a device. */
export interface CenterPassCheck<
  V extends CenterPassVerdict = CenterPassVerdict,
> {
  /** Within the bound (true), past it (false), or it couldn't run ("unknown"). */
  readonly pass: boolean | "unknown";
  /** What judging the records found, where the test ran. */
  readonly verdict?: V;
  /** Why it couldn't run. */
  readonly error?: string;
}

const checks = new WeakMap<GPUDevice, Promise<CenterPassCheck>>();

/**
 * The center pass's self-test on `device`: run once (later calls share the
 * answer, whatever `test` they hold), recorded in the device's facts
 * (`probes.df64CenterPass`, and the largest error in
 * `probes.df64CenterPassErrorM`). A test that can't run says "unknown", and
 * the paths read that as "use the CPU".
 */
export function checkCenterPass<V extends CenterPassVerdict>(
  device: GPUDevice,
  test: CenterPassSelfTest<V>,
): Promise<CenterPassCheck<V>> {
  let check = checks.get(device) as Promise<CenterPassCheck<V>> | undefined;
  if (!check) {
    check = selfTest(device, test);
    checks.set(device, check as Promise<CenterPassCheck>);
  }
  return check;
}

async function selfTest<V extends CenterPassVerdict>(
  device: GPUDevice,
  test: CenterPassSelfTest<V>,
): Promise<CenterPassCheck<V>> {
  try {
    const records = await runCenterPass(
      device,
      test.run,
      "route.centers self-test",
    );
    const verdict = test.judge(records);
    recordProbe(device, {
      df64CenterPass: verdict.within,
      df64CenterPassErrorM: verdict.maxErrorM,
    });
    return { pass: verdict.within, verdict };
  } catch (error) {
    recordProbe(device, { df64CenterPass: "unknown" });
    return {
      pass: "unknown",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
