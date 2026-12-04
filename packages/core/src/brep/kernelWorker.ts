// The kernel worker (docs/design/breps-and-geometry-queries.md): the Web Worker that hosts SMLib
// for `KernelClient`. Provisional. All of its logic is in `KernelHost`, which
// tests run in-process. A host that adds a kernel makes a worker entry of its
// own with `serveKernelHost` and passes it to `KernelClient`'s `createWorker`.
import { serveKernelHost, type KernelWorkerScope } from "./kernelHost.ts";

serveKernelHost(self as unknown as KernelWorkerScope);
