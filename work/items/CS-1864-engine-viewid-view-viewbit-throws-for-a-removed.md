---
id: CS-1864
title: Engine.viewId(view); viewBit() throws for a removed or never-added view; Engine.create throws for maxViews above 32 (CS-1861)
kind: work
state: planned
created: 2026-12-05
project: CS-191
needs: [CS-1487, CS-1861]
---

> **Source:** CS-1861 (the owner, 2026-12-05), answers 1 to 3. Filed apart from CS-1487, which documents today's behavior with pinned tests, so its review and train aren't restarted.

## Done when

- `Engine.viewId(view)` returns a view's number, through the API review: `npm run surface` and an apiMoves fragment.
- `viewBit()` throws for a removed or never-added view, naming it, with a test.
- `Engine.create` throws for `maxViews` above 32, with a test.
- CS-1487's pinned tests and the TSDoc for `viewBit` and `maxViews` are updated to the new behavior.
- A changeset names the packages.
