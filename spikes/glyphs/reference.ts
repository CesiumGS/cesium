// The float64 reference for CS-1333's glyph spike, computed on the CPU from
// the exact outline (docs/design/vector-seam.md, section 10's terms):
//
// - fill: the area of the glyph inside each pixel's square under the
//   nonzero rule, exact along x (each sub-scanline's crossings with the
//   quadratics are solved in float64 and the covered spans clipped to the
//   pixels) and by the midpoint rule over `SUBROWS` sub-scanlines along y.
//   Its error is zero where only edges that cross the pixel's full height
//   pass through it, and otherwise at most about half a sub-scanline's
//   share (0.5 / SUBROWS, 0.002) for each horizontal edge, corner or
//   extremum of y in the pixel.
//   It reads the font's own contours, overlaps and all.
// - signed distance: the exact Euclidean distance from each pixel's center
//   to the outline without its interior pieces (geometry.ts
//   `removeOverlaps`), each quadratic's closest point by its cubic, in
//   float64; negative inside by the nonzero winding number.
// - halo of h pixels: 1 inside, else clamp(h + 0.5 - distance, 0, 1), the
//   formula every method uses, so the halo's error is the distance's alone.
//
// Every computation runs in pixel space, on the outline mapped by the
// glyph's placement: a scale and a translation for a flat label, or any
// affine map (CS-1938's tilted labels), which takes quadratics to
// quadratics exactly. The distance is then the true Euclidean distance on
// screen, whatever the map.
//
// Glyphs combine as the GPU blends them: fill and halos by "over"
// (a + b (1 - a)), signed distance by min.

import type { Edge, GlyphOutline, Vec2 } from "./font.ts";
import {
  distanceTo,
  monotoneRoot,
  monotoneInY,
  pointAt,
  quadOf,
  windingAt,
  type Quad,
} from "./geometry.ts";

/** Sub-scanlines per pixel row of the fill's reference. */
export const SUBROWS = 256;

export interface Placed {
  readonly glyph: GlyphOutline;
  /** The pen's position, pixels (x right, y down: the baseline). */
  readonly x: number;
  readonly y: number;
  /** The em size, pixels. */
  readonly size: number;
  /**
   * The map's linear part, em to pixels, [a, b, c, d]: pixel = pen + (a ex +
   * b ey, c ex + d ey). Absent: [size, 0, 0, -size] (flat, em's y up).
   */
  readonly linear?: readonly [number, number, number, number];
  /** The contours the fill reads, if not the glyph's (the font's own, overlaps and all). */
  readonly fillContours?: readonly (readonly Edge[])[];
}

export interface Reference {
  readonly width: number;
  readonly height: number;
  readonly fill: Float64Array;
  /** One per halo width asked for. */
  readonly halos: Float64Array[];
  /** Pixels, negative inside; `Infinity` beyond `reach` of every glyph. */
  readonly distance: Float64Array;
  /** The most any pixel's area came to: above 1 by more than rounding is a bug. */
  readonly maxCovered: number;
}

