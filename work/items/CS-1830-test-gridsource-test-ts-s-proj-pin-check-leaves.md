---
id: CS-1830
title: test/gridSource.test.ts's PROJ pin check leaves an unhandled rejection under load
kind: work
state: planned
created: 2026-12-04
project: CS-199
---

> **Source:** CS-1734's run (2026-12-05), relayed by orch-11. Under load, `test/gridSource.test.ts` once ended with an unhandled rejection from the PROJ pin check. It has happened once so far.

## Done when

- The PROJ pin check's promise is awaited or handled in every path, so no rejection goes unhandled, whatever the load.
- The test is hermetic under AGENTS.md's rule (fake timers or fixtures, no wall-clock waits), and passes the stress lane.
- If it fails under load again before the fix lands, it joins the quarantine with this item named.
