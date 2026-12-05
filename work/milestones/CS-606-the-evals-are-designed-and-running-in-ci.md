---
id: CS-606
title: The evals are designed and running in CI
kind: milestone
state: planned
created: 2026-11-17
project: CS-596
outcome: The evals design is reviewed and mutation scores run in CI, so trust evidence accumulates from alpha.1 on.
done_when:
  - "c1: The evals design is reviewed: each kind of evidence the 1.x team needs, how it's measured, where it runs and how it's shown."
  - "c2: A mutation-testing run reports a score per module beside coverage, in CI on a schedule, and the trust report shows both."
constraints: [CS-597 c1, CS-598 c2, CS-1874 c1]
check: "integration-test the scheduled CI mutation run, with its per-module scores in the trust report"
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

## Notes

From the owner's release planning on 2026-11-17 (`docs/decisions/2026-11-17-release-plan-and-parity.md`). Release: alpha.1. Its items are constraints marked `c?` until shaping links each to a clause.
