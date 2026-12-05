---
id: CS-1842
title: "Spike: 3D Tiles payloads (glb with plain accessors, Draco, meshopt and KTX2; b3dm; i3dm) decoded into decoded tiles in the runtime against today's worker: decode time per tile, bytes copied, module size and start, measured in Dyno"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1841]
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.1, item 2, and sections 8.2 and 8.4, with the owner's answers on 2026-12-05.

## Done when

- A spike decodes 3D Tiles payloads into decoded tiles (CS-1795) in cesium-runtime: glb with plain accessors, glb with Draco, meshopt and KTX2, b3dm and i3dm, on recorded tiles of each kind.
- Dyno measures it against today's worker (`io/gltfParse.ts`): decode time per tile, bytes copied across the boundary, and the module's size and start, with run IDs.
- If the runtime's decode is slower per tile than today's worker for plain glb by more than its copies, the gap is named as a fix in the runtime before the TypeScript decoder gives way, and the owner hears it with the run IDs (section 8.4).

CS-1794 measures MVT and GeoJSON, not 3D Tiles payloads; this spike covers those.
