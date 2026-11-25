---
id: CS-1423
title: Per-feature columns on WebGL 2, read by feature ID through a texture
kind: work
state: planned
created: 2026-11-25
project: CS-9
needs: [CS-338]
---

> **Planned through CS-1407.** Source: CS-1407's design (`docs/design/ir-composition.md`, section 12), relayed by orch-11 on 2026-11-25. The design is committed by the owner ("yep, lets do that design").

## Done when

- On WebGL 2, per-feature columns are read by feature ID through a texture lookup, as 1.x's batch-table texture does, matching WebGPU's results within a stated bound checked in Dyno's Lab.
