---
id: CS-1859
title: "test/loadFrameData.test.ts: 'loads the four files, and the span matches the packs' passes under load"
kind: work
state: planned
created: 2026-12-05
project: CS-199
---

> **Source:** train VVVV (2026-12-05), relayed by orch-11. "loads the four files, and the span matches the packs" in `test/loadFrameData.test.ts` failed in the full suite at a load of 22 to 29 and passed alone, 28 of 28. It goes in the quarantine (AGENTS.md) until this item fixes it.

## Done when

- The case is hermetic under AGENTS.md's rule: no wall-clock waits or time budgets, and fixtures in place of anything the load can slow.
- It passes the stress lane, and the file leaves the quarantine in the same change.
