---
"@cesium/core": patch
---

Picks settle in more cases: a tick that throws or whose submission the GPU rejects now fails the picks it held, instead of leaving them or reading stale data, and a pick whose readback can't be mapped fails instead of waiting forever.
