---
"@cesium/core": minor
"@cesium/ui": patch
---

The Moon map, Slang, b-rep kernel and b-rep section workers now run as dedicated worker groups of the engine's job system, and the job system has an app worker group for app jobs to come. `loadIonMoonMap`, `KernelClient` and `SectionClient` take an optional `jobs` option, and the Viewer passes its engine's, so the Moon map's worker ends with the engine. `CustomShader.fromSlang` takes a `jobs` option too, which keeps one compiler worker loaded across compiles. It is deprecated from the start and goes away with `fromSlang`. Without it, each compile starts the compiler in a worker of its own and ends it afterwards, where one worker used to stay loaded for the page.
