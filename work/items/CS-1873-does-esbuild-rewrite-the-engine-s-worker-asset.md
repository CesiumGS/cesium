---
id: CS-1873
title: Does esbuild rewrite the engine's worker asset URLs, or must an esbuild host copy the assets?
kind: work
state: planned
created: 2026-12-05
project: CS-199
needs: [CS-1471]
---

> **Source:** CS-1471's report (2026-12-05), relayed by orch-11.

## Done when

- A test shows whether esbuild rewrites the engine's `new URL("../assets/worker-*.js", import.meta.url)` references. If it doesn't, the host guide says how an esbuild host copies the assets, and the fixture does it.
