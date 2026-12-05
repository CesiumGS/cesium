// A multi-channel signed distance field with the true distance in alpha
// (MTSDF), generated in float64 from a glyph's exact outline, for CS-1333's
// glyph spike. After Chlumský's msdfgen (its README and thesis): edges are
// colored so the two edges at a corner share one channel of three; each
// channel holds the signed pseudo-distance to the nearest edge of its
// colors; the median of the three keeps the corner sharp. Alpha holds the
// true signed distance (signed by the winding number), which halos read.
//
// Simplified against msdfgen: its edge coloring for one-corner contours is
// a three-way split here, and its error correction is a check of the
// bilinear midpoints between texels (a texel whose median disagrees in sign
// with the true distance there falls back to the true distance in all
// channels). The spike's quality figures for this method are therefore a
// lower bound on what msdfgen itself would give. Throwaway code.

import type { Edge, GlyphOutline, Vec2 } from "./font.ts";
import {
  closest,
  monotoneInY,
  pointAt,
  quadOf,
  signedArea,
  tangentAt,
  windingAt,
  type Quad,
} from "./geometry.ts";

/** Channel bits of an edge's color: R 1, G 2, B 4. */
const CYAN = 6;
const MAGENTA = 5;
const YELLOW = 3;
const WHITE = 7;
/** msdfgen's default corner angle threshold, radians: corners turn more than ~8°. */
const CORNER_CROSS = Math.sin(3);

export interface FieldSettings {
  /** Atlas texels per em. */
  readonly texelsPerEm: number;
  /** The distance range either side of the edge, em: values outside it clamp. */
  readonly rangeEm: number;
}

export interface GlyphField {
  /** Texels across and down the cell. */
  readonly width: number;
  readonly height: number;
  /** The em position of texel (0, 0)'s corner (the cell's lower left; rows go up in y). */
  readonly originEm: Vec2;
  /** RGBA8, row-major, row 0 at the lowest y. */
  readonly texels: Uint8Array;
}

interface ColoredEdge {
  readonly q: Quad;
  readonly color: number;
}

/** The cell a glyph needs: its bounds plus the range and one texel each side. */
export function cellSize(
  glyph: GlyphOutline,
  s: FieldSettings,
): { width: number; height: number; originEm: Vec2 } {
  const [x0, y0, x1, y1] = glyph.bounds;
  if (glyph.contours.length === 0) {
    return { width: 0, height: 0, originEm: [0, 0] };
  }
  const pad = s.rangeEm + 1 / s.texelsPerEm;
  const ox = Math.floor((x0 - pad) * s.texelsPerEm) / s.texelsPerEm;
  const oy = Math.floor((y0 - pad) * s.texelsPerEm) / s.texelsPerEm;
  return {
    width: Math.ceil((x1 + pad - ox) * s.texelsPerEm),
    height: Math.ceil((y1 + pad - oy) * s.texelsPerEm),
    originEm: [ox, oy],
  };
}

/** Colors a glyph's edges (msdfgen's simple coloring, after its README). */
export function colorEdges(
  contours: readonly (readonly Edge[])[],
): ColoredEdge[] {
  const out: ColoredEdge[] = [];
  for (const contour of contours) {
    const quads = contour.map(quadOf);
    const n = quads.length;
    const corners: number[] = [];
    for (let i = 0; i < n; i++) {
      const prev = quads[(i + n - 1) % n]!;
      const a = normalize(tangentAt(prev, 1));
      const b = normalize(tangentAt(quads[i]!, 0));
      const dot = a[0] * b[0] + a[1] * b[1];
      const cross = a[0] * b[1] - a[1] * b[0];
      // A cut (where an interior piece was removed) is always a corner.
      if (contour[i]!.cut || dot <= 0 || Math.abs(cross) > CORNER_CROSS) {
        corners.push(i);
      }
    }
    if (corners.length === 0) {
      for (const q of quads) {
        out.push({ q, color: WHITE });
      }
    } else if (corners.length === 1) {
      // A teardrop: three runs from the corner, the first and last differing.
      const start = corners[0]!;
      const runs = [MAGENTA, WHITE, YELLOW];
      for (let k = 0; k < n; k++) {
        const run =
          n < 3 ? Math.min(k, 2) : Math.min(2, Math.floor((3 * k) / n));
        out.push({ q: quads[(start + k) % n]!, color: runs[run]! });
      }
    } else {
      // Cycle three colors between corners; any two of them share one channel.
      const palette = [CYAN, MAGENTA, YELLOW];
      const m = corners.length;
      for (let c = 0; c < m; c++) {
        let color = palette[c % 3]!;
        if (c === m - 1 && m % 3 === 1) {
          color = MAGENTA;
        }
        const from = corners[c]!;
        const to = corners[(c + 1) % m]!;
        let k = from;
        do {
          out.push({ q: quads[k]!, color });
          k = (k + 1) % n;
        } while (k !== to);
      }
    }
  }
  return out;
}

