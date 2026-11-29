---
id: CS-1590
title: A tileset whose root has content always draws, or says why it draws nothing
kind: work
state: planned
created: 2026-11-29
project: CS-15
---

> **Planned** from a host application's finding, relayed on 2026-11-29.

A tileset whose top-level `geometricError` is 0 is never selected by the budgeted selection policy, even when its root has content: `requestsTotal` stays 0, with no warning and nothing in `undrawnReasons`. The underlying need is wider than this one case: a tileset that draws nothing should always say why.

## Done when

- A root with content is selected when its geometric error is 0 (it has nothing finer to refine to).
- Every tileset that is in a world and draws nothing has a reason in `undrawnReasons` (outside the view, below its error, budget, no content, and so on), with a test for each.
