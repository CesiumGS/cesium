---
id: CS-1421
title: The per-draw between-stage allocator, with three transports
kind: work
state: planned
created: 2026-11-25
project: CS-190
needs: [CS-1205, CS-1416, CS-338]
---

> **Planned through CS-1407.** Source: CS-1407's design (`docs/design/ir-composition.md`, section 12), relayed by orch-11 on 2026-11-25. The design is committed by the owner ("yep, lets do that design").

## Done when

- The per-draw between-stage allocator fills WebGPU's budget (9 engine locations and 4 named slots today, 13 of 16) from what a draw uses, with three transports: per-feature columns read by feature ID, packed values between stages, and recomputation in the fragment stage.
- When values don't fit, it moves them to a cheaper transport first, then fails with a message naming what didn't fit.
- The comment above `MAX_NAMED` states the real count.
