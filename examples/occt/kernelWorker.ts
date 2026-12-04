// The examples' kernel worker: the engine's kernel host with Open CASCADE
// registered beside SMLib. The module is loaded on request from the page's own
// origin, /occt/replicad_single.js, which the dev server serves from the setup
// store (npm run setup, scripts/occtTools.mjs); nothing here bundles it.
import {
  serveKernelHost,
  type KernelWorkerScope,
} from "../../packages/core/src/brep/kernelHost.ts";
import { OCCT_KERNEL, occtAdapter } from "./adapter.ts";

serveKernelHost(self as unknown as KernelWorkerScope, {
  kernels: { [OCCT_KERNEL]: occtAdapter() },
});
