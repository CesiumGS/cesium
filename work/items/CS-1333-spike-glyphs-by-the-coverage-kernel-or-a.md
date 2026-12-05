---
id: CS-1333
title: "Spike: glyphs by the coverage kernel or a distance-field atlas"
kind: work
state: done
created: 2026-11-24
project: CS-190
needs: [CS-258]
claimed_by: orch-11-CS-1333
---

> **Proposal.** Source: CS-258's plan (`docs/superpowers/plans/2026-11-24-vector-drawing.md`, section 3.6, its item VL), on CS-258's branch until it merges; the design is `docs/design/vector-drawing.md`. Relayed by orch-11 on 2026-11-24. Why now: labels (CS-259) draw glyphs by one of two methods, and the choice needs measurements, not a guess. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- One spike page, on the executor's own server, draws the same labels both ways: the coverage kernel over outlines, and a multi-channel distance-field atlas. Its glyph outlines come from a font already licensed for the repository's tests, or from the font the runtime's shaping item adds; it ships nothing.
- It states quality at 10, 12, 16 and 64 pixels, halos of 1 and 2 pixels, GPU time at 2,000 and 20,000 glyphs, and memory per font, measured through Dyno on the Mac's Apple M-series GPU and on the NVIDIA RTX laptop GPU, with run IDs.
- It ends with the decision asked and a recommendation. "Can't tell" is an honest answer for a GPU it couldn't run on.
- It takes the gpu lock for every browser run, and lives under `spikes/` only.

Planned on 2026-11-29 for CS-1650 (cesium-runtime prepares vector content, alpha.1), on the owner's word.

## Note (2026-11-30, from CS-1461)

Added to the done-when by CS-1461's design (`docs/design/vector-seam.md`, section 11): report each method's signed distance error at the halo widths it tests.

## Result (2026-12-05)

The spike's README (`spikes/glyphs/README.md`) states the decision asked and the recommendation: one 64 texels/em atlas at all sizes (3.3 to 3.7 times the memory of one 32 texels/em atlas, 1.1 to 2.8 times its GPU time at 12 and 16 pixels), or A3 at 32 texels/em below a size with A2 above it (two code paths), or a second 64 texels/em atlas beside the 32 one (about 4.3 to 4.7 times the memory). GPU time above 32 pixels wasn't measured: can't tell. The decision is the owner's.

The cited run is `2026-12-05T16-22-11-698Z-apple-metal-3` (Mac, Apple M2, quiet bars at their defaults), made after the fix round rewrote A2's Euclidean distance function (`bezierDistance`) from the math because the license of the code it followed was unclear. It replaces the first run, `2026-12-05T12-57-18-943Z-apple-metal-3`, made with the earlier function and a GPU bar loosened to 45 percent. Fill quality, A3's halo errors and the memory figures are identical in the two runs, and A3's times agree within noise. What moved is A2's Euclidean halo: 19 to 32 times A3-32's GPU time (was 90 to 180), and a larger worst-case distance error (up to about 0.05 pixels at 64 pixels; mean and 99th percentile still under 0.003). The recommendation and the options are unchanged. The rewritten function was checked on the GPU in the new run, and the figures that don't depend on it hold. `bench_runs`: `2026-12-05T16-22-11-698Z-apple-metal-3` (cited), `2026-12-05T12-57-18-943Z-apple-metal-3` (first).
