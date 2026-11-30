---
id: CS-1625
title: Dyno measures draw-removal cost with a load-and-unload run, after picking step 1
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-1472]
---

> **Planned** from CS-1606's review (picking step 1, merged 2026-11-29), relayed by orch-11.

Since CS-1606, removing a draw does work proportional to the world's live draws (the slot space and its hold). No run measures it yet.

## Done when

- A Dyno run loads and unloads tiles repeatedly at several world sizes (live draw counts across two orders of magnitude) and records the time per removal and per tick, against the base before CS-1606.
- The run IDs are cited, and the result says whether removal stays within a tick's budget at the largest size; if not, an item names the fix.

Needs CS-1472 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: The load-and-unload run measures draw removal; CS-1472 changes removal to return slot ranges, so the measure should follow it.
