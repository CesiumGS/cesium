---
id: CS-1921
title: "Picking 4a-3: drill peels past the gate, and rectangle windows"
kind: work
state: planned
created: 2026-12-05
project: CS-191
needs: [CS-1920]
---

> **Planned** by the owner on 2026-12-05 through CS-1893 ("1: five pieces"). Source: CS-1609's design check (its item's "Design check (2026-12-05)" section, which lands on main when CS-1609 closes as the design-check item), against `docs/design/pick-query-service.md`'s step 4a. Engine paths are under `packages/core/src`.

## Done when

- Drill peels run past the gate: each peel is one more window pass whose depth floor is the gate's far edge, not the last layer's depth, so a coplanar second feature isn't skipped.
- Rectangle windows work, up to 256 pixels, and drill layers and rectangles reuse the pooled resources, so no bundle is re-recorded.
- Tests: fake-GPU tests of a peel past a coplanar second feature and of a 256-pixel window, and Lab parity under the `gpu` lock. The handbook's "Picking a feature" is updated.
