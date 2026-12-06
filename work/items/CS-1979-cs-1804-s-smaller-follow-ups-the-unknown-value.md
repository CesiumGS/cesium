---
id: CS-1979
title: "CS-1804's smaller follow-ups: the unknown value kind's refusal tested and documented, interval probes stored again, distinct-window rows timed, the work limit's edge for every shape"
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1804]
---

> **Source:** CS-1804's review (the time side channel's evaluator in cesium-runtime), relayed by orch-11 on 2026-12-05. Minor gaps left when CS-1804 went green.

## Done when

- `readTimeValues` in `cesium_runtime_jobs.js` has a test for its refusal of an unknown value kind, and the `.d.ts` declares the error with `@throws`.
- The interval probes that CS-1804's third record case displaced are stored again, so the record keeps answers for them as well as the check against `IntervalSet`.
- Rows with distinct windows (the 340-byte-per-window case) are timed, and the work weights hold for them, or are refitted.
- The work limit's edge is tested for every shape the README measures, not only Hermite degree 32 with 16 components.
