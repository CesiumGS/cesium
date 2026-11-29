---
id: CS-1491
title: sourceSeam T1's heap check runs under the stress lane
kind: work
state: planned
created: 2026-11-28
project: CS-199
needs: [CS-1478]
---

> **Planned** from CS-1478's report (a deterministic suite), relayed by orch-11 on 2026-11-28, under CS-1477 (the owner: testing in tiers).

`sourceSeam` T1 checks the heap, which can vary under load.

## Done when

- T1's heap check runs under the stress lane and passes there, or is restated as a bound that holds under load.
- `trustBoundary` I2's heap check is in scope too, from CS-1478's report: it timed out under load in batch U2.

## Note (2026-11-29)

`trustBoundary` I2 failed again (16974952, not below 16777216), and passes alone with fixed seeds. It may depend on order in the unit project's shared module graph.

## Note (2026-11-29, sourceSeam T1 again)

CS-146's report: `test/sourceSeam.test.ts`, "T1, return to baseline … heap-growth oracle", failed under load (about 150) in its rounds 1 and 4 and passed alone. It is this item's T1.

## Note (2026-11-29, T1 again)

CS-413's report: T1, "return to baseline: rounds of puts, pushes, edits, labels", failed under load again and passed alone.

## Note (2026-11-29, from the flake sweep)

CS-1605's sweep adds `test/identity.test.ts` (lines 199 to 206 when found, a 32 MiB heap-growth bound): count copies (a spy on the string flattening or the chunked reads), or move the file to `unit-isolated`, as for sourceSeam and trustBoundary.
