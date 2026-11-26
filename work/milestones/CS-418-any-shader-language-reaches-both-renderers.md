---
id: CS-418
title: Any shader language reaches both renderers
kind: milestone
state: planned
created: 2026-11-14
project: CS-10
outcome: "WGSL, MaterialX and `KHR_interactivity` graphs come into Cesium IR through one public API, with diagnostics and an inspector, so one program runs on both renderers and the CPU."
constraints: [CS-59 c?, CS-60 c?, CS-62 c?, CS-63 c?, CS-1401 c?, CS-1403 c?, CS-1454 c?, CS-1455 c?]
---

## Done when

To shape: clauses (c1, c2…), each checkable, and the independent check.

## Notes

Migrated on 2026-11-14 from the milestone "front ends and surface" of CS-10 (its `milestones` list and its items' `milestone` key). Its 7 items are constraints marked `c?` until shaping links each to a clause.

Renamed on 2026-11-14 from "Front ends and surface" to its outcome, since HITLd names milestones by the state they reach, with its `outcome` written.

On 2026-11-24, CS-55, CS-56, CS-61, CS-58 and CS-57 moved to CS-421 (alpha.2), since alpha.2 already needs them through CS-106 (functions as Cesium IR programs). The Health tab showed them as release crossings.

## Note (2026-11-25)

CS-1401 (a Slang front end into Cesium IR) and CS-1403 (CustomShader takes Cesium IR only) joined on the owner's CS-1400: user Slang and WGSL reach the engine only through the IR. CS-1403 changes the public API, so it lands before beta.1.

## Note (2026-11-26, naga)

CS-1454 (the owner: our emitters behind a back-end seam, with naga loaded lazily for native targets) and CS-1455 (the seam) joined, beside the shader-language items.
