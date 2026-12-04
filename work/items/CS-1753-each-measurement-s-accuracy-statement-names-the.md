---
id: CS-1753
title: Each measurement's accuracy statement names the ITRF realization it rests on and carries Instant's time resolution as a term
kind: work
state: planned
touches: [packages/measure, packages/frames, packages/time, test, handbook/src/tabs]
created: 2026-12-04
project: CS-196
needs: [CS-1020, CS-1021]
---

> **Committed by the owner (2026-12-04), shaping CS-1159.** CS-1159's outcome says an accuracy figure can name what it rests on. CS-1020 and CS-1021 put the ITRF realization and Instant's resolution in documentation. Asked whether each measurement's own accuracy statement should carry them too, so a result says on its face which realization and what time resolution it rests on, the owner chose "Put them in each result".

## Done when

- **The realization.** A `Measurement`'s `AccuracyStatement` names the ITRF realization its Earth-fixed positions are in (the one CS-1020 settles), whenever either end is in the ITRF subtree. It's a named field, readable without parsing a note.
- **The time resolution.** The statement carries a term for Instant's resolution near the measurement's instant (the figure CS-1021 documents), sized as the relative velocity times that resolution, in meters, with its source and note like the other terms. It enters `accuracy.meters`'s root sum square.
- **Tests** cover a station-to-spacecraft measurement (the realization named, the term present and sized), a heliocentric one (no ITRF end, so no realization), and the term's size at two velocities.
- The measuring section of the frames handbook tab and the measuring notes describe both, with the tab's "checked" date. A changeset names the packages that change.

## Not decided here

- Whether other frames' realizations (DE440 for the Moon frames, say) are named the same way. This item names ITRF's only.
