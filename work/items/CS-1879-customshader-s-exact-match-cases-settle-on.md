---
id: CS-1879
title: customShader's exact-match cases settle on pipeline readiness instead of capturing after a fixed four ticks
kind: work
state: planned
created: 2026-12-05
project: CS-199
---

> **Source:** CS-1782's round 2 (2026-12-05), relayed by orch-11.

## Done when

- The customShader exact-match cases settle on pipeline readiness (`engine.pipelinesReady`) before capturing, instead of a fixed four ticks. One failed once in Electron and passed on the rerun.
- They pass under load and in Electron's run.
