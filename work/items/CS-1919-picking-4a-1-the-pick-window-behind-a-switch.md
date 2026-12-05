---
id: CS-1919
title: "Picking 4a-1: the pick window behind a switch, with window pipelines for every draw kind"
kind: work
state: done
created: 2026-12-05
project: CS-191
claimed_by: orch-11-CS-1919
---

> **Planned** by the owner on 2026-12-05 through CS-1893 ("1: five pieces"). Source: CS-1609's design check (its item's "Design check (2026-12-05)" section, which lands on main when CS-1609 closes as the design-check item), against `docs/design/pick-query-service.md`'s step 4a. Engine paths are under `packages/core/src`.

Today the pick window draws only triangle surfaces: `recordedIn(..., "pick")` (`render/world/surfaceKeys.ts`) leaves out stroke sets, blended batches, lines, points and billboards, and splats, section caps and the opaque pass's strokes have no window variant. Those picks come from the full-screen ID target, so the window can't replace it yet. Custom shaders already have window pipelines for triangle draws.

## Done when

- A context-time internal switch (off by default) routes every point and position pick through the window. With it on, the opaque pass masks the `rg16uint` ID target's writes and stores nothing in it (`storeOp: "discard"`), and post stages that read IDs refuse to attach, with an error naming the switch (the check's recommended choice; cheap to change).
- The invariant holds and a fake-GPU test checks it: with the switch on, no pick kind encodes the old `"pick"` compute pass or binds the ID target, including the pick-only tick for an idle view and picks through the globe's stand-in for translucent terrain.
- The window has pick pipelines for lines, points, billboards, stroke sets, the opaque pass's strokes, splats and blended draws (blended ones on the opaque layout), each with Lab parity against the ID target under the `gpu` lock, and a pick parity test covers a custom shader.
- Every new window variant goes through the per-draw constants, draw arguments and geometry submission seams (`test/seams.test.ts`), and says whether its keys join `SURFACE_KEYS` or are made on a first pick.
- The handbook's Tile selection tab, "Picking a feature", is updated.
