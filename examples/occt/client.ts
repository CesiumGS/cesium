// The page's side of the examples' kernel worker: a `KernelClient` made with
// these options starts `kernelWorker.ts` (SMLib and Open CASCADE) instead of
// the engine's default worker (SMLib alone).
import type {
  KernelClientOptions,
  KernelWorkerLike,
} from "../../packages/core/src/brep/kernelClient.ts";
import type { OCCT_KERNEL } from "./adapter.ts";

/** The kernels the examples' worker hosts: SMLib, the engine's, and Open CASCADE, registered by the example. */
export type ExampleKernel = "smlib" | typeof OCCT_KERNEL;

/** Starts the examples' kernel worker. */
export function startOcctWorker(): KernelWorkerLike {
  return new Worker(new URL("./kernelWorker.ts", import.meta.url), {
    type: "module",
  }) as unknown as KernelWorkerLike;
}

/** `options` with the examples' worker as the default one (a `createWorker` of its own still wins). */
export function withOcct(
  options: KernelClientOptions = {},
): KernelClientOptions {
  return { createWorker: startOcctWorker, ...options };
}
