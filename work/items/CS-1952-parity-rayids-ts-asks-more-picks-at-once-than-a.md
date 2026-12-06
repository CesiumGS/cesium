---
id: CS-1952
title: parity/rayIds.ts asks more picks at once than a view holds
kind: work
state: planned
created: 2026-12-05
project: CS-191
---

> **Source:** orch-11, 2026-12-05, from CS-1919's work. It asks 256 picks at once, but `MAX_PENDING_PICKS` is 64, so the extra picks settle as "busy". It fails the same way on the base commit.

## Done when

- `parity/rayIds.ts` batches its picks under `MAX_PENDING_PICKS`, as `parity/pickWindow.ts` does, and no pick settles as "busy".
- The rayIds Lab suite's verdict is read before and after, and any change explained.