/** The MTSDF of one glyph. */
export function glyphField(glyph: GlyphOutline, s: FieldSettings): GlyphField {
  const { width, height, originEm } = cellSize(glyph, s);
  const texels = new Uint8Array(width * height * 4);
  if (width === 0) {
    return { width, height, originEm, texels };
  }
  const edges = colorEdges(glyph.contours);
  const pieces = monotoneInY(glyph.contours);
  // Inside is negative. TrueType's outer contours run clockwise (negative
  // area, y up): inside is on an edge's right, so a point on its left is out.
  const orientation = signedArea(glyph.contours) < 0 ? 1 : -1;
  const n = width * height;
  const r = new Float64Array(n);
  const g = new Float64Array(n);
  const b = new Float64Array(n);
  const a = new Float64Array(n);
  const texelEm = 1 / s.texelsPerEm;
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const p: Vec2 = [
        originEm[0] + (i + 0.5) * texelEm,
        originEm[1] + (j + 0.5) * texelEm,
      ];
      const k = j * width + i;
      const [cr, cg, cb, trueAbs] = channels(edges, p, orientation);
      const inside = windingAt(pieces, p) !== 0;
      r[k] = cr;
      g[k] = cg;
      b[k] = cb;
      a[k] = inside ? -trueAbs : trueAbs;
    }
  }
  correct(r, g, b, a, width, height, texelEm);
  const encode = (d: number): number => {
    const v = 0.5 - d / (2 * s.rangeEm);
    return Math.round(Math.min(Math.max(v, 0), 1) * 255);
  };
  for (let k = 0; k < n; k++) {
    texels[4 * k] = encode(r[k]!);
    texels[4 * k + 1] = encode(g[k]!);
    texels[4 * k + 2] = encode(b[k]!);
    texels[4 * k + 3] = encode(a[k]!);
  }
  return { width, height, originEm, texels };
}

/** Per channel the signed pseudo-distance to its nearest edge, and the true |distance|. */
function channels(
  edges: readonly ColoredEdge[],
  p: Vec2,
  orientation: number,
): [number, number, number, number] {
  const best = [
    { d: Infinity, dot: 1, e: -1, t: 0 },
    { d: Infinity, dot: 1, e: -1, t: 0 },
    { d: Infinity, dot: 1, e: -1, t: 0 },
  ];
  let trueBest = Infinity;
  edges.forEach((edge, e) => {
    const { t, d2 } = closest(edge.q, p);
    const d = Math.sqrt(d2);
    trueBest = Math.min(trueBest, d);
    const point = pointAt(edge.q, t);
    const dir = normalize(tangentAt(edge.q, t));
    const v: Vec2 = [p[0] - point[0], p[1] - point[1]];
    const vl = Math.hypot(v[0], v[1]);
    const dot = vl > 0 ? Math.abs((dir[0] * v[0] + dir[1] * v[1]) / vl) : 0;
    for (let c = 0; c < 3; c++) {
      if (!(edge.color & (1 << c))) {
        continue;
      }
      const cur = best[c]!;
      if (
        d < cur.d - 1e-12 ||
        (Math.abs(d - cur.d) <= 1e-12 && dot < cur.dot)
      ) {
        best[c] = { d, dot, e, t };
      }
    }
  });
  const out: [number, number, number, number] = [0, 0, 0, trueBest];
  for (let c = 0; c < 3; c++) {
    const { e, t, d } = best[c]!;
    if (e < 0) {
      out[c] = Infinity;
      continue;
    }
    const q = edges[e]!.q;
    const point = pointAt(q, t);
    const dir = normalize(tangentAt(q, t));
    const v: Vec2 = [p[0] - point[0], p[1] - point[1]];
    const side = dir[0] * v[1] - dir[1] * v[0];
    let sd = (side >= 0 ? 1 : -1) * d;
    // Pseudo-distance: past an end, the distance to the end's tangent line.
    if (t <= 0 || t >= 1) {
      const end = t <= 0 ? q[0] : q[2];
      const ed = normalize(tangentAt(q, t <= 0 ? 0 : 1));
      const w: Vec2 = [p[0] - end[0], p[1] - end[1]];
      const along = w[0] * ed[0] + w[1] * ed[1];
      if ((t <= 0 && along < 0) || (t >= 1 && along > 0)) {
        const pseudo = ed[0] * w[1] - ed[1] * w[0];
        if (Math.abs(pseudo) <= Math.abs(sd)) {
          sd = pseudo;
        }
      }
    }
    out[c] = orientation * sd;
  }
  return out;
}

