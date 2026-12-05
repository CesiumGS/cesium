---
id: CS-1938
title: "Glyph spike round: A2 tuned toward Slug's published method, measured without halos, above 32 px, under perspective and at lower glyph counts, for CS-1934"
kind: work
state: planned
created: 2026-12-05
project: CS-190
---

> **Source:** the owner, 2026-12-05, on CS-1934 (which glyph algorithm draws labels). Asked, the owner said: "what about slug? that seems to perform well in my testing". CS-1333's spike (`spikes/glyphs/`) measured A2, the coverage kernel after Slug (Lengyel, JCGT 2017), only at 12 and 16 px with 2,000 and 20,000 glyphs, mostly with halos, which is where an atlas is strongest. The owner chose "Measure again, then ask".

## Done when

- A2 in `spikes/glyphs/` is tuned toward Slug's published method, from the paper and its public descriptions only: curves sorted within each band so the ray test exits early, both band directions, and dilation in the vertex shader. Every loop stays bounded by a constant and every index clamped (AGENTS.md's GPU safety rules); the Metal output is read with `scripts/dumpMsl.mjs` before the first browser run.
- Run as a Dyno measurement at default quiet bars, A2 against A3 at 32 and 64 texels/em:
  - fill without halos, and with halos as before;
  - sizes 12, 16, 32, 64 and 128 px, and labels under perspective (tilted toward the horizon);
  - glyph counts of 200, 2,000 and 20,000.
- CS-1934's options are costed again from the run, option 1 (the atlas below a size, A2 above) above all, with the size threshold the data supports, and the decision goes back to the owner.
- No outside source code is copied; the README says what is from the paper and what is new.
