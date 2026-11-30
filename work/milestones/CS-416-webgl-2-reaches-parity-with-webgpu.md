---
id: CS-416
title: WebGL 2 reaches parity with WebGPU
kind: milestone
state: planned
created: 2026-11-14
project: CS-9
outcome: "On WebGL 2, styles, warps, picks, outputs, user code, the atmosphere and the further effects match WebGPU within the agreed tolerances, shown on the test devices."
constraints: [CS-40 c?, CS-41 c?, CS-42 c?, CS-44 c?, CS-45 c?, CS-47 c?, CS-46 c?, CS-1581 c?]
---

## Done when

To shape: clauses (c1, c2…), each checkable, and the independent check.

## Notes

Migrated on 2026-11-14 from the milestone "parity steps" of CS-9 (its `milestones` list and its items' `milestone` key). Its 7 items are constraints marked `c?` until shaping links each to a clause.

Renamed on 2026-11-14 from "Parity steps" to its outcome, since HITLd names milestones by the state they reach, with its `outcome` written.

CS-46 joined this milestone on 2026-11-15, on the owner's answer: the probe runs need the test devices it asks about.

CS-39 (styles and warps on WebGL 2) moved to CS-417 on 2026-11-18 (owner, 2026-11-18, fixing the release crossings CS-685 found): beta.1 needs it through live shader swaps.

Moved to alpha.5 (CS-1166) from rc.1 on 2026-11-24, after the owner, 2026-11-24: "the beta is for fixing bugs, feature complete should be through the alpha releases" (`docs/decisions/2026-11-17-release-plan-and-parity.md`, amendment of 2026-11-24). The alpha it lands in is the chief of staff's call, and cheap to change.

## Note (2026-11-29, the WGSL restructure)

Kept by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12.5). Its constraint CS-41 is rescoped, and CS-39 (in CS-417) too.

CS-1580 joined on 2026-11-29: each was planned in no milestone, and the owner asked that every one go into the milestone it serves.

CS-1581 joined from CS-819 on 2026-11-29. CS-1580 (the 1.147 benchmark) moved to CS-484, since it needs CS-1152 there.
