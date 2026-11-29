---
"@cesium/core": major
"@cesium/next": major
"@cesium/ui": patch
---

`GpuDevice`, `Capabilities` and `LimitsTier` moved off the main entry, into a new advanced entry, `@cesium/next/gpu` (`@cesium/core/gpu`), for hosts that share a device, tools and tests. It runs on the main thread only. `engine.gpu` and `engine.capabilities` are gone from the public API: use `gpuOf(engine)` and `gpuOf(engine).caps` from `@cesium/next/gpu`. `EngineOptions` no longer extends the device's options: it takes `powerPreference`, `recoverFromLoss` and `limits` itself, and `limits` is a `LimitsOption` (`"base"`, `"minimum"` or `"adapter"`) from the main entry. `SupportReport.renderer` is `"webgpu"` or `"webgl2"`. The main entry's declarations name no GPU type, except through `World`'s constructor, which takes the engine's render context.
