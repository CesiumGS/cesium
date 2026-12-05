---
id: CS-1734
title: "Watertight terrain seams land: exact vertex placement, stitches built per seam in a worker, and no skirts inside the drawn set"
kind: work
state: done
created: 2026-12-02
project: CS-17
needs: [CS-1293, CS-1757]
claimed_by: orch-11-CS-1734
---

## Done when

- CS-1640's watertight build (`hitld/CS-1640-watertight-build` at 20551e4f7c) lands on today's main: every vertex placed bit for bit the same by every draw that holds it (whole-meter tile centers, a float32-exact grid, the eye offset summed first), and every drawn edge inside the drawn set stitched with the two tiles' own vertices, so there are no skirts there.
- Stitches are built per seam in a worker, not rebuilt from every drawn set on the page. A Dyno run measures the CPU per change of the drawn set before and after, against CS-1640's 8% to 21% of settle time.
- Skirts are switched off by one bit per edge in the draw record. The record goes back to its size before CS-1292 (176 bytes), or its growth is measured in Dyno.
- The terrain parity suites and the Zermatt scenes (CS-166) at ×1, ×4 and ×10, with shadows on and off, match A's image within CS-1640's bounds. The ×10 bands are gone, with no pinholes, and occlusion selects as many tiles as today's skirts. Run IDs are cited.
- GPU safety: stitch loops bounded by a constant, and indices clamped.

## Notes

The owner chose C on CS-1293 (2026-12-02), with CS-1640's run 2026-12-01T07-05-30-684Z-mac-apple (24 of 24 valid). The reason is the translucent globe: no skirts inside the drawn set.

Not decided here: picks on stitches, morphs across a seam and the border's edges (CS-1735).
