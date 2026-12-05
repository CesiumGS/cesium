---
id: CS-486
title: CI keeps the repository clean
kind: milestone
state: planned
created: 2026-11-15
project: CS-199
outcome: "CI runs the package's tests on Node 24, the package is Prettier-clean, a fresh worktree passes `npm test`, and the example runner's loose ends are closed."
done_when:
  - "c1: CI runs the repository's tests on Node 24, and validates the WGSL emitter's output with naga."
  - "c2: The repository is Prettier- and eslint-clean, and the handbook and its API reference type-check and build from packages/cesium."
  - "c3: A fresh worktree runs npm test clean, and the tests that once failed under full-suite load hold, with FRAMES_DATA no longer an include switch."
  - "c4: The example runner's loose ends are closed: the search-parameter rollback, and dispose after viewer.destroy."
  - "c5: Every Lab parity suite gives a verdict against the last accepted run and the design's thresholds, at the gate the owner chose, and every baseline or golden change carries a logged reason that merge decisions list."
constraints: [CS-361 c1, CS-580 c1, CS-362 c2, CS-850 c2, CS-851 c2, CS-1660 c2, CS-412 c3, CS-537 c3, CS-538 c3, CS-540 c3, CS-583 c3, CS-1395 c3, CS-1583 c3, CS-445 c4, CS-983 c5, CS-984 c5, CS-982 c5, CS-1259 c5, CS-1035 c3, CS-1039 c5]
check: "integration-test CI on a fresh clone: install, build, npm test, lint, Prettier and the Lab verdict all pass"
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

## Notes

Proposed on 2026-11-15 for items no milestone held, and applied on the owner's answer. Its 4 items are constraints marked `c?` until shaping links each to a clause.

CS-850 (eslint passes on main) and CS-851 (the handbook type-checks) joined on 2026-11-21, from orch-11's merge checks.

On 2026-11-24, CS-983, CS-984, CS-982 and CS-1259 joined. They were planned outside every release, and the owner asked that no planned work sit outside the release chain.

## Note (2026-11-25, CS-1395)

CS-1395 (frameCatalog's daily stand-in and framesExplorerScenarios' dish-tracks finish under full-suite load) joined at the owner's word. The two load-sensitive tests forced reruns across many of the day's merges.

CS-1583 joined on 2026-11-29: each was planned in no milestone, and the owner asked that every one go into the milestone it serves.

Retitled on 2026-11-30: `packages/next` moved to the repository root on 2026-11-22.
