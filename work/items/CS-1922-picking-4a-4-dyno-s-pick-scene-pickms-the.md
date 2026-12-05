---
id: CS-1922
title: "Picking 4a-4: Dyno's pick scene, pickMs, the switch's tune setting, and arm A (today's path)"
kind: work
state: done
created: 2026-12-05
project: CS-191
claimed_by: orch-11-CS-1922
---

> **Planned** by the owner on 2026-12-05 through CS-1893 ("1: five pieces"). Source: CS-1609's design check (its item's "Design check (2026-12-05)" section, which lands on main when CS-1609 closes as the design-check item), against `docs/design/pick-query-service.md`'s step 4a. Engine paths are under `packages/core/src`.

## Done when

- Dyno has a pick scene (a synthetic large-table tileset and a dense city scene) and a `pickMs` metric, across the suite's schema, scenes, scorecard, report and views.
- The switch is set through an engine variant's `tune.` setting applied before `Engine.create` (for example `2.0+tune.pick.window=true`), extended to the scene the pick measurement uses.
- Arm A (today's full-screen ID target) is measured on a quiet machine under the `benchmark` lock, with its run ID cited.
- The suite's own tests cover the new metric, and the handbook's Dyno tab is updated.

## Result

Arm A's run is `2026-12-05T18-56-37-917Z-mac-apple` (measure handle m-2026-12-05T18-51-40-890Z-17e6): today's full-screen ID target, pick-table and pick-city, 3 repetitions each, on a quiet machine at the default bars.
