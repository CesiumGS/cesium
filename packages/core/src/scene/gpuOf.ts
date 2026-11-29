// The engine's WebGPU device, for the advanced `gpu` entry (CS-28): the main
// API names no GPU type, so `Engine.gpu` is internal and this is how a host
// that shares the device, a tool or a test reaches it.
import type { GpuDevice } from "../gpu/GpuDevice.ts";
import type { Engine } from "./Engine.ts";

/**
 * The engine's WebGPU device: its `GPUDevice`, adapter, `Capabilities` and
 * limits tier. Throws on a WebGL 2 engine (`engine.choice` says which device
 * was chosen and why). Main thread only.
 */
export function gpuOf(engine: Engine): GpuDevice {
  return engine.gpu;
}
