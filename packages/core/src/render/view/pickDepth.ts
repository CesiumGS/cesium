// The depth at a picked pixel's center, from its multisampled depths
// (CS-1464). The pick pass (shaders/pick.slang) reads the feature of sample
// 0, its depth, and which of the other samples hold that feature with their
// depths. Sample 0 sits 0.4 px from the pixel's center, and the picked
// position runs along the ray through the center (`corePick`, `alongRay`):
// on a surface sloped along the view, sample 0's depth put the position tens
// of millimeters along that ray at 50 m.
//
// A reverse-Z depth (z / w after projection) is affine in screen position
// across one planar triangle, so on one triangle the depth at the center
// follows from the samples on the picked feature. WebGPU's standard 4×
// positions come in two diagonal pairs whose midpoints are the center
// (s0 + s3 = s1 + s2 = 0), so an affine depth there is the mean of either
// pair: with all four samples, the mean of the four; with three, the mean of
// the pair they hold whole (the plane through the three, at the center);
// with two, their mean (exact on a plane for the pair {0, 3}; the pairs
// {0, 1} and {0, 2} meet 0.28 px from the center); with one, sample 0's.
//
// One feature ID is not one surface: a terrain or photogrammetry tile, or a
// CAD element, hides part of itself behind a ridge or a wall, and samples of
// one ID can sit on both sides of a depth step. A fit across a step is a
// point in the air between them. Two checks keep that out, falling back to
// sample 0's depth (the depth of the surface sample 0 saw, placed on the
// center's ray):
// - With four samples, they must lie on one plane: d0 + d3 = d1 + d2, to
//   within `PLANAR_TOLERANCE`. A step that puts one sample, or the samples
//   of one diagonal pair, on the other side breaks that.
// - A straight step edge that splits the samples two and two, across the
//   diagonals, is a plane to the four samples (n, n, f, f fits one), and
//   with three or two samples a plane always fits. Those cases can't be
//   told from a steep surface, so the fit may move the distance along the
//   view from sample 0's by at most `MAX_CORRECTION` of it: past that it is
//   sample 0's. The guard is in distance, through the projection's own
//   mapping (`lensDistance`), not in depth: a reverse-Z depth is near / s
//   under a perspective but affine in s under an orthographic, where a bound
//   relative to the depth is no bound relative to the distance.
//
// The engine's targets have 4 samples. At 2× or 8×, not reachable today,
// sample 0 is off the center too, and the pass writes sample 0 alone.
import { UNDERLAY_DEPTH } from "../layout.ts";
import { type CameraLens, lensDistance } from "../../scene/projection.ts";

/**
 * WebGPU's standard 4× sample positions, from the pixel's center, in device
 * pixels (x right, y down): shaders/surface.slang `SAMPLE_OFFSETS`. The two
 * diagonal pairs, {0, 3} and {1, 2}, each have the center as their midpoint.
 */
export const SAMPLE_OFFSETS: readonly (readonly [number, number])[] = [
  [-0.125, -0.375],
  [0.375, -0.125],
  [-0.375, 0.125],
  [0.125, 0.375],
];

/**
 * How far four samples' depths may be off one plane, as `|d0 + d3 - d1 -
 * d2|`, relative to the largest of them, before they are taken for more than
 * one surface. On a plane the sum is 0 in exact arithmetic. depth32float
 * rounds each depth to the nearest float32, at most 2⁻²⁴ of itself (half a
 * unit in the last place), so the four roundings move the sum by at most
 * 4 × 2⁻²⁴ of the largest depth. The GPU's float32 interpolation of the
 * depth to each sample adds more, which no spec bounds: a model of naive
 * float32 barycentrics leaves residuals of 2⁻²² to 2⁻²⁰ on triangles of 5 to
 * 500 px, and up to about 2⁻¹⁵ on triangles spanning most of the view (large
 * ground triangles near the camera). 2⁻¹⁶ leaves room for most of that. A
 * step is far larger: 50 m over 50.02 m, one sample or one diagonal pair
 * across it, is about 2⁻¹¹ of the depth. A crease or step small enough to
 * pass moves the fit by at most about 2⁻¹⁶ of the depth (under a
 * perspective, of the distance: 0.8 mm at 50 m). A false fallback, where the
 * GPU's rounding puts the samples off one plane, is harmless: the pick is
 * sample 0's, as before CS-1464.
 *
 * The tolerance is relative to the depth, as the rounding is. Under an
 * orthographic projection, whose depth is affine in distance, that lets
 * through steps up to 2⁻¹⁶ of (far − distance), larger than 2⁻¹⁶ of the
 * distance; `MAX_CORRECTION` still bounds what the fit does with them.
 */