/** The error correction (see the top). */
function correct(
  r: Float64Array,
  g: Float64Array,
  b: Float64Array,
  a: Float64Array,
  width: number,
  height: number,
  texelEm: number,
): void {
  const n = width * height;
  const flat = new Uint8Array(n);
  // A texel whose median disagrees in sign with the true distance.
  for (let k = 0; k < n; k++) {
    const m = median(r[k]!, g[k]!, b[k]!);
    if (Math.sign(m) !== Math.sign(a[k]!) && Math.abs(a[k]!) > 0.01 * texelEm) {
      flat[k] = 1;
    }
  }
  // Midpoints of each texel pair and the centers of each 2 × 2 cell.
  const check = (ks: readonly number[]): void => {
    let mr = 0;
    let mg = 0;
    let mb = 0;
    let ma = 0;
    for (const k of ks) {
      mr += r[k]!;
      mg += g[k]!;
      mb += b[k]!;
      ma += a[k]!;
    }
    const m = median(mr, mg, mb) / ks.length;
    ma /= ks.length;
    if (Math.sign(m) !== Math.sign(ma) && Math.abs(ma) > 0.5 * texelEm) {
      for (const k of ks) {
        flat[k] = 1;
      }
    }
  };
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const k = j * width + i;
      if (i + 1 < width) {
        check([k, k + 1]);
      }
      if (j + 1 < height) {
        check([k, k + width]);
      }
      if (i + 1 < width && j + 1 < height) {
        check([k, k + 1, k + width, k + width + 1]);
      }
    }
  }
  for (let k = 0; k < n; k++) {
    if (flat[k]) {
      r[k] = g[k] = b[k] = a[k]!;
    }
  }
}

export function median(x: number, y: number, z: number): number {
  return Math.max(Math.min(x, y), Math.min(Math.max(x, y), z));
}

function normalize(v: Vec2): Vec2 {
  const l = Math.hypot(v[0], v[1]);
  return l > 0 ? [v[0] / l, v[1] / l] : [1, 0];
}

/** A shelf packing of cells into an atlas `width` texels wide. */
export function packCells(
  cells: readonly { width: number; height: number }[],
  width: number,
): { origins: [number, number][]; height: number } {
  const order = cells
    .map((c, i) => ({ c, i }))
    .sort((p, q) => q.c.height - p.c.height);
  const origins: [number, number][] = cells.map(() => [0, 0]);
  let x = 0;
  let y = 0;
  let shelf = 0;
  for (const { c, i } of order) {
    if (c.width === 0) {
      continue;
    }
    if (x + c.width > width) {
      x = 0;
      y += shelf;
      shelf = 0;
    }
    origins[i] = [x, y];
    x += c.width;
    shelf = Math.max(shelf, c.height);
  }
  return { origins, height: y + shelf };
}