/** The reference over a `width` × `height` grid; `reach` bounds the distance (pixels). */
export function reference(
  placed: readonly Placed[],
  width: number,
  height: number,
  haloWidths: readonly number[],
  reach: number,
): Reference {
  const n = width * height;
  const fill = new Float64Array(n);
  const halos = haloWidths.map(() => new Float64Array(n));
  const distance = new Float64Array(n).fill(Infinity);
  let maxCovered = 0;
  for (const p of placed) {
    if (p.glyph.contours.length === 0) {
      continue;
    }
    const toPx = placement(p);
    const contoursPx = p.glyph.contours.map((c) =>
      c.map((e) => mapEdge(e, toPx)),
    );
    const fillPx = (p.fillContours ?? p.glyph.contours).map((c) =>
      c.map((e) => mapEdge(e, toPx)),
    );
    const [bx0, by0, bx1, by1] = p.glyph.bounds;
    const corners = [
      toPx([bx0, by0]),
      toPx([bx1, by0]),
      toPx([bx0, by1]),
      toPx([bx1, by1]),
    ];
    const margin = reach + 2;
    const ix0 = Math.max(
      0,
      Math.floor(Math.min(...corners.map((c) => c[0])) - margin),
    );
    const ix1 = Math.min(
      width,
      Math.ceil(Math.max(...corners.map((c) => c[0])) + margin),
    );
    const iy0 = Math.max(
      0,
      Math.floor(Math.min(...corners.map((c) => c[1])) - margin),
    );
    const iy1 = Math.min(
      height,
      Math.ceil(Math.max(...corners.map((c) => c[1])) + margin),
    );
    const w = ix1 - ix0;
    const h = iy1 - iy0;
    if (w <= 2 || h <= 2) {
      continue;
    }
    const quadsPx = contoursPx.flatMap((c) => c.map(quadOf));
    const inPieces = monotoneInY(contoursPx);
    const cover = coverage(monotoneInY(fillPx), ix0, iy0, w, h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const k = (iy0 + j) * width + (ix0 + i);
        const c = cover[j * w + i]!;
        maxCovered = Math.max(maxCovered, c);
        const a = Math.min(c, 1);
        fill[k] = a + fill[k]! * (1 - a);
        const center: Vec2 = [ix0 + i + 0.5, iy0 + j + 0.5];
        const inside = windingAt(inPieces, center) !== 0;
        const dPx = distanceTo(quadsPx, center, reach);
        const d = dPx >= reach ? Infinity : dPx;
        const sd = inside ? -d : d;
        distance[k] = Math.min(distance[k]!, sd);
        haloWidths.forEach((hw, x) => {
          const halo = inside ? 1 : clamp01(hw + 0.5 - d);
          const out = halos[x]!;
          out[k] = halo + out[k]! * (1 - halo);
        });
      }
    }
  }
  return { width, height, fill, halos, distance, maxCovered };
}

/** The placement's map from em to pixels. */
function placement(p: Placed): (v: Vec2) => Vec2 {
  const [a, b, c, d] = p.linear ?? [p.size, 0, 0, -p.size];
  return (v) => [p.x + a * v[0] + b * v[1], p.y + c * v[0] + d * v[1]];
}

function mapEdge(e: Edge, f: (v: Vec2) => Vec2): Edge {
  return e.c
    ? { p0: f(e.p0), c: f(e.c), p1: f(e.p1) }
    : { p0: f(e.p0), p1: f(e.p1) };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** A glyph's area in each pixel of its region, by sub-scanlines (see the top); pieces in pixels. */
function coverage(
  pieces: readonly { q: Quad; sign: 1 | -1 }[],
  ix0: number,
  iy0: number,
  w: number,
  h: number,
): Float64Array {
  const out = new Float64Array(w * h);
  const weight = 1 / SUBROWS;
  const crossings: { x: number; sign: number }[] = [];
  for (let j = 0; j < h; j++) {
    for (let s = 0; s < SUBROWS; s++) {
      const y = iy0 + j + (s + 0.5) / SUBROWS;
      crossings.length = 0;
      for (const { q, sign } of pieces) {
        const y0 = q[0][1] - y;
        const y2 = q[2][1] - y;
        if (!(y0 <= 0 && y2 > 0)) {
          continue;
        }
        const t = monotoneRoot(y0, q[1][1] - y, y2);
        crossings.push({ x: pointAt(q, t)[0] - ix0, sign });
      }
      crossings.sort((a, b) => a.x - b.x);
      let winding = 0;
      for (let c = 0; c + 1 < crossings.length; c++) {
        winding += crossings[c]!.sign;
        if (winding === 0) {
          continue;
        }
        const xa = Math.max(0, crossings[c]!.x);
        const xb = Math.min(w, crossings[c + 1]!.x);
        if (xb <= xa) {
          continue;
        }
        const ia = Math.floor(xa);
        const ib = Math.min(w - 1, Math.floor(xb));
        const row = j * w;
        if (ia === ib) {
          out[row + ia]! += (xb - xa) * weight;
          continue;
        }
        out[row + ia]! += (ia + 1 - xa) * weight;
        for (let i = ia + 1; i < ib; i++) {
          out[row + i]! += weight;
        }
        out[row + ib]! += (xb - ib) * weight;
      }
    }
  }
  return out;
}
