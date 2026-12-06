---
id: CS-1938
title: "Glyph spike round: A2 tuned toward Slug's published method, measured without halos, above 32 px, under perspective and at lower glyph counts, for CS-1934"
kind: work
state: done
created: 2026-12-05
project: CS-190
claimed_by: orch-11-CS-1938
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

## Result

Dyno run `2026-12-05T19-01-24-496Z-apple-metal-3` (handle `m-2026-12-05T18-46-45-696Z-3003`), at Dyno's default quiet bars, on the Mac's Apple M2. The figures are in `spikes/glyphs/README.md`, as ratios and words.

**The tuning.** A2 now follows the paper's method more closely:

- Sorted bands in both directions with an early exit, which it already had.
- The band split, with a second list per band and a split location.
- Half a pixel of dilation, computed per vertex from the transform and the viewport.
- Two four-channel reads per curve.

What is new here, and what was not adopted, is in the README. This round's tuning copied no outside source code.

**The two rays' combination, rewritten (owner, 2026-12-05).** One line from CS-1333, on the main branch too, combined the two rays' coverages by following a public reference shader. The owner's answer was to rewrite it, not credit it. `coverage.wgsl`'s `combine` is now the spike's own rule, derived from the paper's idea (averaging the coverages from the two ray directions) and from a straight edge's exact coverage: the ray whose crossing is nearer is exact on the edge's flat middle, so each ray weighs as the other's distance to the eighth power. The derivation is in the shader and the README; no outside code or notice remains, and this branch's file replaces main's line on merge.

**What the run shows:**

- **A2's fill costs about 2.8 to 8.6 times A3's work at label density, net of the empty pass** (2.2 to 6.7 times the whole pass). A2's fill alone fits at 20,000 glyphs on this GPU: an eighth to two fifths of a tick.
- **Why the ratios fell since CS-1333's run (7 to 23 times):** A3-32's pass rose 1.4 to 3.1 times between the runs, which points to the timing method adding fixed cost. A2's fill took about the same time at 2,000 glyphs, and really got faster at 20,000 (0.2 to 0.4 times).
- **A2's Euclidean halos** take 9 to 44 times A3's pass, a seventh to two fifths of a tick at 2,000 glyphs and 1 to 2.7 ticks at 20,000. Its ray halos miss up to 19% of halo pixels. The soft glow was measured in the rewrite round (below).
- **The band split made no consistent difference to time**, and none to fill.
- **Above 32 pixels, A3 at 32 texels/em falls behind; A2 is the most accurate, improving with size.** At 128 pixels, A3-32's fill and halo are off by a whole unit of coverage at some pixels. A3 at 64 texels/em holds to 64 pixels and degrades at 128.
- **32 pixels is a fill threshold.** A3-32's halo error grows with size below it: its largest halo coverage error goes from about an eighth of a unit at 10 pixels to nearly half at 32.
- **On tilted labels, A2's fill beats A3's at small sizes,** at either atlas resolution, and A3's halos are off by up to a whole unit of coverage, while A2's Euclidean halos stay within 0.023.

**CS-1934 re-costed:** option 1 (A3 at 32 texels/em up to about 32 pixels, A2 above) was recommended, with option 3 (A2 everywhere) close: it wins on quality everywhere and its fill fits, and it loses only on halos at 20,000 glyphs. **The owner chose option 3 (2026-12-05): A2 at every size, one code path.** The README records the answer.

**Rewrite round: Dyno run `2026-12-06T00-38-40-712Z-apple-metal-3`** (handle `m-2026-12-06T00-30-30-105Z-68cc`), at default quiet bars, under the `gpu` lock, on the same Mac. A3's figures and the Euclidean halo's match the first run at every printed digit. The first size of each view (flat 10 px, tilted 12 px) moved slightly in every variant, including A3 and the rays' halo, which don't read `combine`; the cause isn't established, and the movement is at about the 7th significant digit for A3. The Euclidean halo's largest distance error at those sizes moved between 0.002 and 0.007 px, at a different worst pixel. Follow-up: try a much smaller term than 10⁻⁸ (around 10⁻²⁰), or a 0/0 guard, in `combine`, and re-measure.

- **The rewritten combination is more accurate than the old line at every size:** fill RMS 11 to 18% lower flat and 6 to 8% lower tilted, fewer pixels off by more than 0.1, and the largest error the same or lower except at 32 and 64 pixels flat (up 0.02 to 0.03, isolated pixels). No clear change in fill time.
- **The soft glow (the paper's section 6) is cheap but not a usable halo.** At 20,000 glyphs it takes a sixth to nine tenths of a tick: 4.0 to 8.4 times A3's work net of the empty pass, and a ninth to under three tenths of the Euclidean halo's pass. Its quality is about the rays' halo's: at 12 and 16 pixels, 16 to 23% of halo pixels are off by more than 0.1 flat and 34 to 44% tilted, some pixel is off by a whole unit at every size, and nothing reaches off a convex corner. **It doesn't close option 3's halo gap.** The Euclidean halo took 1 to 3.8 ticks at 20,000 glyphs in this run.

**Fix round (review of `89baa345b4`):** a credit for that line (since rewritten, above); net costs and the facts behind the fall since CS-1333; the 200-glyph, 16 px row; a cap of 16 em on the vertex dilation (`MAX_GROW_EM`; the timed scenes reach about 8 em, so no measured pixel changes); and the first sizing probe scaled by size². No new measurement.

**Can't tell:**

- the NVIDIA RTX laptop GPU;
- msdfgen's own coloring;
- the soft glow judged as a glow effect rather than as a halo;
- a better conversion of A3's distance under foreshortening;
- how a real scene mixes sizes and halos, which sets what halos cost under option 3.
