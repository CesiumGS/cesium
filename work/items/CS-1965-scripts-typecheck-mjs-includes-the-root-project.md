---
id: CS-1965
title: scripts/typecheck.mjs includes the root project's ambient .d.ts files
kind: work
state: planned
created: 2026-12-05
project: CS-199
---

> **Source:** orch-11, 2026-12-05.

## Done when

- A per-package type check of the root project's code includes `test/oracle.d.ts`, `bench/suite/virtualModules.d.ts` and any other ambient declaration files, so a check doesn't fail on what the whole-repository check resolves.
