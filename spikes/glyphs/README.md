# Glyphs: the coverage kernel or a distance-field atlas (CS-1333, CS-1938)

A spike, a decision tool for the glyph kind of the vector path. It draws the same labels two ways, on raw WebGPU with no engine, against a float64 reference from the exact outline, and states quality, halos, GPU time and memory. The framing is [vector-drawing.md](../../docs/design/vector-drawing.md), section 4.4, and [vector-seam.md](../../docs/design/vector-seam.md), section 11: the spike chooses which algorithms are candidates for glyphs, and the size classes between them. Throwaway code: nothing in a package imports it, and it ships nothing. CS-1333 built it; CS-1938 tuned A2 toward Slug's published method and measured both again at more sizes, densities and views, for the owner's decision (CS-1934), which chose A2 at every size.

## The two ways

- **A2, the coverage kernel over each glyph's outline.** `coverage.slang`'s ray test, ported to WGSL (`coverage.wgsl`), with Slug's antialiasing: each crossing counts by how far across the pixel it lies (Lengyel, JCGT 2017, equation 3), along x over the glyph's rows record and along y over its columns record (the outline transposed). The paper says the coverages from the two ray directions are averaged; the spike combines them by its own rule, derived below ("The two rays' combination"). Since CS-1938 it follows the paper's method more closely (the next section). A halo needs a distance. Three forms are measured: from the two rays (1 / sqrt(1/dx² + 1/dy²), free, but nothing off a convex corner), Euclidean (every piece in the bands within reach, each piece's closest point by its cubic, measured on screen), and the paper's soft glow (section 6: the pixel's footprint inflated so the coverage blurs, read back as a distance; see "The soft glow").
- **A3, a multi-channel distance field with the true distance in alpha (MTSDF), from an atlas.** Generated in float64 from the exact outline (`msdf.ts`, after msdfgen's README and Chlumský's thesis), RGBA8, ±0.3 em of range, at 32 and at 64 texels per em. The fill reads the median of red, green and blue; the halo reads alpha. Distances turn from em into pixels by the pixel's footprint along the distance's direction (the screen gradient of alpha), which is the em size for a flat label and stays right for a straight edge under any foreshortening.

