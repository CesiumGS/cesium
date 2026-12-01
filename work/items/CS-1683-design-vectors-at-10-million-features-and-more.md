---
id: CS-1683
title: "Design: vectors at 10 million features and more, with memory, culling and GPU use measured in Dyno"
kind: work
state: planned
created: 2026-11-30
project: CS-190
needs: [CS-1461]
---

## Done when

- **A target and a scene.** A Dyno scene with 10 million features or more: points, lines and polygons, from a tiled source (MVT or 3D Tiles vector content) and from one large untiled source (GeoJSON). The note states the target the scene must hold: memory on the CPU and the GPU, load time, tick time, and what the view shows at each distance.
- **Measured, not estimated.** With CS-261's path as it stands, a Dyno run measures bytes per feature on the CPU and the GPU, record build and upload time, cull and draw time per tick, and the number of records and draws, with run IDs cited. "Can't tell" is an answer where a piece isn't built.
- **The design's answer at that scale,** as options with a recommendation, for:
  - level of detail: the tile tree's selection as the records' level of detail, generalization per level (simplification and dropping small features, the runtime's per section 8 of `docs/design/vector-seam.md`), and how an untiled source is tiled on load;
  - memory: records as the unit of upload and eviction under the host-owned memory budget (CS-321, CS-322), what is kept on the CPU after upload, and per-feature columns' cost;
  - GPU use: the cull and indirect draws over many records, draws per record, the binding budget, and picks at that feature count (CS-1472's 32-bit IDs);
  - where records are built (CS-1681) and what moving the builder into cesium-runtime would cost or save at this scale.
- **What V4 must hold.** The targets CS-261's V4 builds to, so the record builder doesn't need rework for scale.
- Decisions for the owner come back as decision items, and the note settles none of them.

## Notes

The owner, 2026-11-30, answering where records are built (CS-1681): "also need to be aware of potential performance bottlenecks with this design as well, if we have really large vector counts (like 10M or more), how will this design remain efficient and enable the engine to do smart things about memory management and gpu use?"

Runs before CS-261's V4, as CS-1461 did, so the record builder is built to its targets (the chief of staff's call, reversible: tell orch-11 if V4 should go first).

Not decided here:

- What moves into cesium-runtime for tile selection and decoding (CS-1649).
- The vector seam's contract and algorithms (CS-1461, `docs/design/vector-seam.md`).
- The memory budget's ownership (CS-321, answered: host-owned).
- Per-element overrides at scale (CS-338).
