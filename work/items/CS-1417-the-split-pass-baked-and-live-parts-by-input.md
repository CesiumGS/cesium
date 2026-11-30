---
id: CS-1417
title: "The split pass on cesium-runtime's tree: baked and live parts by input availability"
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1416, CS-1206]
---

> **Planned through CS-1407.** Source: CS-1407's design (`docs/design/ir-composition.md`, section 12), relayed by orch-11 on 2026-11-25. The design is committed by the owner ("yep, lets do that design").

## Done when

- The split runs on cesium-runtime's tree, by input availability. The baked part is evaluated by columns. The live residual reads only declared viewer inputs (CS-1206) and is written as WGSL.
- Slang styles split only within CS-1463's subset.
- A test splits a style three ways (all live, mostly baked, all baked where possible) and checks that all three give the same result within the stated bounds.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the split runs on the runtime's tree.
