---
id: CS-1980
title: "Dyno's In progress lists an item once: a claim on its merge-check or replay branch folds into the item's row"
kind: work
state: planned
created: 2026-12-05
project: CS-18
---

> **Source:** the owner's check of CS-561 on 2026-12-05. Dyno's Work page showed CS-57 twice under In progress, because `hitld work claims` reports two claims on it: one on `hitld/CS-57-naga-pinned`, and one on `hitld/CS-57-merge-check`, the orchestrator's merge-check copy.

## Done when

- In progress shows one row per item. Claims on the item's merge-check or replay branches fold into that row, and the row says the item is being merged when one of them exists.
- A real double claim (two work branches) still shows, marked as a double claim.
- A test covers both cases with fixture claims.
