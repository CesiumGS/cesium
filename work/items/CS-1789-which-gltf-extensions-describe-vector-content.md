---
id: CS-1789
title: "Which glTF extensions describe vector content in cesium-runtime's decoded tiles?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "A: Cesium's drafts (Recommended)"
answered_at: 2026-12-05T02:49:41Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1755's question 12.3 (`docs/design/outside-sources-in-cesium-runtime.md`, section 6.3).

## Options

- A. Cesium's drafts as they stand: 3DTILES_content_gltf_vector; POINTS, LINE_STRIP with primitive restart, TRIANGLES with EXT_mesh_polygon; plus EXT_mesh_features and EXT_structural_metadata; no style or clamp in the content.
- B. 1.x's CESIUM_mesh_vector.
- C. Plain glTF.
- D. A new extension of our own.

Recommended: A.

## Answer (the owner, 2026-12-05)

"A: Cesium's drafts (Recommended)". They describe the decoded tile's vector content (CS-1787) and the test serialization the validator checks. Nothing is stored (CS-1788: files are a non-goal), so following a draft that moves is a code change, not a data migration.
