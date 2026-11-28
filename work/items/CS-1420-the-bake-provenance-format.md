---
id: CS-1420
title: The bake-provenance format
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1208, CS-1414, CS-1459]
---

> **Planned through CS-1407.** Source: CS-1407's design (`docs/design/ir-composition.md`, section 12), relayed by orch-11 on 2026-11-25. The design is committed by the owner ("yep, lets do that design").

## Done when

- A baked result records the IR version, the program's hash, its inputs' versions and the evaluator that made it, in a format `ir-composition.md` defines, so it can be invalidated and reproduced.
- The format follows the owner's answer on bit-for-bit transcendentals, which waits on the measurement spike.

## Note (2026-11-28)

CS-1413 closed without merging (the owner, 2026-11-28). This item now waits on CS-1459, which gives it its disposition under CS-1458.
