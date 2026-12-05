---
id: CS-1923
title: "Picking 4a-5: the window's A/B arms, the gate's verdict and reportHidden's default"
kind: work
state: planned
created: 2026-12-05
project: CS-191
needs: [CS-1919, CS-1920, CS-1921, CS-1922]
---

> **Planned** by the owner on 2026-12-05 through CS-1893 ("1: five pieces"). Source: CS-1609's design check (its item's "Design check (2026-12-05)" section, which lands on main when CS-1609 closes as the design-check item), against `docs/design/pick-query-service.md`'s step 4a. Engine paths are under `packages/core/src`.

## Done when

- Arms B (the window), B with the hidden draw, a 16-peel drill and a 256-pixel rectangle are measured against arm A on a quiet machine under the `benchmark` lock, with Lab parity for the switch's rendering change.
- The gate's verdict is stated: step 4b (CS-1610) goes ahead if B's `pickMs` p95 is within one tick of A's and its per-tick cost is no higher. If not, the switch stays off and a decision item for the owner is filed, which CS-1610 then needs.
- The default of `PickOptions.reportHidden`, and whether a hover picker skips the hidden draw, are set from the measurement.
- The handbook's "Picking a feature" states the verdict and the default.
