---
id: CS-418
title: Validated WGSL from any source reaches both renderers, with diagnostics and the inspector
kind: milestone
state: planned
created: 2026-11-14
project: CS-10
outcome: "Validated WGSL from any source reaches both renderers, with diagnostics and the inspector."
constraints: [CS-62 c?, CS-63 c?, CS-1403 c?, CS-1454 c?, CS-1455 c?, CS-57 c?, CS-58 c?, CS-61 c?, CS-64 c?, CS-905 c?, CS-1402 c?, CS-1642 c?, CS-1645 c?, CS-1948 c?, CS-1587 c?, CS-1687 c?, CS-1255 c?, CS-1057 c?]
---

## Done when

To shape: clauses (c1, c2…), each checkable, and the independent check.

## Notes

Migrated on 2026-11-14 from the milestone "front ends and surface" of CS-10 (its `milestones` list and its items' `milestone` key). Its 7 items are constraints marked `c?` until shaping links each to a clause.

Renamed on 2026-11-14 from "Front ends and surface" to its outcome, since HITLd names milestones by the state they reach, with its `outcome` written.

On 2026-11-24, CS-55, CS-56, CS-61, CS-58 and CS-57 moved to CS-421 (alpha.2), since alpha.2 already needs them through CS-106 (functions then planned as Cesium IR programs). The Health tab showed them as release crossings.

## Note (2026-11-25)

CS-1401 (a Slang front end into Cesium IR) and CS-1403 (CustomShader takes Cesium IR only) joined on the owner's CS-1400: user Slang and WGSL reach the engine only through the IR. CS-1403 changes the public API, so it lands before beta.1.

## Note (2026-11-26, naga)

CS-1454 (the owner: our emitters behind a back-end seam, with naga loaded lazily for native targets) and CS-1455 (the seam) joined, beside the shader-language items.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12.5): retitled from "Any shader language reaches both renderers", with the outcome above. CS-59 (now a proposed reader, later), CS-60 (merged into CS-59) and CS-1401 (dropped) leave; CS-1403 stays as rescoped. CS-57, CS-58 and CS-61 join from CS-421, whose c3 they left; CS-64, CS-905 and CS-1402 join from CS-419, beside the MaterialX front end (CS-63) and the shader corpus they serve. All of these are in alpha.4, as before for CS-418 and CS-419.

CS-1587 joined on 2026-11-29: each was planned in no milestone, and the owner asked that every one go into the milestone it serves.
