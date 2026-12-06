---
id: CS-417
title: Transforms and routes compile through the route compiler, and styles reach both renderers as cesium-runtime's WGSL
kind: milestone
state: planned
created: 2026-11-14
project: CS-10
outcome: "Transforms and routes compile through the route compiler, with float64 on the CPU and both writers; styles reach both renderers as the runtime's WGSL."
constraints: [CS-48 c?, CS-49 c?, CS-50 c?, CS-51 c?, CS-52 c?, CS-53 c?, CS-54 c?, CS-371 c?, CS-39 c?, CS-794 c?, CS-989 c?, CS-941 c?, CS-571 c?, CS-1641 c?, CS-790 c?, CS-1128 c?, CS-1202 c?, CS-1230 c?, CS-1394 c?, CS-1235 c?, CS-1274 c?, CS-1341 c?, CS-1976 c?, CS-1977 c?, CS-1978 c?]
---

## Done when

To shape: clauses (c1, c2…), each checkable, and the independent check.

## Notes

Migrated on 2026-11-14 from the milestone "core" of CS-10 (its `milestones` list and its items' `milestone` key). Its 9 items are constraints marked `c?` until shaping links each to a clause.

Renamed on 2026-11-14 from "Core" to its outcome, since HITLd names milestones by the state they reach, with its `outcome` written.

CS-371 joined this milestone on 2026-11-15, on the owner's answer: the math ops the transform graph needs.

CS-39 joined from CS-416 on 2026-11-18 (owner, 2026-11-18, fixing the release crossings CS-685 found).

CS-837 (the old public IR's JSON format is experimental at 0.x) joined on 2026-11-21, from the owner's answer to CS-836.

CS-794 (the transform passes load the route compiler's IR lazily) joined on 2026-11-21, from the owner's review of the Health view's exceptions.

On 2026-11-24, CS-55, CS-56, CS-61, CS-58 and CS-57 moved to CS-421 (alpha.2), since alpha.2 already needs them through CS-106 (functions then planned as Cesium IR programs). The Health tab showed them as release crossings.

On 2026-11-24, CS-941 joined. It was planned outside every release, and the owner asked that no planned work sit outside the release chain.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12.5): retitled from "Transforms and styles compile through Cesium IR", with the outcome above. CS-837 leaves its constraints, and CS-571 (route-compiler work) joins from CS-419.
