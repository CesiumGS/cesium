---
id: CS-1615
title: "A faster full suite: its run time measured per project in Dyno, and the heavy walks, programs and fixtures cut or shared"
kind: work
state: in-progress
created: 2026-11-29
project: CS-199
needs: [CS-1494]
claimed_by: orch-11-CS-1615
---

> **Planned** by the owner on 2026-11-29 ("i think both the flake fixes and a faster full suite, two items"). Today's trains ran the same suite in 250 s at moderate load and 616 s at high load, and each train runs it in full (CS-1549).

## Done when

- The suite's wall time is measured per Vitest project (unit, unit-isolated, integration) at a base commit, in Dyno with CS-1494's measurement, and the slowest files are listed with their share.
- The heavy repeated work is cut or shared: one TypeScript program or source walk per run where several files build their own (CS-1533's and CS-1510's files among them), large fixtures generated once, real child processes and builds faked where the process isn't the thing under test.
- Files whose cost is inherent move to the integration project, so the unit projects stay fast.
- The same measurement after the change shows the suite's time at the same load, with both run IDs cited; no test is dropped to get there.

## Note (2026-11-29, one shared program)

From CS-1605's round: the repository scans (seams, importBoundary, publishedTypes and internalMembers) should share one TypeScript program, built once per run. That is this item's "one TypeScript program or source walk per run", and is done here rather than as an item of its own.
