---
id: CS-1399
title: A removed view's bit is cleared from every view mask before its ID is reused
kind: work
state: planned
created: 2026-11-25
project: CS-191
---

> **A live bug on main, found by CS-572's review (2026-11-25), relayed by orch-11.** `Engine.removeView` frees a view's ID, and the next `addView` reuses it last in, first out, while items and draws keep the old bit in their view masks. So a new view inherits the removed view's visibility. The same missing generation is behind the "view 0's mask" bug. CS-1049's reframe gives view IDs a generation, and this item fixes the bug now.

## Done when

- A removed view's bit is cleared from every item's and draw's view mask before its ID can be reused (`Engine.ts` near lines 1584 and 1622-1627, `SceneItem.viewMask_`, `World.setViewMask`).
- A test removes a view, adds a new one that reuses the ID, and checks the new view shows only what it was given, on the fake device.
