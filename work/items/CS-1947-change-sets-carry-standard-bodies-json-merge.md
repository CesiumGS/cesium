---
id: CS-1947
title: "Change sets carry standard bodies: JSON Merge Patch updates over GeoJSON Features, with the CRS in the envelope (CS-1942 A)"
kind: work
state: planned
created: 2026-12-05
project: CS-579
needs: [CS-1942]
---

> **Source:** CS-1942, answered A by the owner on 2026-12-05.

## Done when

- The change-set types (`docs/design/editing.md`, "Change sets"; built in CS-847) take standard bodies inside the engine's envelope: an update's `patch` is a JSON Merge Patch (RFC 7396) over a GeoJSON Feature; inserts carry GeoJSON Features (RFC 7946); vector geometry is GeoJSON geometry, with the CRS in the envelope.
- "Mesh" geometry, 64-bit `StableId`s, `before` values for undo, `overwrite` and base versions stay the engine's own, named in the note.
- Tests apply each update's patch with an independent JSON Merge Patch implementation and check each feature against GeoJSON's schema.
- `docs/design/editing.md` says so, and OGC JSON-FG's status is read and recorded with its date (a CRS on the feature replaces the envelope's when JSON-FG can carry it).
- `npm run surface` is rerun if the exports change.
