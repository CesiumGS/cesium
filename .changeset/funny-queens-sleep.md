---
"@cesium/core": minor
"@cesium/measure": minor
---

Ray query answers now say when a memory limit raised a streamed tileset's screen-space error threshold: `accuracy.limited` states how many meters of error the raise may have added (at most the geometric error of the coarser tiles met), or that the engine can't tell. Terrain line of sight carries it too. A combined answer now states `accuracy.meters` only when every target states one.
