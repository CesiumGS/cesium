---
id: CS-1494
title: Dyno measures a test suite's wall time (a Vitest project or the full suite) at a commit
kind: work
state: done
created: 2026-11-28
project: CS-199
needs: [CS-1479]
claimed_by: orch-11-CS-1494
---

> **Planned** from CS-1479's report, relayed by orch-11 on 2026-11-28, under CS-1477 (testing in tiers).

CS-1479 reported its measurement done-when as partial, because Dyno has no instrument for a test suite's wall time.

## Done when

- Dyno measures a test suite's wall time (one Vitest project, or the full suite) at a given commit, with its quiet bars recorded, as any other measurement.
- CS-1479's before and after times are then measured and cited by run ID.
