# Glyphs: the coverage kernel or a distance-field atlas (CS-1333)

A spike, a decision tool for the glyph kind of the vector path. It draws the same labels two ways, on raw WebGPU with no engine, against a float64 reference from the exact outline, and states quality, halos, GPU time and memory. The framing is [vector-drawing.md](../../docs/design/vector-drawing.md), section 4.4, and [vector-seam.md](../../docs/design/vector-seam.md), section 11: the spike chooses which algorithms are candidates for glyphs, and the size classes between them. Throwaway code: nothing in a package imports it, and it ships nothing.

## The two ways

- **A2, the coverage kernel over each glyph's outline.** `coverage.slang`'s words and ray test, ported to WGSL (`coverage.wgsl`), with Slug's antialiasing (Lengyel, JCGT 2017): each crossing counts by how far across the pixel it lies, along x over the glyph's rows record and along y over its columns record (the outline transposed, in the same words; a second use of the format, not a new version), each ray weighted by how near its nearest crossing is. A halo needs a distance. Two forms are measured: from the two rays (1 / sqrt(1/dx² + 1/dy²), free, but nothing off a convex corner), and Euclidean (every piece in the bands within reach, each piece's closest point by its cubic).
- **A3, a multi-channel distance field with the true distance in alpha (MTSDF), from an atlas.** Generated in float64 from the exact outline (`msdf.ts`, after msdfgen's README and Chlumský's thesis), RGBA8, ±0.3 em of range, at 32 and at 64 texels per em. The fill reads the median of red, green and blue; the halo reads alpha.

Both read the same outline: the font's contours with the interior pieces of overlapping contours removed (`geometry.ts`, `removeOverlaps`). Cascadia Code's static faces keep the overlaps of the variable source (a serif over its stem, a bowl over a stem, up to four deep in `@`). A2's winding doesn't need the removal (its antialiasing wasn't measured without it); its Euclidean distance and A3's field do, so a glyph table job would do it once for either.

## Data, settings and costs

- **Font:** Cascadia Code Regular (`apps/sandcastle/public/fonts/Cascadia_Code/static/`), under the SIL Open Font License 1.1, already in the repository with its license. 4,282 glyphs. No shaping: one line by advances, printable ASCII. The runtime's shaping item (CS-1326) adds the font labels will use.
- **Quality line:** `Wexford Quay 1042 & Rue d'Ivry (Kg@%)` at 10, 12, 16 and 64 pixels (the item's sizes) and at 24, 32 and 48 (to place a size threshold), each at four sub-pixel phases of the pen.
- **Reference** (`reference.ts`), computed on the CPU in float64:
  - fill: the glyph's area in each pixel under the nonzero rule, from the font's own contours: exact along x, and by the midpoint rule over 256 sub-scanlines along y (an error of at most about 0.002 per horizontal edge, corner or extremum of y in a pixel; zero elsewhere);
  - signed distance: the exact Euclidean distance from each pixel's center to the outline, negative inside;
  - halo of h pixels: 1 inside, else clamp(h + 0.5 − distance, 0, 1), the formula every method uses, so a halo's error is its distance's alone.
- **Quality figures:** coverage error per pixel over the pixels either touches, all four phases: RMS, the largest, and the share off by more than 0.1. Signed distance over the pixels whose exact distance is from −1 to the halo's width plus 1 pixel: mean and 99th percentile of the error, the largest, and the share where the method found no distance within reach.
- **GPU time:** one render pass of every glyph into a 1920 × 1080 RGBA8 target (premultiplied blending, text over halo), labels of two or three words at seeded random places, 2,000 and 20,000 glyphs at 12 and 16 pixels, halos of 0, 1 and 2 pixels. Timestamp queries at the pass's start and end. Methods interleave: 2 warm-up rounds, then 6 rounds of 8 passes each, rotating which method goes first; median and 90th percentile per pass.
- **Memory per font:** A2's words (both records) and A3's atlas (RGBA8) for the labels' characters, and for the whole font (A3's whole-font atlas is shelf-packed from the cells' sizes, not generated).
- **GPU safety:** every loop is bounded by a constant (256 pieces a band, 32 bands) and every index clamped; the Metal output was read with `dumpMsl.mjs` before the first browser run (no loop guards added by Tint). Every browser run took the `gpu` lock.

## Run it

Under the `gpu` lock: `npx @cesium/dyno lab glyphs`, or queued for a quiet machine with `npx @cesium/dyno measure start lab glyphs`. Opened by hand on your own server (`dyno serve start dyno`), `/spikes/glyphs.html` has a Run button and shows the labels each way. `node spikes/glyphs/dumpMsl.mjs coverage|field` prints the kernels' Metal. `test/glyphSpike.test.ts` checks the CPU halves: the words against the exact winding, the reference against exact areas, the overlap removal against the union, the field's signs.

## Results (Dyno run `2026-12-05T16-22-11-698Z-apple-metal-3`, 2026-12-05)

One Lab run through `dyno measure` (handle `m-2026-12-05T13-22-33-680Z-6f3a`), on the branch at commit `927c638a2b`, on the Mac's Apple M2 (Metal) in Microsoft Edge 158 (Chromium), headless, with no console errors. The run file is in `bench/results` (gitignored, kept on the measuring machine). All four quiet bars were at their defaults (GPU 15 percent; the measurement record says none was loosened). **Why this run is the cited one:** the first run (`2026-12-05T12-57-18-943Z-apple-metal-3`, commit `f0278de247`, GPU bar loosened to 45 percent because the system's video decode held the GPU busy) was made with the Euclidean distance function A2 used then, `sdBezier`. The fix round rewrote it from the math, because the license of the code it followed was unclear (`bezierDistance` in `coverage.wgsl`), and the new run measures the rewrite on a quiet GPU. Everything that doesn't touch that function is the same in both runs: fill quality, A3's halo errors and memory, to every digit, and A3's times within noise (about 0.8 to 1.1 times its first-run time). What moved is A2's Euclidean halo, in two ways, stated below: it is 4 to 7 times faster, and its largest distance error is larger. The quality and distance figures are deterministic readbacks, so load doesn't affect them. At 2,000 glyphs, A3's 90th percentile is up to 1.4 times its median in this run (up to 3.9 times in the first), so those time ratios are still the least certain. Times are given as ratios and in words, not milliseconds. The Euclidean-halo variants are submitted one pass at a time and the others eight to a command buffer (a Euclidean pass takes about a tick or more at label density); the spike's constants bound both.

**The NVIDIA RTX laptop GPU: can't tell.** The spike ran only on the Mac. `dyno lab glyphs` on the Windows laptop measures it; the follow-up is in the report.

### Fill quality

Coverage error against the reference, all four phases (RMS, largest, share of pixels off by more than 0.1):

| Size, px | A2 coverage kernel | A3, 32 texels/em   | A3, 64 texels/em  |
| -------- | ------------------ | ------------------ | ----------------- |
| 10       | 0.060, 0.30, 9.9%  | 0.063, 0.39, 10.7% | 0.061, 0.40, 9.9% |
| 12       | 0.053, 0.27, 6.9%  | 0.057, 0.43, 8.3%  | 0.055, 0.44, 7.7% |
| 16       | 0.044, 0.32, 4.4%  | 0.045, 0.35, 5.4%  | 0.044, 0.44, 4.8% |
| 24       | 0.034, 0.29, 2.3%  | 0.034, 0.39, 2.9%  | 0.033, 0.37, 2.4% |
| 32       | 0.029, 0.27, 1.6%  | 0.029, 0.40, 1.9%  | 0.027, 0.39, 1.5% |
| 48       | 0.023, 0.30, 0.8%  | 0.029, 0.61, 1.3%  | 0.022, 0.30, 0.7% |
| 64       | 0.019, 0.29, 0.6%  | 0.030, 0.72, 1.3%  | 0.021, 0.39, 0.5% |

- **At 10 to 16 pixels the two are alike.** A2 is equal or a little better on every figure, and the atlas's resolution makes almost no difference: what limits both is a stroke thinner than a pixel, which neither a single distance (A3) nor two rays (A2) resolve exactly.
- **From 48 pixels, the 32 texels/em atlas falls behind**: its RMS stops improving and its largest error doubles (corners rounded at 1.5 to 2 pixels a texel). A 64 texels/em atlas matches A2 there.
- The worst pixel is off by about 0.3 for A2 at every size, and by 0.4 to 0.7 for A3. A2's worst is where both rays meet thin features; A3's is at corners. The A3 generator here is simplified (see "The two ways"), so its errors are an upper bound on msdfgen's (msdfgen may do better).

### Halos and their signed distance

Error of the distance each halo reads, over the pixels from −1 to the halo's width plus 1 pixel (mean, 99th percentile, largest, in pixels):

- **A3 (alpha, the true distance):** at 10 to 16 pixels, mean 0.01 to 0.02, 99th percentile 0.10 to 0.17, largest 0.15 to 0.26 (32 texels/em); half that at 64 texels/em. At 64 pixels, 0.06, 0.48 and 0.97 at 32 texels/em; 0.03, 0.19 and 0.51 at 64. Halo coverage off by at most 0.22 at 10 to 16 pixels. At 24 and 32 pixels (32 texels/em): the 99th percentile is 0.20 and 0.24 pixels (about a quarter pixel at 32), the largest distance error 0.39 and 0.48, and the largest halo coverage error about 0.39 and 0.45.
- **A2 from its two rays:** finds no distance within reach for 1 to 8% of those pixels with 1 pixel halos and 2 to 14% with 2 pixel halos (the most at 10 pixels), where neither ray meets the outline within reach (off convex corners), so the halo is cut away there (coverage wrong by 1.0); its 99th percentile is 3 to 8 pixels off. Not usable for halos.
- **A2 Euclidean:** matches the reference at every size, with a mean error under 0.001 pixels and a 99th percentile under 0.003 (the float16 readback's step is about 0.004). The largest error is bigger than in the first run, which stayed within that step: 0.006 to 0.009 pixels at 10 to 16, 0.015 to 0.02 at 24 to 48, and 0.048 at 64 pixels, at isolated pixels (the largest halo coverage error is 0.002 through 32 pixels, 0.006 at 48 and 0.011 at 64). The first run's function, written after another source, had no such pixels; the rewrite's float32 cubic roots are the likely cause, not investigated. No pixel found no distance. Still far under A3's. CS-1691 (the Euclidean distance spike) can narrow or close on this. This is the Euclidean distance vector-seam.md, section 13, asks a spike for; here it is built and measured for glyphs.

### GPU time

Ratios of medians against A3 at 32 texels/em, same glyphs, same pass:

| Glyphs, size    | A2, no halo | A2, ray halos (1, 2 px) | A2, Euclidean halos (1, 2 px) | A3 at 64 texels/em (no halo) |
| --------------- | ----------- | ----------------------- | ----------------------------- | ---------------------------- |
| 2,000 at 12 px  | 7×          | 12×, 14×                | 19×, 26×                      | 1.1×                         |
| 2,000 at 16 px  | 12×         | 15×, 18×                | 20×, 29×                      | 1.1×                         |
| 20,000 at 12 px | 23×         | 19×, 17×                | 30×, 32×                      | 2.8×                         |
| 20,000 at 16 px | 20×         | 19×, 17×                | 24×, 26×                      | 1.7×                         |

At 20,000 glyphs of 16 pixels with 2 pixel halos, A3 at 32 texels/em takes under a tenth of a 60 Hz tick on this GPU; A2 with ray halos takes about a whole tick (0.8 to 1.1), and A2 with Euclidean halos about one and a half (1.5 to 1.7; the first run's function took about nine to ten). A halo adds almost nothing per fragment for A3: one more threshold on the same sample. But at label density it raises the pass time: at 20,000 glyphs, a 1 pixel halo makes A3 at 32 texels/em cost 1.5 to 1.7 times its pass without a halo, and a 2 pixel halo 2.0 to 2.4 times. That comes mostly from the quad growing by the halo's reach, and A2 pays the same growth (A2 with ray halos: 1.3 to 1.4 times and 1.7 to 1.8 times), so the ratios against A2 compare like with like. The A2 port reads a piece's eight words one at a time with clamped indices, where Slug reads two four-channel texels; how much a layout tuned for loads would recover is a can't-tell.

**Above 32 pixels the GPU time wasn't measured: can't tell.** The timed passes are at 12 and 16 pixels only.

### Memory per font

|                                               | A2 words (both records) | A3, 32 texels/em | A3, 64 texels/em |
| --------------------------------------------- | ----------------------- | ---------------- | ---------------- |
| The labels' characters (94 glyphs)            | 0.23 MB                 | 0.74 MB          | 2.4 MB           |
| The whole font (4,275 glyphs with an outline) | 12.7 MB                 | 31 MB            | 115 MB           |

The busiest band in the whole font lists 89 pieces, under the kernel's cap of 256, so no glyph would fall back. An atlas is usually filled with the glyphs a view uses, so the labels' row is the likelier cost. On the CPU, the fields cost about 90 times the words to make at 32 texels/em, and about 3.7 times more again at 64: a job either way.

## The decision asked

Which algorithms are candidates for the glyph kind, and the size classes between them (vector-seam.md, section 11):

1. **A3 at 32 texels/em below a size, A2 above it.** A3's atlas draws labels to about 32 pixels; A2 draws larger glyphs from the same outline records, with Euclidean halos. It builds both: two code paths, with pipelines per paint for each algorithm (vector-seam.md, section 12), A3's atlas job and A2's glyph records.
2. **A3 for all sizes**, in one of two variants:
   - (a) A second atlas at 64 texels/em beside the 32 one, for glyphs above about 32 pixels: about 4.3 to 4.7 times the memory of one 32 texels/em atlas (3.3 to 3.7 for the second, plus the first).
   - (b) One 64 texels/em atlas at all sizes. From the run, it matches A3-32's fill from 10 to 16 pixels, matches A2 at 48 and 64 pixels, has half the halo distance error, and costs 1.1 to 2.8 times A3-32's GPU time (at 12 and 16 pixels) and 3.3 to 3.7 times its memory.
3. **A2 for all sizes.** No atlas; 7 to 23 times A3's GPU time on fills at label density, and 19 to 32 times with usable (Euclidean) halos.

## Recommendation

The data now favors **option 2(b), one 64 texels/em atlas at all sizes**: one algorithm and one code path, fill like A2's by RMS at every size measured, half A3-32's halo distance error, for 3.3 to 3.7 times the atlas memory and 1.1 to 2.8 times A3-32's GPU time at 12 and 16 pixels. Its GPU time above 32 pixels was not measured, as A2's wasn't: the cost above 32 pixels is can't tell for every option, and "large text is rare" is an assumption, not a finding. Option 1 is the choice if A3-32's smaller atlas matters more than a second code path; it also rests on A2's cost above 32 pixels, which is unmeasured, and on that assumption. Option 3 is ruled out at label density by its cost (7 to 23 times A3's on fills, and 19 to 32 times with Euclidean halos, which is above a tick at 20,000 glyphs where A3 takes under a tenth) and, with ray halos, by its quality. The rewritten distance function narrowed the Euclidean gap from about 90 to 180 times to 19 to 32 times and doesn't change this ruling or the recommendation. A3 at 32 texels/em matches A2's fill to within 0.004 RMS through 32 pixels, and its halo's distance has a 99th percentile of about a quarter pixel at 32 pixels (the largest halo coverage error is 0.39 to 0.45 at 24 and 32 pixels). The decision is the owner's.

What this run can't tell: the NVIDIA RTX laptop GPU; GPU time above 32 pixels; how far msdfgen's own coloring and error correction would improve A3 at large sizes (which could move any threshold up); and how much a load-friendly layout of the words would narrow A2's cost. The whole-font row for A2's words is built from the raw outlines with their overlaps, so it is an upper bound (the labels' row has them removed).
