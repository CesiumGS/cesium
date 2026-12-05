---
id: CS-1844
title: glTF, GLB, b3dm, i3dm, cmpt and pnts decoded into decoded tiles in the runtime, with Draco, meshopt and KTX2 inside the job, multiple contents per tile and 3DTILES_metadata, the content limits ported and CS-970's checks; images passed through as CS-1837 decides
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1842, CS-1795, CS-811, CS-1837]
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.1, item 6, and section 5, with the owner's answers on 2026-12-05.

## Done when

- glTF, GLB, b3dm, i3dm, cmpt and pnts decode into decoded tiles (CS-1795) in cesium-runtime's payload job, with their batch tables, `EXT_mesh_features` and `EXT_structural_metadata` read into feature IDs and property tables.
- Draco, meshopt and KTX2 with Basis decode inside the same job, so a decoded tile's accessors are always plain; each heavy decoder loads as its own module on first use. The decoders are CS-811's, under CS-1792's review.
- Multiple contents per tile and `3DTILES_metadata` (CS-272's content parts) are read.
- The content limits (`io/contentLimits.ts`) are ported with the same constants, and CS-970's feature ID and count checks run in the decoder.
- Images pass through as CS-1837 decides.
- pnts is decoded here and drawn by CS-276 (WebGPU) and CS-1630 (WebGL 2), which read the decoded tile.
