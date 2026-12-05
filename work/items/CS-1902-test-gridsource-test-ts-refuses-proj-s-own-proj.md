---
id: CS-1902
title: "test/gridSource.test.ts: 'refuses PROJ's own proj_capi.mjs from a provider when it isn't its pin' passes under load"
kind: work
state: planned
created: 2026-12-05
project: CS-199
---

> **Source:** train GGGGG (2026-12-05), relayed by orch-11. In `test/gridSource.test.ts`, "refuses PROJ's own proj_capi.mjs from a provider when it isn't its pin, naming both hashes" failed in the full suite at a load of 145: the rejection it expects escaped as an unhandled rejection. Run alone at a load of 135 it passed 3 of 3. The train's change (CS-32) doesn't touch `packages/crs`. It goes in the quarantine (AGENTS.md) until this item fixes it.

## Done when

- The case is hermetic under AGENTS.md's rule: the rejection is awaited or caught where the test expects it, with no timing that the load can change, and fixtures in place of anything the load can slow.
- It passes the stress lane, and the file leaves the quarantine in the same change.
