---
"@cesium/core": patch
"cesium": patch
---

The optional third-party kernel adapter has left the core and lives in the examples. The kernel host takes modeling kernels as a `KernelAdapter` registered by name (`KernelHostOptions.kernels`), and a host's worker entry is `serveKernelHost`. SMLib stays built in. A kernel's name is any registered string, and the STEP requests take an optional `kernel`.
