---
id: CS-1422
title: Custom stages compose after the style stage by linking names
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1403, CS-1421]
---

> **Planned through CS-1407.** Source: CS-1407's design (`docs/design/ir-composition.md`, section 12), relayed by orch-11 on 2026-11-25. The design is committed by the owner ("yep, lets do that design").

## Done when

- A custom stage, as Cesium IR, composes after the style stage by linking names: it reads `StyleOutputs` as typed inputs and declares any other inputs by name, and the allocator gives each its transport.
