---
"cesium": patch
"@cesium/core": patch
---

A bundler that builds for browsers now gets `cesium`'s browser build through a `browser` export condition on every entry point, so import `cesium/ion` and the other `cesium/*` entry points there, never an `@cesium/*` package next to them, which would be a second copy of the engine. A second copy now warns once in the console when it makes an engine or a `Credential`, naming the build of each copy.
