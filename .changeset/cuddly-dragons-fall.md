---
"@cesium/core": patch
---

The runtime's text shaping ships in the same WebAssembly module as its other jobs, and an engine compiles that module once for all its workers instead of once per job type in each worker, so each extra worker takes much less memory. The module's release build checks integer overflow: a job whose input makes a value wrap is refused, and the next job runs in a fresh instance. Decoders can share a compiled module the same way through the new experimental `DecoderContext.wasmModule`.
