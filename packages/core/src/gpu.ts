/**
 * @cesium/core/gpu: the GPU layer's advanced entry (CS-28), for hosts that
 * share a device, tools and tests. The device, what it reports and its limits
 * tier, and `gpuOf`, which reads an engine's device. The main entry names no
 * GPU type, so the main API stays renderer-agnostic. Main thread only: a
 * device can't cross threads.
 *
 * @packageDocumentation
 */
export { GpuDevice, type Capabilities } from "./gpu/GpuDevice.ts";
export type { LimitsTier } from "./gpu/limits.ts";
export { gpuOf } from "./scene/gpuOf.ts";
