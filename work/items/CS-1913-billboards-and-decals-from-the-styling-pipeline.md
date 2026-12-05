---
id: CS-1913
title: Billboards and decals from the styling pipeline in 2.0, through the existing billboard and draped decal paths
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1907, CS-1912, CS-261, CS-1207]
---

> **Source:** CS-1853's design, `docs/design/styling-pipeline.md` (merged 2026-12-05 at e36b19c3e8), relayed by orch-11. Build item 7.

## Done when

- Billboards and decals from the styling pipeline draw in 2.0 from the executor's shape buffers and from the CPU path's, through the draw-arguments seam (CS-1207 reserves the generated batch there).
- Billboards extend 2.0's existing billboard path (`createBillboard` in `scene/meshes.ts`, the billboard instance flag in `render/layout.ts`: screen-facing, sized in pixels) with the `upright`, `ground` and `fixed` orientation modes and size units, rather than adding a second path.
- Decals draw through CS-261's draped decal path, not a second decal renderer.
- Not here: image decals and projected images stay CS-1391's, and the WebGL 2 forms stay CS-1634's, which takes the CPU path's records.
- The handbook tab that describes billboards and decals is updated in the same change.
