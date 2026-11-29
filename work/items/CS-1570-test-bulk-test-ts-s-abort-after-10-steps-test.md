---
id: CS-1570
title: test/bulk.test.ts's abort-after-10-steps test passes under load
kind: work
state: planned
created: 2026-11-29
project: CS-199
needs: [CS-1478]
---

> **Planned** from CS-734's merge round, relayed by orch-11 on 2026-11-29, under CS-1504 (the owner: "we should fix the test rather than rerun the suite").

"runBulk > an abort after 10 steps rejects with AbortError, runs no 11th step and reports no more progress" failed once in a loaded run beside `tsc --build`, and passed alone and in the final run.

## Done when

- The abort test moves into a file of its own, so the rest of `bulk.test.ts` stays in `npm test` if it ever needs quarantine.
- It drives its steps with a fake clock or a counted step source, with no wall-clock wait, and passes shuffled and under the stress lane.
- If it fails again in a train before this lands, only the split file is quarantined, in this item's own change (`AGENTS.md`'s quarantine list and `test/quarantine.ts`).
