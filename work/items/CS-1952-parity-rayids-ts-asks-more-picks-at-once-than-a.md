---
id: CS-1952
title: parity/rayIds.ts asks more picks at once than a view holds
kind: work
state: planned
created: 2026-12-05
project: CS-191
needs: [CS-1991]
---

> **Source:** orch-11, 2026-12-05, from CS-1919's work. It asks 256 picks at once, but `MAX_PENDING_PICKS` is 64, so the extra picks settle as "busy". It fails the same way on the base commit.

## Done when

- `parity/rayIds.ts` batches its picks under `MAX_PENDING_PICKS`, as `parity/pickWindow.ts` does, and no pick settles as "busy".
- The rayIds Lab suite's verdict is read before and after, and any change explained.

## Note (2026-12-05, from CS-1950)

CS-983's Lab verdicts found the rayIds page failing its own checks: the interior, edge and tie rows. The 256-picks-against-64 limit this item fixes is part of that. This item owns the whole row: under the owner's answer to CS-1950 ("A: merge, pin red rows (Recommended)"), CS-1991 holds it at today's value until this closes, and the row leaves that list, or its ceiling is reset, in this item's change. If the interior, edge and tie rows still fail once the pick limit is fixed, find why here.
