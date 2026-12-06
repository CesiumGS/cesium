---
id: CS-1934
title: "CS-1333: which glyph algorithm draws labels, at which sizes"
kind: decision
state: done
created: 2026-12-05
project: CS-190
decider: owner
answer: "3: Slug everywhere: A2, the coverage kernel after Slug, draws label glyphs at every size; one code path"
answered_at: 2026-12-06T00:20:35Z
answered_via: question-tool
answered_by: owner
needs: [CS-1938]
---

## Question

Which glyph algorithm should 2.0 build for label text: an MTSDF atlas (A3), exact outlines from quadratic curves on the GPU (A2), or both split by size?

CS-1333's spike (spikes/glyphs, merged 2026-12-05) measured both on the same labels (Cascadia Code, OFL) on the Apple M2, run 2026-12-05T16-22-11-698Z-apple-metal-3 at Dyno's default quiet bars, plus the first run 2026-12-05T12-57-18-943Z. Quality figures are deterministic readbacks. Can't tell: the NVIDIA RTX laptop GPU, GPU time above 32 px, msdfgen's own coloring at large sizes. Both distance functions were rewritten from the math (an outside source's license was unclear).

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. 1. A3 below a size, A2 above: A3 at 32 texels/em draws labels to about 32 px, A2 draws larger glyphs with Euclidean halos: the smallest atlas, but two code paths with pipelines per paint for each, and A2's cost above 32 px wasn't measured.
- B. 2a. A3 everywhere, two atlases: A 64 texels/em atlas beside the 32 one: about 4.3 to 4.7 times one 32 atlas's memory.
- C. 2b. A3 everywhere, one 64 texels/em atlas: One algorithm and code path; fill like A2's at every size measured, half the halo distance error of 32 texels/em; 3.3 to 3.7 times the 32 atlas's memory and 1.1 to 2.8 times its GPU time at 12 and 16 px.
- D. 3. A2 everywhere: Exact outlines at every size: 7 to 23 times A3's GPU time on fills at label density, 19 to 32 times with Euclidean halos.

Recommended: 2b. A3 everywhere, one 64 texels/em atlas. One algorithm and code path with quality like A2's at every size measured; option 1 only if the smaller atlas matters more than a second code path; option 3 is ruled out at label density by cost.

~~If unanswered by 2026-12-09T12:00:00Z: 2b.~~ Withdrawn: the owner held this decision for CS-1938 (below).

## Answer

The owner chose option 3 through the question tool on 2026-12-05, after CS-1938's round re-costed the options. Halos at label density (20,000 glyphs) are the open cost: Euclidean halos took 1 to 2.7 ticks there, and Slug's soft-glow method wasn't measured.

## Note (2026-12-05, held for a measurement)

Asked through the question tool, the owner said: "what about slug? that seems to perform well in my testing". A2 is the coverage kernel after Slug, measured only at label sizes and densities, mostly with halos. Offered a measurement round first, the owner chose "Measure again, then ask (Recommended)". CS-1938 is that round; this decision is asked again with its run.