Both read the same outline: the font's contours with the interior pieces of overlapping contours removed (`geometry.ts`, `removeOverlaps`). Cascadia Code's static faces keep the overlaps of the variable source (a serif over its stem, a bowl over a stem, up to four deep in `@`). A2's winding doesn't need the removal (its antialiasing wasn't measured without it); its Euclidean distance and A3's field do, so a glyph table job would do it once for either.

Both draw one quad per glyph from the same vertex shader (`common.wgsl`): each glyph carries a 3 × 3 homography from em to pixels (`view.ts`), so flat labels, tilted labels and labels under perspective take the same path, and the quad is dilated in the vertex shader by the same rule for both.

## A2 tuned toward Slug's published method (CS-1938)

The owner asked about Slug after CS-1333's run, so A2 was tuned toward the method as Lengyel published it: the paper (Lengyel, "GPU-Centered Font Rendering Directly from Glyph Outlines", JCGT 6(2), 2017) and his public description of dynamic dilation (the "Dynamic Glyph Dilation" post on his blog, 2019). The spike follows those two and no outside source code.

**From the paper:**

- **Each crossing counted by how far across the pixel it lies** (section 3, equation 3): a crossing at x along the ray adds clamp(0.5 + x / w), signed by the piece's direction, where w is the pixel's width.
- **Two rays, one along each axis, whose coverages are averaged** (section 3). The paper states the idea; how the two are combined here is the spike's own (the next section but one).
- **Sorted bands with an early exit** (section 3, equation 4): each band lists its curves by descending largest x, and the loop stops at the first curve wholly more than half a pixel behind the pixel. CS-1333's port already did this, in both band directions (the rows record, rays along x; the columns record, rays along y).
- **The band split** (section 3, figure 3, equations 5 and 6; the layout in figure 5): each band also lists its curves by ascending smallest x, with a split location in its header. A pixel below the split fires its ray toward −x over that second list, with each crossing's contribution negated, so a pixel near either side of a glyph walks few curves. The paper makes it an option for text known to be drawn large, since it adds divergence at small sizes; here it is a switch (`bandSplit`), measured both ways.
- **Half a pixel of dilation** (section 3): the quad grows by half a pixel for a fill, so every partly covered pixel is shaded and no more. CS-1333 grew it by one pixel, and by the halo plus one pixel with a halo; both methods now grow by half a pixel, and by the halo plus half a pixel (a halo's coverage is zero from there out).
- **Two four-channel reads a curve** (section 4): a piece's eight words start on a 16-byte boundary and are read as two four-float loads, where CS-1333's port read eight words one at a time.

**From the public description of dynamic dilation:** the dilation is computed per vertex in the vertex shader, from the transform and the viewport, so it is half a pixel on screen at any scale and under perspective.

**New here, from neither source:**

- The combination of the two rays' coverages (below).
- The soft glow's distance read-back: the blurred coverage read as a signed distance, reach · (1 − 2 g) (below).
- The vertex shader moves each edge of the glyph's box out by the reach measured on screen, per axis, from the inverse of the homography's Jacobian at the corner. That is exact for an affine map and first order under perspective (`test/glyphSpike.test.ts` checks both against the float64 twin in `view.ts`).
- The pixel's footprint is the Jacobian of em by pixels, from em's derivatives across the screen, and each ray antialiases over the length of that Jacobian's row across its own edges, so a foreshortened glyph keeps a one-pixel ramp on screen.
- The Euclidean distance is measured in pixels: each piece is mapped to the screen by the footprint's inverse before its closest point is found, so a halo keeps its width on screen when the glyph is foreshortened.
- The split location is the median of the band's pieces' x midpoints (the paper says "roughly corresponding to the median position" of the band's curves).
- The words are the spike's own: a band's record has a fourth word (the split), and its list is doubled. `coverage.slang`'s words, which trims read, are unchanged; vector-drawing.md, section 4.4, already says the words get a version if glyphs need a change to the bands.

**Not adopted, and why:** the paper's root classification (its eight classes and lookup constant), which reads curves that aren't monotone, since the words split pieces at their extrema as `coverage.slang` does; its corner-clipped polygons (section 3, an option it says helps at large sizes and costs at small ones); 16-bit floats for control points (the spike keeps float32); supersampling; and its effects (section 6), apart from the soft glow below.

**Provenance of the combination.** An earlier version of this spike (CS-1333, and this branch until 2026-12-05) combined the two rays by a line that followed a public reference shader. At the owner's request (2026-12-05), that line was rewritten from the paper and first principles, with no outside code, and the earlier credit was removed with it, since no outside code remains.

## The two rays' combination

The paper says the coverages from the two ray directions are averaged. A plain average is wrong by up to a quarter of a unit at an edge along an axis: one ray ramps across the edge and the other reads only inside or outside. The spike's rule (`combine` in `coverage.wgsl`) comes from a straight edge:

- Take an edge with unit normal (nx, ny) at a distance d from the pixel's center. The ray along x meets it at d / |nx| and reads clamp(0.5 + d / |nx|); the ray along y meets it at d / |ny|.
- The pixel's exact covered area, as d varies, is the pixel projected on the normal: a trapezoid. Its flat middle has height 1 / max(|nx|, |ny|) while |d| ≤ ||nx| − |ny|| / 2. There the exact coverage is 0.5 + d / max(|nx|, |ny|): the coverage of the ray nearer the normal's direction, alone.
- That ray is the one whose crossing is nearer, since the two distances are in the ratio |ny| / |nx|. So the nearer crossing picks the ray.
- Choosing outright jumps where the two rays see different pieces (corners, curves). So each ray weighs as the other's distance to the eighth power: wx = ty⁸ / (tx⁸ + ty⁸), with each distance in pixels (in units of the ramp) and capped at 2, where both rays read their winding and agree. Where the distances match, a straight edge gives both rays the same coverage, so the blend is continuous and adds no error there: both rays read the same at 45°, though neither is exact there.
- A CPU check against exact areas, run during the rewrite and not kept (it isn't committed, so these figures are unverified; `test/glyphSpike.test.ts` has only the square's exact area) (straight edges at every angle, disks of 0.7 to 16 pixels, rectangles thinner and wider than a pixel) put the eighth power's RMS error within about 6% of choosing outright, and lower at a square's corners. A plain average's RMS was about three times higher on straight edges, and 1.2 to 4 times on disks, and the second power's a fifth to a third higher than the eighth's.

It costs a few multiplies and one divide a pixel, and no loop.

## The soft glow

The paper's section 6 makes effects by inflating the pixel's footprint: the same coverage computed over a wider ramp is a blurred glyph, which draws as a glow or, offset, a drop shadow. The spike measures it as a halo (`distanceMode` 2):

- Each ray counts its crossings a second time in the same walk, over a ramp `reach` pixels either side of the edge (for a halo of h pixels, reach is h + 0.5, the quad's dilation). The walk's early exit already stops at `reach`, so the glow adds one clamp and one add per crossing.
- The two rays' blurred coverages are combined by the same rule, with each distance in units of the wider ramp.
- The blurred coverage g is read back as a signed distance, reach · (1 − 2 g) pixels, exact for a straight edge perpendicular to the ray, and the halo is drawn from it by the same formula as every method's. So its quality figures compare directly with the Euclidean halo's.
- What it can't do: a blur of a stroke thinner than its ramp never reaches full coverage, so it reads that stroke as farther away than it is; and a ray meeting an edge at a slant reads the distance along the ray, longer than the edge's true distance by up to √2 at 45°.
- In the quality pass, each halo reads its own glow (a ramp of 1.5 pixels for the 1 pixel halo, 2.5 for the 2 pixel one), as drawn. The signed distance figures use a ramp of 3 pixels, the quality pass's reach.

## Data, settings and costs

- **Font:** Cascadia Code Regular (`apps/sandcastle/public/fonts/Cascadia_Code/static/`), under the SIL Open Font License 1.1, already in the repository with its license. 4,282 glyphs. No shaping: one line by advances, printable ASCII. The runtime's shaping item (CS-1326) adds the font labels will use.
- **Quality line:** `Wexford Quay 1042 & Rue d'Ivry (Kg@%)` flat at 10, 12, 16, 24, 32, 48, 64 and 128 pixels, and tilted at 12, 16, 32 and 64, each at four sub-pixel phases of the pen. A tilted label is the local affine map of a label lying on the ground seen at a slant: its height foreshortened to half and sheared by a quarter of its size (seen off the view's center). The depth change across one label isn't in it; the timed perspective scene has it.
- **Reference** (`reference.ts`), computed on the CPU in float64, in pixel space on the outline mapped by the label's affine map:
  - fill: the glyph's area in each pixel under the nonzero rule, from the font's own contours: exact along x, and by the midpoint rule over 256 sub-scanlines along y (an error of at most about 0.002 per horizontal edge, corner or extremum of y in a pixel; zero elsewhere);
  - signed distance: the exact Euclidean distance on screen from each pixel's center to the outline, negative inside;
  - halo of h pixels: 1 inside, else clamp(h + 0.5 − distance, 0, 1), the formula every method uses, so a halo's error is its distance's alone.
- **Quality figures:** coverage error per pixel over the pixels either touches, all four phases: RMS, the largest, and the share off by more than 0.1. Signed distance over the pixels whose exact distance is from −1 to the halo's width plus 1 pixel: mean and 99th percentile of the error, the largest, and the share where the method found no distance within reach.
- **GPU time:** every glyph into a 1920 × 1080 RGBA8 target (premultiplied blending, text over halo), labels of two or three words at seeded random places, at 200, 2,000 and 20,000 glyphs and 12, 16, 32, 64 and 128 pixels, with halos of 0, 1 and 2 pixels. 20,000 glyphs at 64 and 128 pixels are left out: they would cover the view many times over, which no label scene does (the page keeps glyphs × size² to at most 2,000 × 128²). Two views: flat, and lying on the ground under perspective (the camera pitched down 25° with a 50° vertical field of view, so the horizon is the view's top edge; labels from where glyphs are twice the case's size, at the bottom, to where they are a quarter of it). A2's fill reads no distance, so its no-halo rows are the fill alone, with and without the band split; its halo rows are Euclidean (the rays' halo isn't usable: see below). Methods interleave: 2 warm-up rounds, then 6 rounds of 8 passes each, rotating which method goes first; median and 90th percentile per pass, by timestamp queries.
- **Short submits** (CS-1333's rule): a timed pass is drawn in chunks of glyphs, each its own render pass, so no submit holds the GPU for long. A probe sizes the chunks toward about 4 ms each, the warm-up rounds size them again, and a submit holds as many chunks as fit in about 4 ms, at most 8. These are aims, not bounds: at the 90th percentile a chunk took up to about twice the aim, and the first probe (1,024 glyphs at every size in this run) held one submit for about three times it at 2,000 glyphs of 128 pixels, by the pass's median. The page now scales the probe by size² above 16 pixels, which changes no case at 12 or 16 pixels. A pass's time is the sum of its chunks', less the extra loads and stores of the target that chunking adds (an empty pass's, timed in each case).
- **Memory per font:** A2's words (both records) and A3's atlas (RGBA8) for the labels' characters, and for the whole font (A3's whole-font atlas is shelf-packed from the cells' sizes, not generated).
- **GPU safety:** every loop is bounded by a constant (256 pieces a band, 32 bands) and every index clamped. Since this fix round, the quad's growth is capped at 16 em per edge (`common.wgsl` `MAX_GROW_EM`): a glyph seen nearly edge-on would otherwise grow without bound. The timed ground view reaches about 8 em (far labels with a 2 pixel halo), so the cap changes no measured pixel. An engine port needs a cap like it, or a cull of near edge-on glyphs. The Metal output was read with `dumpMsl.mjs` before the first browser run of each round (no loop guards added by Tint), and again after the cap. Every browser run took the `gpu` lock.

## Run it

Under the `gpu` lock: `npx @cesium/dyno lab glyphs`, or queued for a quiet machine with `npx @cesium/dyno measure start lab glyphs`. Opened by hand on your own server (`dyno serve start dyno`), `/spikes/glyphs.html` has a Run button and shows the labels each way. `node spikes/glyphs/dumpMsl.mjs coverage|field` prints the kernels' Metal (read again for this round's `combine` and soft glow before the run: its loops are bounded by constants, with no loop guards added). `test/glyphSpike.test.ts` checks the CPU halves: the words against the exact winding, both of a band's lists against each other, the reference against exact areas (flat and under an affine map), the overlap removal against the union, the field's signs, the vertex dilation's twin and the ground view.

## The rewrite round's run (Dyno run `2026-12-06T00-38-40-712Z-apple-metal-3`)

One Lab run through `dyno measure` (handle `m-2026-12-06T00-30-30-105Z-68cc`), under the `gpu` lock, on the same Mac, browser and settings as the run below, with all four quiet bars at their defaults and no console errors. It measured this round's two changes: the rays' combination rewritten (`combine`) and the soft glow added. A3's figures and A2's Euclidean halo figures match the run below at every printed digit, as they should, since neither reads `combine`, with one exception: the first size of each view (flat 10 px, tilted 12 px) moved slightly in every variant, including A3 and the rays' halo, which don't read `combine`. The cause isn't established, and the movement is at about the 7th significant digit for A3. The Euclidean halo's largest distance error at those sizes moved between 0.002 and 0.007 px, at a different worst pixel. The A2 column of the fill tables below is from this run.

**The rewritten combination is more accurate than the old line at every size.** RMS error against the reference, old line to new:

| Size, px | Flat         | Tilted       |
| -------- | ------------ | ------------ |
| 10       | 0.060, 0.053 |              |
| 12       | 0.053, 0.048 | 0.078, 0.073 |
| 16       | 0.044, 0.039 | 0.064, 0.059 |
| 24       | 0.034, 0.030 |              |
| 32       | 0.029, 0.025 | 0.044, 0.040 |
| 48       | 0.023, 0.019 |              |
| 64       | 0.019, 0.016 | 0.030, 0.027 |
| 128      | 0.013, 0.011 |              |

- RMS fell by 11 to 18% flat (more at larger sizes) and by 6 to 8% tilted.
- The share of pixels off by more than 0.1 fell or held at every size: from 9.9% to 8.4% at 10 pixels flat, and from 17.1% to 14.7% at 12 pixels tilted.
- The largest error held or fell at 10 of the 12 sizes. At 32 and 64 pixels flat it rose by 0.02 to 0.03 (to 0.31), at isolated pixels.
- Its cost is a few multiplies and a divide a pixel. The fill's time made no clear change: A2's fill is 1.1 to 4.8 times A3-32's pass at 2,000 and 20,000 glyphs in this run, against 2.2 to 6.7 in the run below, and runs of the same case differ by more than that between runs.

**The soft glow is cheap, but it isn't a usable halo.** Against the Euclidean halo, in this run:

- **Quality:** about as poor as the rays' halo. At 12 and 16 pixels, 16 to 23% of halo pixels are off by more than 0.1 flat, and 34 to 44% tilted; some pixel is off by a whole unit at every size; and it finds no distance within reach for 8 to 22% of the distance pixels at 10 to 16 pixels (2.6 to 14% at 24 to 64 pixels, and 1 to 6% at 128). The Euclidean halo is off by at most 0.05 anywhere and misses almost none: 25 of 201,124 distance pixels at 128 pixels flat (2 px halo), and 1 at tilted 12 pixels.
- **Why:** it is a blur of the two rays, so it shares their blind spot: a pixel off a convex corner, diagonally, meets the outline on neither ray and gets no glow. A blurred stroke thinner than the ramp never reaches full coverage, so it reads as farther away than it is, and a slanted edge reads its distance along the ray, longer than the true one.
- **Cost:** at 20,000 glyphs, a sixth to nine tenths of a tick on this GPU: 4.0 to 8.4 times A3-32's work net of the empty pass (3.5 to 7.2 times the whole pass), 0.8 to 2.0 times A2's fill alone, and a ninth to under three tenths of the Euclidean halo's pass. At 2,000 glyphs, a twenty-fifth to about half a tick, and 2.2 to 8.3 times A3-32's work net where that can be told (32 pixels and up).
- **So it doesn't close option 3's halo gap.** Its cost would fit at label density, but its halos are wrong where halos matter most, at small sizes and on tilted labels. As a soft glow effect, judged by eye rather than as a halo, it wasn't measured: no reference blur was computed.
- In the same run, the Euclidean halo took 1 to 3.8 ticks at 20,000 glyphs (1 to 2.7 in the run below), so its cost at label density still stands. That rise is run-wide drift: A3-32, whose kernel didn't change, ran 1.16 times slower by geometric mean at 20,000 glyphs and 1.24 times at 2,000; the Euclidean halo's rows moved both ways (0.46 to 2.04 times); and the load average at the start was about 9 against about 4.

## Results (Dyno run `2026-12-05T19-01-24-496Z-apple-metal-3`, 2026-12-05)

One Lab run through `dyno measure` (handle `m-2026-12-05T18-46-45-696Z-3003`), on the branch at commit `80d47b6e6a`, on the Mac's Apple M2 (Metal) in Microsoft Edge 158 (Chromium), headless, with no console errors. All four quiet bars were at their defaults (GPU 15 percent); the measurement record says none was loosened. The run file is in `bench/results`, which is gitignored and kept on the measuring machine. Quality and distance figures are deterministic readbacks, so load doesn't move them. Times are given as ratios and in words, not milliseconds.

**CS-1333's runs.** The earlier runs (`2026-12-05T12-57-18-943Z-apple-metal-3` and `2026-12-05T16-22-11-698Z-apple-metal-3`) measured A2 before this tuning, at 12 and 16 pixels only. The flat fill figures and A3's halo figures below match the second of them to every digit at the sizes both measured. The band split leaves A2's fill unchanged to every digit, as it should, since both lists count the same crossings.

**The NVIDIA RTX laptop GPU: can't tell.** The spike ran only on the Mac. `dyno lab glyphs` on the Windows laptop measures it.

### Fill quality

Coverage error against the reference, over all four phases. Each cell gives the RMS, the largest error, and the share of pixels off by more than 0.1. A2's column is from the rewrite round's run (above), with the rewritten combination; A3's are the same in both runs.

| Flat, px | A2 coverage kernel | A3, 32 texels/em   | A3, 64 texels/em  |
| -------- | ------------------ | ------------------ | ----------------- |
| 10       | 0.053, 0.30, 8.4%  | 0.063, 0.39, 10.7% | 0.061, 0.40, 9.9% |
| 12       | 0.048, 0.26, 6.0%  | 0.057, 0.43, 8.3%  | 0.055, 0.44, 7.7% |
| 16       | 0.039, 0.32, 3.8%  | 0.045, 0.35, 5.4%  | 0.044, 0.43, 4.8% |
| 24       | 0.030, 0.29, 2.2%  | 0.034, 0.39, 2.9%  | 0.033, 0.37, 2.4% |
| 32       | 0.025, 0.31, 1.4%  | 0.029, 0.40, 1.9%  | 0.027, 0.39, 1.5% |
| 48       | 0.019, 0.30, 0.8%  | 0.029, 0.61, 1.3%  | 0.022, 0.30, 0.7% |
| 64       | 0.016, 0.31, 0.5%  | 0.030, 0.72, 1.3%  | 0.021, 0.39, 0.5% |
| 128      | 0.011, 0.25, 0.2%  | 0.041, 1.00, 3.4%  | 0.025, 0.64, 1.5% |

| Tilted, px | A2 coverage kernel | A3, 32 texels/em   | A3, 64 texels/em   |
| ---------- | ------------------ | ------------------ | ------------------ |
| 12         | 0.073, 0.32, 14.7% | 0.102, 0.41, 27.1% | 0.103, 0.43, 27.1% |
| 16         | 0.059, 0.33, 10.0% | 0.083, 0.40, 18.7% | 0.084, 0.41, 19.0% |
| 32         | 0.040, 0.33, 3.9%  | 0.050, 0.37, 6.4%  | 0.048, 0.38, 5.6%  |
| 64         | 0.027, 0.30, 1.8%  | 0.033, 0.57, 1.9%  | 0.027, 0.38, 1.4%  |

- **Flat, from 10 to 32 pixels, the two methods are alike.** A2 is a little better on almost every figure (A3 at 64 texels/em has a hair fewer pixels off at 48 pixels), and the atlas's resolution makes almost no difference.
- **Above 32 pixels, the 32 texels/em atlas falls behind, and at 128 pixels it fails.** At 48 pixels its largest error doubles. At 128 pixels some pixel is wrong by a whole unit of coverage, and 3.4% of pixels are off, against 0.2% for A2. A 64 texels/em atlas holds out to 64 pixels and degrades at 128 (largest error 0.64). A2 improves steadily with size. Its outline is exact, but its coverage isn't: at 128 pixels its largest error is still about a quarter of a unit (0.25).
- **On tilted labels, A2 is better at small sizes, and the atlas's resolution doesn't help A3.** At 12 and 16 pixels, A3 has about two fifths more RMS error than A2, and about 85% more pixels off by over 0.1, at either resolution. A single distance sample can't antialias a footprint that is twice as tall as it is wide on the glyph. A2's rays antialias each axis over its own footprint.
- The A3 generator here is simplified (see "The two ways"), so its errors are an upper bound on msdfgen's.

### Halos and their signed distance

This section gives the error of the distance each halo reads, over the pixels from −1 to the halo's width plus 1 pixel. Each figure set is the mean, the 99th percentile and the largest error, in pixels.

- **A2 Euclidean:**
  - Flat or tilted, at every size, the mean error is under 0.001 pixels and the 99th percentile is at most 0.003 (the float16 readback's step is about 0.004).
  - The largest error is at isolated pixels: about 0.017 or less through 32 pixels, 0.02 to 0.05 at 48 and 64 pixels, and 0.2 at 128 pixels.
  - The largest halo coverage error is 0.023 or less through 64 pixels, and 0.05 at 128.
  - Almost no pixel found no distance: 25 of 201,124 distance pixels at 128 pixels flat (2 px halo), and 1 at tilted 12 pixels.
- **A3, flat (alpha, the true distance):**
  - At 32 texels/em, the 99th percentile is 0.10 to 0.17 pixels from 10 to 16 pixels, 0.24 at 32, 0.36 at 48, 0.48 at 64 and 0.97 at 128.
  - Its largest halo coverage error grows with size too: about an eighth of a unit at 10 pixels (0.13), 0.22 at 16, nearly half at 32 (0.45), 0.72 at 48 and 0.94 at 64.
  - At 128 pixels, the halo is wrong by a whole unit of coverage at some pixel.
  - At 64 texels/em, the error is about half that or less, and 0.41 at 128 pixels.
- **A3, tilted:**
  - At 12 to 64 pixels, the 99th percentile is 0.5 to 1.1 pixels and the largest error 1.3 to 3 pixels, at both resolutions.
  - The largest halo coverage error is 0.7 to 1.0, so some halo pixels are wholly wrong.
  - This is the atlas's distance itself, not its resolution. A distance in em turns into one on screen exactly only along a straight edge under foreshortening, not at corners. The spike converts it along the screen gradient of alpha, which is the best a single sample offers. A better conversion could narrow this: can't tell.
- **A2 from its two rays:** finds no distance within reach for up to 19% of those pixels (under 1% at best), so its halos aren't usable, as in CS-1333's run. Its rows are kept for quality and not timed.

### GPU time

The figures are ratios of medians against A3 at 32 texels/em, with the same glyphs in the same pass. Each cell gives the flat view, then the ground view under perspective. Fills have no halo. Halos are A2's Euclidean halos, against A3's alpha.

| Glyphs, size    | A2 fill    | A2 fill, no band split | A2, 1 px halo | A2, 2 px halo | A3, 64 texels/em (fill) |
| --------------- | ---------- | ---------------------- | ------------- | ------------- | ----------------------- |
| 200 at 12 px    | 1.2×, 1.2× | 1.3×, 1.1×             | 2.4×, 3.0×    | 4.5×, 3.3×    | 1.0×, 1.0×              |
| 200 at 16 px    | 1.0×, 0.9× | 0.9×, 0.9×             | 4.1×, 2.5×    | 2.5×, 4.5×    | 0.7×, 1.0×              |
| 200 at 32 px    | 1.1×, 1.6× | 1.1×, 1.5×             | 3.0×, 2.7×    | 2.6×, 7.1×    | 1.0×, 0.8×              |
| 200 at 64 px    | 2.4×, 2.7× | 1.3×, 2.9×             | 3.3×, 4.7×    | 7.9×, 5.2×    | 0.8×, 1.0×              |
| 200 at 128 px   | 1.6×, 1.8× | 1.8×, 2.0×             | 4.2×, 7.9×    | 3.1×, 4.6×    | 1.0×, 1.0×              |
| 2,000 at 12 px  | 2.5×, 2.2× | 2.4×, 2.1×             | 14×, 14×      | 14×, 24×      | 1.2×, 1.0×              |
| 2,000 at 16 px  | 3.9×, 2.2× | 3.8×, 2.1×             | 13×, 22×      | 19×, 22×      | 1.3×, 0.8×              |
| 2,000 at 32 px  | 4.7×, 2.6× | 4.5×, 2.7×             | 9.3×, 9.2×    | 16×, 16×      | 0.9×, 1.1×              |
| 2,000 at 64 px  | 3.0×, 2.5× | 3.2×, 2.6×             | 21×, 10×      | 17×, 16×      | 1.0×, 0.8×              |
| 2,000 at 128 px | 6.7×, 4.0× | 5.3×, 4.3×             | 27×, 10×      | 15×, 12×      | 1.0×, 1.0×              |
| 20,000 at 12 px | 5.9×, 4.9× | 5.6×, 4.7×             | 27×, 37×      | 25×, 44×      | 1.4×, 1.4×              |
| 20,000 at 16 px | 2.8×, 3.5× | 2.8×, 3.4×             | 16×, 29×      | 37×, 34×      | 1.1×, 1.1×              |
| 20,000 at 32 px | 5.0×, 5.0× | 5.0×, 4.9×             | 19×, 17×      | 24×, 32×      | 1.0×, 0.9×              |

How to read the ratios:

- **At 200 glyphs, and at 2,000 glyphs of 12 and 16 pixels, a pass is mostly fixed cost.** Clearing and storing the 1920 × 1080 target (an empty pass, timed in each case) takes about as long as A3's whole pass, so a ratio there compares the fixed cost more than the glyphs. At 200 glyphs of 16 pixels, A2's fill is at parity with A3's (about 0.96 and 0.94 times), and A3 at 64 texels/em is about 0.72 times flat.
- **From 2,000 glyphs of 32 pixels, and at 20,000 glyphs, per-glyph work dominates.** There the fixed cost is a twelfth to nearly three quarters of A3's pass, with a few noisy rows.
- **Net of the empty pass,** where that can be told (those rows), A2's fill is about 2.8 to 8.6 times A3's work (3.0 to 7.0 times without the band split), and its Euclidean halos about 12 to 73 times.
- **Noise:** A3's 90th percentile is up to about 4.5 times its median in a few rows (its passes are short), so single cells move. Read the ranges, not the cells.

What the run shows:

- **A2's fill costs about 2.8 to 8.6 times A3's work at label density, net of the empty pass, and 2.2 to 6.7 times A3's whole pass (2,000 and 20,000 glyphs, flat or under perspective). The ratio doesn't fall with size.** A2's cost grows with each pixel's band population, and A3's with each pixel's sample. Both grow with the glyphs' area, so the ratio stays roughly level from 12 to 128 pixels.
- **Why the ratios fell since CS-1333's run.** That run (`2026-12-05T16-22-11-698Z-apple-metal-3`) had A2's fill at 7 to 23 times A3's at 2,000 and 20,000 glyphs of 12 and 16 pixels, flat. Against it, case by case:
  - A3-32's fill took 1.4 to 3.1 times as long as before. Its sample is the same, and its kernel gained only the footprint's derivatives and a few products, so this points to this round's timing method adding fixed cost to every pass. In the fill rows, an empty pass now takes from a twelfth of A3-32's pass to more than all of it.
  - At 2,000 glyphs, A2's fill takes about the time it did (0.7 to 1.0 times). Its ratio fell mostly because A3's pass grew.
  - At 20,000 glyphs, A2's fill really got faster: 0.2 to 0.4 times its earlier time.
  - Option 2(b)'s ratio moved too: A3-64 cost 1.1 to 2.8 times A3-32 then, and 1.1 to 1.4 times at the same cases now. At 2,000 glyphs both atlases' passes grew alike. At 20,000, A3-64's pass also fell, to 0.8 to 0.9 times its earlier time.
- **On this GPU, A3 at 32 texels/em takes at most about a tenth of a 60 Hz tick in every case.**
  - A2's fill alone fits at label density: an eighth to two fifths of a tick at 20,000 glyphs (a fifth to three tenths at 12 pixels, an eighth to a fifth at 16, a third to two fifths at 32).
  - A2's Euclidean halos don't fit at label density. At 20,000 glyphs they take 1 to 2.7 ticks: 16 to 44 times A3's pass, and 17 to 73 times its work net of the empty pass. CS-1333's run had 24 to 32 times A3's pass there.
  - At 200 glyphs of 128 pixels, a few headlines, A2's fill takes about a twentieth of a tick, and with a 2 pixel halo about a ninth flat and a seventh under perspective.
- **The band split made no consistent difference.** At 2,000 and 20,000 glyphs, A2's fill with it takes 0.9 to 1.3 times its time without it, mostly within a few percent either way, in no pattern by size or view. The one larger gap is at 200 glyphs, where fixed cost dominates. The paper offers the split for large text. At these sizes and on this GPU, the walk in each band is short enough (at most 89 pieces in the whole font) that the early exit already does the work. The split doesn't change fill. It does change the ray halos' figures, since a ray toward −x meets other crossings, but those halos aren't usable anyway.
- **A3 at 64 texels/em costs about the same as at 32**, at 0.7 to 1.4 times its pass, the higher end at 20,000 glyphs of 12 pixels (the cause wasn't investigated).
- **A halo raises every method's pass.** The quad grows by the halo's reach, and A2 also walks every piece within reach. A3's halo costs one more threshold on the same sample.
- **Above 32 pixels, GPU time is now measured.** At 2,000 glyphs of 64 and 128 pixels, A2's fill is 2.5 to 6.7 times A3's pass (2.8 to 8.6 times its work net of the empty pass), and its Euclidean halos 10 to 27 times. Two thousand glyphs at 128 pixels cover the view about 16 times over by their em boxes, which no label scene does. The 200-glyph rows are the likelier large-text case.

### Memory per font

|                                               | A2 words (both records) | A3, 32 texels/em | A3, 64 texels/em |
| --------------------------------------------- | ----------------------- | ---------------- | ---------------- |
| The labels' characters (94 glyphs)            | 0.31 MB                 | 0.74 MB          | 2.4 MB           |
| The whole font (4,275 glyphs with an outline) | 17.1 MB                 | 31 MB            | 115 MB           |

- **A2's words grew by about a third with the band split's second list and the 16-byte alignment** (from 0.23 and 12.7 MB in CS-1333's run). Without the split, they would be about as before. The busiest band in the whole font lists 89 pieces, under the kernel's cap of 256.
- **CPU cost:** the fields cost about 75 times the words to make at 32 texels/em, and about 3.5 times more again at 64. Either way it is a job.

## The options put to the owner (CS-1934)

The question was which algorithms are candidates for the glyph kind, and the size classes between them (vector-seam.md, section 11). Here are the options as they were put, re-costed from the run of 2026-12-05 (`2026-12-05T19-01-24-496Z-apple-metal-3`). Costs lead with A2's work net of the empty pass, where that can be told, with the ratio of whole passes as context; the whole-pass rows at low density are mostly fixed cost.

1. **A3 at 32 texels/em up to about 32 pixels on screen, A2 above.**
   - **The threshold is a fill threshold.** A3-32's fill matches A2's through 32 pixels flat. At 48 pixels its largest fill error doubles (0.61, against A2's 0.30), and at 128 pixels some pixel is off by a whole unit.
   - **A3-32's halos are already off below it, more so as size grows.** Its largest halo coverage error goes from about an eighth of a unit at 10 pixels to nearly half a unit at 32 (0.13 to 0.45), and its distance's 99th percentile from 0.10 to 0.24 pixels. A2's Euclidean halo is far closer: a largest halo coverage error of 0.023 or less through 64 pixels, and a 99th percentile of at most 0.003 pixels. Whether A3's halo error below 32 pixels is acceptable is part of the owner's call.
   - **Quality above the threshold:** A2, the most accurate, improving with size; at 128 pixels its largest fill error is still about a quarter of a unit. The atlas is the smallest: A3-32 is 0.74 MB for the labels' characters, plus A2's words for the glyphs drawn large.
   - **Cost above the threshold, now measured:** A2's fill is about 2.8 to 8.6 times A3's work at 2,000 glyphs of 64 and 128 pixels, net of the empty pass (2.5 to 6.7 times the whole pass). At 200 glyphs, the likelier large-text case, the pass is mostly fixed cost: A2's fill takes about a twentieth of a tick at 128 pixels, and with a 2 pixel Euclidean halo a ninth to a seventh. A few headlines are a small fraction of a tick on this GPU.
   - **What it builds:** both methods, so two code paths with pipelines per paint for each (vector-seam.md, section 12), A3's atlas job and A2's glyph records. Each label picks its method by its size on screen.
   - **On tilted labels:** small labels still go to A3, whose halo there is off by up to a whole unit of coverage at some pixels.
2. **A3 for all sizes**, in one of two variants:
   - (a) A second atlas at 64 texels/em beside the 32 one, for glyphs above about 32 pixels. This costs about 4.3 to 4.7 times one 32 texels/em atlas's memory.
   - (b) One 64 texels/em atlas at all sizes. One code path. It costs 3.3 to 3.7 times the memory (about 3.5) and about the same GPU time (0.7 to 1.4 times A3-32's pass). Fill matches A2's through 64 pixels flat, and it degrades at 128 pixels (largest error 0.64, 1.5% of pixels off). Its halo error is about half of A3-32's. On tilted labels it is no better than A3-32 in fill or halo.
3. **A2 for all sizes.**
   - No atlas, and the most accurate fill and halos measured at every size, flat and tilted.
   - Its fill now fits at label density: about 2.8 to 8.6 times A3's work net of the empty pass (2.2 to 6.7 times the whole pass), an eighth to two fifths of a tick at 20,000 glyphs on this GPU.
   - **Its halos are costed as Euclidean only.** They take 9 to 44 times A3's pass at 2,000 and 20,000 glyphs (12 to 73 times its work, net). That is a seventh to two fifths of a tick at 2,000 glyphs of 12 to 32 pixels, and 1 to 2.7 ticks at 20,000.
   - Its cheap halos, from the two rays, miss up to 19% of halo pixels, about a fifth, so they aren't usable.
   - The paper's own effect method (section 6: inflating the pixel footprint for a soft glow or a drop shadow) wasn't measured then. The rewrite round measured it: cheap, but not a usable halo (above).

## The decision (CS-1934)

**The owner chose option 3 (2026-12-05): A2, the coverage kernel, at every size, one code path.** No atlas. A3 stays in the spike as the comparison it was measured against. Option 1 was the recommendation; the owner chose option 3.

What the answer leaves open is the cost of halos at label density:

- **The Euclidean halo** is the accurate one (off by at most 0.05 of a unit anywhere, flat or tilted), but at 20,000 glyphs it took 1 to 2.7 ticks on this GPU in the run of 2026-12-05, and 1 to 3.8 in the rewrite round's. At 2,000 glyphs it takes under half a tick, mostly well under.
- **The soft glow** (the paper's section 6), measured in the rewrite round, would fit at label density (a sixth to nine tenths of a tick at 20,000 glyphs), but it is as wrong as the rays' halo: at 12 and 16 pixels, 16 to 44% of halo pixels are off by more than 0.1, and none of it reaches off a convex corner. So it doesn't close the gap.
- **The rays' halo** is free but misses up to about a fifth of halo pixels.

So under option 3, a dense label scene with halos needs either a cheaper accurate distance (CS-1691's tuned Euclidean distance could give one) or fewer halos at that density. Which, and the budget for it, wasn't measured here.

One finding from the options still holds: **on tilted labels, A3's halos are off by up to a whole unit of coverage at some pixels, at either atlas resolution, while A2's Euclidean halos stay within 0.023.** Option 3 keeps that advantage.

**What these runs can't tell:**

- the NVIDIA RTX laptop GPU;
- how far msdfgen's own coloring and error correction would improve A3 at large sizes, and on tilted labels (which could move the threshold up);
- the soft glow judged as a glow effect rather than as a halo (no reference blur was computed);
- whether a better conversion of A3's distance under foreshortening would narrow its tilted halo error;
- how a whole label scene mixes sizes and halos, which sets what halos cost under option 3; the spike doesn't model it.
