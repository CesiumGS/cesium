---
id: CS-859
title: "The engine starts fast: pipelines compile in one round and optional subsystems load lazily"
kind: milestone
state: planned
created: 2026-11-21
project: CS-389
outcome: A default view starts without waiting on three compile rounds or loading optional subsystems it doesn't use, measured by Dyno's cold-start run.
done_when:
  - "c1: The pipelines Engine.create needs compile in one concurrent round."
  - "c2: A page that uses no optional subsystem loads none of their modules."
  - "c3: cesium-runtime's WebAssembly loads during Engine.create, alongside device creation and pipeline compilation, and its cost is shown in time to first frame."
constraints: [CS-764 c1, CS-765 c2, CS-1433 c3, CS-1709 c2]
check: "integration-test Dyno's cold-start run, against the run before these items, with run IDs"
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

## Notes

From the owner's review of the Health view's exceptions, 2026-11-21: CS-764 and CS-765 are performance work for alpha.1, measured by Dyno (CS-856), with no merge gate. CS-794 (the route compiler's IR, then Cesium IR, loads lazily) went to CS-417.

## Note (2026-11-25, CS-1433)

CS-1433 (cesium-runtime loads during Engine.create) joined, through the owner's CS-1432. It replaces CS-794's lazy-IR rule with a time-to-first-frame measurement.

## Note (2026-11-29, the WGSL restructure)

Kept by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12.5): the shader module's first load joins CS-1433's measurement.

## Note (2026-12-04, Health)

Joined on 2026-12-04, from the Health view's "planned work in no milestone", by the owner's 2026-11-29 rule that every planned item goes into the milestone it serves.
