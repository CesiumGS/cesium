---
id: CS-1245
title: "Cesium IR format 0.2: the column type and the cesium/search and cesium/tableGet extensions"
kind: decision
state: dropped
reason: "Dropped by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): no public format 0.2; CS-56's ops are internal ops of the route compiler's builder. Out of CS-421's constraints."
created: 2026-11-24
project: CS-10
needs: [CS-1459]
decider: owner
---

> **Decision for the owner.** Source: CS-56's review, relayed by orch-11 (2026-11-24). It sets a public format and extension names, and touches an owner path (`packages/core/src/ir/FORMAT.md`). Filed 2026-11-24.

## Question

Should Cesium IR's format go to 0.2, adding the `column` type and the two extension ops `cesium/search` and `cesium/tableGet`? `extensions.json` already lists both as "since 0.2", and FORMAT.md would be updated.

## Options

- A. Yes: publish 0.2 with these names.
- B. Yes, with other names.
- C. Not yet: keep them unpublished until CS-56's other parts land.

No recommendation was relayed.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.
