---
id: CS-1878
title: "GpuTimer reads a buffer engine.destroy() destroyed: its onMapped checks the timer is alive and catches the rejection"
kind: work
state: planned
created: 2026-12-05
project: CS-191
---

> **Source:** CS-1782's round 2 (2026-12-05), relayed by orch-11.

## Done when

- `GpuTimer`'s `onMapped` (packages/core/src/gpu/GpuTimer.ts) checks the timer is still alive and catches the map rejection, so `engine.destroy()` during a pending timing read doesn't end the process (Node does today).
- A test destroys the engine with a timing read pending, with a mutation shown failing.
