---
id: CS-1797
title: "The decoded tile's test serializer: glb with the chosen vector extensions, the 3D Tiles validator in 2.0's tests, and a round trip back to a decoded tile"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1795, CS-1796, CS-1789, CS-1792]
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 4, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- A decoded tile serializes to glb with 3DTILES_content_gltf_vector, EXT_mesh_polygon, EXT_mesh_features and EXT_structural_metadata (CS-1789), and a tileset JSON for a tree of them, as a test aid only: writing tiles to files is a non-goal (CS-1788).
- The 3D Tiles validator runs on that serialization in 2.0's tests, as a test dependency only.
- A round trip (decoded tile, glb, the validator, decoded again) gives the same tile.
