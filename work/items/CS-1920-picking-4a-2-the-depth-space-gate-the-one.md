---
id: CS-1920
title: "Picking 4a-2: the depth-space gate, the one-buffer candidate list, the tie and overflow rules, and the hidden draw"
kind: work
state: planned
created: 2026-12-05
project: CS-191
needs: [CS-1919]
---

> **Planned** by the owner on 2026-12-05 through CS-1893 ("1: five pieces"). Source: CS-1609's design check (its item's "Design check (2026-12-05)" section, which lands on main when CS-1609 closes as the design-check item), against `docs/design/pick-query-service.md`'s step 4a. Engine paths are under `packages/core/src`.

## Done when

- The depth-space gate (its invariants, its compare under reverse-Z, a single-sample depth texture) and a one-buffer candidate list (counter, slot minimum and 16 records of 48 bytes, sharing the opaque layout's eighth storage buffer) sit in a pick-gate view bind group made once over pooled resources at the window's largest size, in every window variant, custom shaders' included. A layout-budget test builds the pick variants' layouts, a metadata shader's and a two-texture shader's included.
- The tie rule runs on the CPU, shared with rays. Overflow past 16 candidates follows raster order, documented, and the counter and slot minimum mark it in the raw hit.
- The hidden draw reports features a style hides.
- GPU safety: the counter's index is clamped to `MAX_PICK_CANDIDATES` (16) before the write, every loop over the records is bounded by that constant with an early `break`, and the Metal output is read with `scripts/dumpMsl.mjs` before the first browser run.
- Tests: a fake-GPU test of the candidate record (size, counter clamp, overflow), and Lab parity for coplanar features under the `gpu` lock. The handbook's "Picking a feature" is updated.
