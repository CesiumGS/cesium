---
id: CS-1968
title: pointAccuracy's unreliable-rotation path over-states its 95% figure by √3
kind: work
state: planned
created: 2026-12-05
project: CS-189
---

> **Source:** CS-1945's report, relayed by orch-11 on 2026-12-05.

## Done when

- `packages/frames/src/pointAccuracy.ts`'s unreliable-rotation path gives the same 95% figure as the rest, and a test fails on the old √3 factor.
- Its meaning follows CS-1945's design note once the owner names it.
