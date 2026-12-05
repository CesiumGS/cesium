---
id: CS-1903
title: "test/engineLoads.test.ts: 'stars: canceled' passes beside other files in the shared unit worker"
kind: work
state: planned
created: 2026-12-05
project: CS-199
---

> **Source:** CS-1326's affected-tests run (2026-12-05), relayed by orch-11. In `test/engineLoads.test.ts`, "stars: canceled" failed: its spy on `console.warn` also caught "ModelResource garbage-collected" warnings from other files in the shared `unit` worker. Run alone it passed 14 of 14. It goes in the quarantine (AGENTS.md) until this item fixes it.

## Done when

- The case checks only its own warnings, so warnings from other files in the shared worker (or a garbage collection at any moment) can't change its result.
- It passes the stress lane, and the file leaves the quarantine in the same change.
