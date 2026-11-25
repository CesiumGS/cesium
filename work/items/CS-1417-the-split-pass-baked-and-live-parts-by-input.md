---
id: CS-1417
title: "The split pass: baked and live parts by input availability"
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1416, CS-1206]
---

> **Planned through CS-1407.** Source: CS-1407's design (`docs/design/ir-composition.md`, section 12), relayed by orch-11 on 2026-11-25. The design is committed by the owner ("yep, lets do that design").

## Done when

- The split pass separates a program by input availability (binding-time analysis): the part that reads no viewer-only input can be evaluated ahead of time, and the residual program for the viewer reads only declared viewer inputs (CS-1206).
- A test splits a style three ways (all live, mostly baked, all baked where possible) and checks all three give the same result within the IR's stated bounds.
