---
"@cesium/core": minor
"@cesium/frames": minor
"@cesium/crs": minor
---

Reference data comes through a data-resource provider: `loadFrameData`, a frame catalog's `data`, `loadProj`, `gridSource`, `Engine.setSkyPack`, `loadMoonMap` and `EngineOptions.decoders` take a `DataResourceProvider` (`HttpDataProvider`, `FileDataProvider`, `MemoryDataProvider` or a host's own), and a URL stays as shorthand. The engine checks every name, and checks PROJ's files, the PROJ-data catalog, its grids and the decoders against hashes compiled into the engine, whatever serves them. Frames data is checked against the store's own manifest, which the same provider serves.
