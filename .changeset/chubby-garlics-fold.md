---
"@cesium/core": patch
---

Engine.create asks for the GPU adapter and device as it starts, beside the device probe, instead of after it. On its own this measures no faster today, since the engine's modules have already loaded by then; it gives an earlier request one place to be adopted from. Same adapter options, limits, errors and device-loss handling.
