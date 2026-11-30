---
id: CS-419
title: "The private lowering covers what styles need: cesium-runtime's tree, its writers and evaluator, and CS-1463's subset"
kind: milestone
state: planned
created: 2026-11-14
project: CS-10
outcome: "cesium-runtime's private tree, its column evaluator and its WGSL and 1.x GLSL writers cover what styles need, and CS-1463's interpreter covers its subset of Slang styles."
constraints: [CS-1463 c?, CS-1414 c?, CS-1415 c?, CS-1416 c?, CS-1417 c?, CS-1419 c?, CS-1420 c?, CS-1449 c?, CS-1451 c?, CS-1452 c?]
---

## Done when

To shape: clauses (c1, c2…), each checkable, and the independent check.

## Notes

Migrated on 2026-11-14 from the milestone "gaps" of CS-10 (its `milestones` list and its items' `milestone` key). Its 6 items are constraints marked `c?` until shaping links each to a clause.

Renamed on 2026-11-14 from "Gaps" to its outcome, since HITLd names milestones by the state they reach, with its `outcome` written.

On 2026-11-24, CS-905 joined. It was planned outside every release, and the owner asked that no planned work sit outside the release chain.

## Note (2026-11-25)

CS-1402 (a corpus of real user shaders orders the IR's gap list) joined on the owner's CS-1400: what real user shaders need drives the IR's features.

## Note (2026-11-25, CS-1407's follow-ups)

CS-1413 to CS-1420 joined from CS-1407 (the IR composition design): the bit-for-bit spike and its open decision (CS-1413, CS-1414), the clock decision as answered (CS-1415), IR 0.2's rates (CS-1416), the split pass (CS-1417), instances as a rate (CS-1418), the time inputs (CS-1419) and the bake-provenance format (CS-1420).

## Note (2026-11-26, CS-1438's follow-ups)

CS-1449 (the owner allowed Z3, Kani and cargo-fuzz in CI), CS-1451 (Z3 proves the rules), CS-1452 (fuzz and model-check the reader) and CS-1453 (one grammar file) joined from CS-1438.

## Note (2026-11-28)

The owner closed CS-55, CS-1407, CS-1413 and CS-1438 without merging, under CS-1458. CS-1463 (the CPU interpreter spike) takes CS-1413's place; CS-1414 holds its findings.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12.5): retitled from "Cesium IR covers what materials need", with the outcome above. Its gap-list constraints leave: CS-66, CS-67, CS-69, CS-548, CS-549, CS-550 and CS-1453 were dropped; CS-65 merged into CS-372, CS-68 into CS-58 and CS-1418 into CS-1416; CS-64, CS-905 and CS-1402 moved to CS-418, and CS-571 to CS-417. F3 (the tree, its evaluator and writers) is on alpha.1's path, so it joins CS-1342, not this milestone.