export const PLANAR_TOLERANCE = 2 ** -16;

/**
 * How far the fit may move the distance along the view (`lensDistance`)
 * from sample 0's, relative to it, before sample 0's depth is used instead:
 * a fit past it is taken for one across a depth step it can't detect
 * otherwise. Sample 0 is 0.4 px from the center, so under a perspective a
 * surface turned θ from facing the view changes its distance by about 0.4 ×
 * (a pixel's angle) × tan θ of itself there. With the default field of view
 * (60° across a 16:9 view), 2⁻⁹ covers surfaces turned up to about 83° at
 * 1080 rows and 80° at 720; the limit shrinks with the view's size, and a
 * view of about 360 rows reaches 70°. Under an orthographic, it covers a
 * surface whose distance changes by at most 2⁻⁹ of itself over 0.4 px: 0.4 ×
 * (a pixel's size, m) × tan θ. Past that, the pick is sample 0's, as before
 * CS-1464. An undetected step can leave the position between the two
 * surfaces, at most 2⁻⁹ of sample 0's distance from it along the view
 * (0.1 m at 50 m), under either projection.
 */
export const MAX_CORRECTION = 2 ** -9;

/** Sky (0), underlay (`UNDERLAY_DEPTH` and under) or content: samples of different kinds never mix. */
function kindOf(depth: number): number {
  return depth > 0 ? (depth <= UNDERLAY_DEPTH ? 1 : 2) : 0;
}

/**
 * @internal The reverse-Z depth at a pixel's center, from its samples'
 * `depths` (index: the sample, at `SAMPLE_OFFSETS`) where `same` has the
 * sample's bit (bit 0, sample 0, always counts): those holding sample 0's
 * feature. Samples of another kind than sample 0's (sky, underlay or
 * content) are left out. Exact, up to rounding, for samples on one triangle
 * (two samples: the pair {0, 3}); sample 0's where the samples show a depth
 * step or the fit moves the distance along the view, through `lens` (the
 * projection the image was drawn with), more than `MAX_CORRECTION` of
 * sample 0's.
 */
export function pixelCenterDepth(
  depths: ArrayLike<number>,
  same: number,
  lens: CameraLens,
): number {
  const d0 = depths[0]!;
  const kind = kindOf(d0);
  if (kind === 0) {
    return d0;
  }
  // The counted samples' depths (undefined: not counted).
  const held: (number | undefined)[] = [d0];
  let n = 1;
  for (let i = 1; i < SAMPLE_OFFSETS.length; i++) {
    const d = depths[i];
    if ((same & (1 << i)) !== 0 && d !== undefined && kindOf(d) === kind) {
      held[i] = d;
      n++;
    }
  }
  const [, d1, d2, d3] = held;
  let center: number;
  if (n === 4) {
    // On a plane, d0 + d3 = d1 + d2: off it, more than one surface.
    const largest = Math.max(d0, d1!, d2!, d3!);
    if (Math.abs(d0 + d3! - d1! - d2!) > PLANAR_TOLERANCE * largest) {
      return d0;
    }
    center = (d0 + d1! + d2! + d3!) / 4;
  } else if (n === 3) {
    // The diagonal pair held whole: the plane through the three, at the
    // center. The third sample doesn't enter, so a step can't be seen here.
    center = d3 !== undefined ? (d0 + d3) / 2 : (d1! + d2!) / 2;
  } else if (n === 2) {
    // Their midpoint: the center for {0, 3}, 0.28 px off it otherwise.
    center = (d0 + (d1 ?? d2 ?? d3!)) / 2;
  } else {
    return d0;
  }
  // In distance along the view, as `depthDistance` reads it (an underlay's
  // depth scaled back up): a bound on the distance whatever the projection.
  const scale = kind === 1 ? UNDERLAY_DEPTH : 1;
  const s0 = lensDistance(lens, d0 / scale);
  const moved = Math.abs(lensDistance(lens, center / scale) - s0);
  return moved <= MAX_CORRECTION * Math.abs(s0) ? center : d0;
}

/**
 * @internal The reverse-Z depth at the picked pixel's center from the pick
 * pass's words (shaders/pick.slang's layout): word 1 is sample 0's depth,
 * word 2 the samples holding its feature, words 4 to 6 the other samples'
 * depths. `lens` is the projection the image was drawn with.
 */
export function pickedDepth(words: Uint32Array, lens: CameraLens): number {
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length);
  return pixelCenterDepth(
    [floats[1]!, floats[4]!, floats[5]!, floats[6]!],
    words[2]!,
    lens,
  );
}
