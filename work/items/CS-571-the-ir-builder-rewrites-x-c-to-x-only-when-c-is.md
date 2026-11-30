---
id: CS-571
title: The route compiler's IR builder rewrites x + c to x only when c is -0, as IEEE 754 and the spec's math/add require
kind: work
state: planned
created: 2026-11-17
project: CS-17
needs: [CS-546, CS-1459]
touches: [packages/next/src/ir/builder.ts, packages/next/test/ir.test.ts]
tier_override: 1
---

The owner answered CS-546 with A: the IR builder's `x + 0` rewrite returns -0 for `x = -0`, where the KHR_interactivity spec's `math/add` gives +0, so the builder rewrites `x + c` to `x` only when `c` is -0, which is exact for every `x`. The same shape as CS-543's `x - (+0)` fix.

## Done when

- `src/ir/builder.ts` rewrites `x + c` to `x` only when `c` is -0, and keeps the add when `c` is +0.
- A case in `test/ir.test.ts` checks `x = -0` against the spec's `math/add` and IEEE 754's `-0 + +0 = +0`, quoting both, and fails if the old rewrite comes back.
- The full suite passes.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Re-homed from CS-10 to CS-17 on 2026-11-29 by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): it is route-compiler work, and the route compiler keeps its private TypeScript IR (CS-1535 C).
