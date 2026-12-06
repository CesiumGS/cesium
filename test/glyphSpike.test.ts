// CS-1333's glyph spike (spikes/glyphs/): its CPU halves on the real font,
// so the GPU comparison stands on a sound reference. The coverage kernel's
// words answer the exact winding; the reference's area matches a square's
// within its stated error, and removing overlapping contours keeps the union; the field's median and alpha agree in sign
// with the winding away from the edge. CS-1938: both of a band's lists
// (rays toward +x and -x) answer the same winding, sorted for the early
// exit, with pieces on 16-byte boundaries; the reference under an affine
// map, the vertex shader's dilation and the ground view.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readFont, type GlyphOutline } from "../spikes/glyphs/font.ts";
import {
  closest,
  distanceTo,
  monotoneInY,
  quadOf,
  removeOverlaps,
  signedArea,
  windingAt,
  type Quad,
} from "../spikes/glyphs/geometry.ts";
import { glyphField, median } from "../spikes/glyphs/msdf.ts";
import { reference, SUBROWS } from "../spikes/glyphs/reference.ts";
import {
  affine,
  apply,
  dilate,
  ground,
  groundAt,
  MAX_GROW_EM,
  onGround,
  rowAtScale,
  unitsPerEm,
  type Homography,
} from "../spikes/glyphs/view.ts";
import {
  BAND_WORDS,
  glyphWords,
  HEADER_WORDS,
  wordsWinding,
} from "../spikes/glyphs/words.ts";

const FONT =
  "apps/sandcastle/public/fonts/Cascadia_Code/static/CascadiaCode-Regular.ttf";

function font() {
  const bytes = readFileSync(FONT);
  return readFont(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  );
}

function rng(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

describe("the glyph spike's CPU halves", () => {
  const f = font();
  const glyphs = ["a", "g", "Q", "@", "&", "8", "W"].map((ch) =>
    f.outline(f.glyphFor(ch.codePointAt(0)!)),
  );

  it("reads outlines and advances", () => {
    expect(f.unitsPerEm).toBeGreaterThan(0);
    for (const g of glyphs) {
      expect(g.contours.length).toBeGreaterThan(0);
      expect(g.advance).toBeGreaterThan(0.4);
      // TrueType's outer contours run clockwise: the outline's area is negative.
      expect(signedArea(g.contours)).toBeLessThan(0);
    }
    expect(f.outline(f.glyphFor(32)).contours).toHaveLength(0);
  });

  it("the words' winding is the exact winding at random points", () => {
    const random = rng(7);
    for (const g of glyphs) {
      const words = glyphWords(g);
      const pieces = monotoneInY(g.contours);
      const [x0, y0, x1, y1] = g.bounds;
      let inside = 0;
      for (let i = 0; i < 400; i++) {
        const p: [number, number] = [
          x0 + random() * (x1 - x0),
          y0 + random() * (y1 - y0),
        ];
        const exact = windingAt(pieces, p) !== 0;
        // Points within float32's reach of the outline can go either way.
        if (
          distanceTo(
            g.contours.flatMap((c) => c.map(quadOf)),
            p,
          ) < 1e-5
        ) {
          continue;
        }
        expect(
          wordsWinding(words.rows.words, [p[0] - x0, p[1] - y0]) !== 0,
        ).toBe(exact);
        expect(
          wordsWinding(words.columns.words, [p[1] - y0, p[0] - x0]) !== 0,
        ).toBe(exact);
        inside += exact ? 1 : 0;
      }
      expect(inside).toBeGreaterThan(20);
    }
  });

  it("the closest point on a quadratic beats a dense sampling", () => {
    const q: Quad = [
      [0, 0],
      [0.5, 1],
      [1, 0],
    ];
    const random = rng(3);
    for (let i = 0; i < 200; i++) {
      const p: [number, number] = [random() * 2 - 0.5, random() * 2 - 0.5];
      const { d2 } = closest(q, p);
      let sampled = Infinity;
      for (let k = 0; k <= 4000; k++) {
        const t = k / 4000;
        const x = 2 * (1 - t) * t * 0.5 + t * t;
        const y = 2 * (1 - t) * t;
        sampled = Math.min(sampled, (x - p[0]) ** 2 + (y - p[1]) ** 2);
      }
      expect(Math.sqrt(d2)).toBeLessThanOrEqual(Math.sqrt(sampled) + 1e-9);
      expect(Math.sqrt(sampled) - Math.sqrt(d2)).toBeLessThan(1e-3);
    }
  });

  it("removing overlaps keeps the union, and the reference's area is the union's", () => {
    const size = 40;
    for (const ch of ["a", "g", "I", "W", "@", "&"]) {
      const raw = f.outline(f.glyphFor(ch.codePointAt(0)!));
      const clean = { ...raw, contours: removeOverlaps(raw) };
      const fromRaw = reference(
        [{ glyph: clean, x: 10.3, y: 50.6, size, fillContours: raw.contours }],
        60,
        70,
        [1],
        3,
      );
      const fromClean = reference(
        [{ glyph: clean, x: 10.3, y: 50.6, size }],
        60,
        70,
        [1],
        3,
      );
      const a = fromRaw.fill.reduce((s, v) => s + v, 0);
      const b = fromClean.fill.reduce((s, v) => s + v, 0);
      expect(Math.abs(a - b) / a).toBeLessThan(1e-6);
      expect(fromRaw.maxCovered).toBeLessThan(1 + 1e-9);
      // Where there was no overlap, the outline's signed area agrees too.
      if (ch === "&" || ch === "W" || ch === "I") {
        expect(
          Math.abs(a + signedArea(clean.contours) * size * size) / a,
        ).toBeLessThan(1e-4);
      }
      // Every point's winding is 0 or ±1 once the interior pieces are gone.
      const pieces = monotoneInY(clean.contours);
      const random = rng(11);
      const [x0, y0, x1, y1] = raw.bounds;
      for (let i = 0; i < 300; i++) {
        const p: [number, number] = [
          x0 + random() * (x1 - x0),
          y0 + random() * (y1 - y0),
        ];
        expect(Math.abs(windingAt(pieces, p))).toBeLessThanOrEqual(1);
        // Within float rounding of an edge, the two can differ.
        if (
          distanceTo(
            raw.contours.flatMap((c) => c.map(quadOf)),
            p,
          ) < 1e-6
        ) {
          continue;
        }
        expect(windingAt(pieces, p) !== 0).toBe(
          windingAt(monotoneInY(raw.contours), p) !== 0,
        );
      }
    }
  });

  it("the reference's coverage of a square is its exact area per pixel", () => {
    // A square from (0.25, 0.25) to (0.75, 0.75) em, counterclockwise.
    const e = (a: [number, number], b: [number, number]) => ({ p0: a, p1: b });
    const square: GlyphOutline = {
      id: 0,
      contours: [
        [
          e([0.25, 0.25], [0.75, 0.25]),
          e([0.75, 0.25], [0.75, 0.75]),
          e([0.75, 0.75], [0.25, 0.75]),
          e([0.25, 0.75], [0.25, 0.25]),
        ],
      ],
      bounds: [0.25, 0.25, 0.75, 0.75],
      advance: 1,
    };
    // At 10 px from a pen at (5.1, 15.4): x from 7.6 to 12.6, y from 7.9 to 12.9.
    const ref = reference(
      [{ glyph: square, x: 5.1, y: 15.4, size: 10 }],
      20,
      20,
      [1],
      3,
    );
    const at = (x: number, y: number) => ref.fill[y * 20 + x]!;
    // Exact along x; along y the midpoint rule over SUBROWS sub-scanlines
    // errs by up to half of one where a horizontal edge crosses the pixel.
    const tolerance = 0.5 / SUBROWS + 1e-12;
    expect(Math.abs(at(7, 9) - 0.4)).toBeLessThan(1e-12);
    expect(Math.abs(at(8, 9) - 1)).toBeLessThan(1e-12);
    expect(Math.abs(at(7, 8) - 0.4)).toBeLessThan(tolerance * 0.4);
    expect(Math.abs(at(8, 7) - 0.1)).toBeLessThan(tolerance);
    expect(Math.abs(at(10, 12) - 0.9)).toBeLessThan(tolerance);
    expect(Math.abs(at(12, 12) - 0.6 * 0.9)).toBeLessThan(tolerance * 0.6);
    // Signed distance at pixel centers: 0.9 px inside the left edge, 1.1 px outside it.
    expect(ref.distance[10 * 20 + 8]!).toBeCloseTo(-0.9, 9);
    expect(ref.distance[10 * 20 + 6]!).toBeCloseTo(1.1, 9);
  });

  it("the field's median and alpha agree with the winding away from the edge", () => {
    const settings = { texelsPerEm: 32, rangeEm: 0.3 };
    for (const g of glyphs) {
      const field = glyphField(g, settings);
      const pieces = monotoneInY(g.contours);
      const quads = g.contours.flatMap((c) => c.map(quadOf));
      let checked = 0;
      for (let j = 0; j < field.height; j++) {
        for (let i = 0; i < field.width; i++) {
          const p: [number, number] = [
            field.originEm[0] + (i + 0.5) / 32,
            field.originEm[1] + (j + 0.5) / 32,
          ];
          if (distanceTo(quads, p) < 1.5 / 32) {
            continue;
          }
          const inside = windingAt(pieces, p) !== 0;
          const k = 4 * (j * field.width + i);
          const m = median(
            field.texels[k]!,
            field.texels[k + 1]!,
            field.texels[k + 2]!,
          );
          expect(m > 127.5).toBe(inside);
          expect(field.texels[k + 3]! > 127.5).toBe(inside);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(500);
    }
  });

  it("a band's two lists give the same winding, sorted for the early exit and aligned", () => {
    const random = rng(19);
    for (const g of glyphs) {
      const words = glyphWords(g);
      const [x0, y0, x1, y1] = g.bounds;
      for (const record of [words.rows, words.columns]) {
        const w = record.words;
        const f32 = new Float32Array(w.buffer, w.byteOffset, w.length);
        expect(w.length % 4).toBe(0);
        for (let b = 0; b < record.bands; b++) {
          const r = HEADER_WORDS + BAND_WORDS * b;
          const n = w[r + 1]!;
          const list = w[r]!;
          const reach = (s: number): number => f32[s + 6]!;
          const low = (s: number): number =>
            Math.min(f32[s]!, f32[s + 2]!, f32[s + 4]!);
          for (let i = 0; i < n; i++) {
            expect(w[list + i]! % 4).toBe(0);
            expect(w[list + n + i]! % 4).toBe(0);
            if (i > 0) {
              expect(reach(w[list + i]!)).toBeLessThanOrEqual(
                reach(w[list + i - 1]!),
              );
              expect(low(w[list + n + i]!)).toBeGreaterThanOrEqual(
                low(w[list + n + i - 1]!),
              );
            }
          }
          // The same pieces in both lists.
          const a = [...w.subarray(list, list + n)].sort();
          const c = [...w.subarray(list + n, list + 2 * n)].sort();
          expect(c).toEqual(a);
        }
      }
      const quads = g.contours.flatMap((c) => c.map(quadOf));
      for (let i = 0; i < 300; i++) {
        const p: [number, number] = [
          x0 + random() * (x1 - x0),
          y0 + random() * (y1 - y0),
        ];
        if (distanceTo(quads, p) < 1e-5) {
          continue;
        }
        const rows: [number, number] = [p[0] - x0, p[1] - y0];
        const columns: [number, number] = [p[1] - y0, p[0] - x0];
        expect(wordsWinding(words.rows.words, rows, -1)).toBe(
          wordsWinding(words.rows.words, rows, 1),
        );
        expect(wordsWinding(words.columns.words, columns, -1)).toBe(
          wordsWinding(words.columns.words, columns, 1),
        );
      }
    }
  });

  it("the reference under an affine map keeps the area and measures distance on screen", () => {
    const e = (a: [number, number], b: [number, number]) => ({ p0: a, p1: b });
    const square: GlyphOutline = {
      id: 0,
      contours: [
        [
          e([0.25, 0.25], [0.75, 0.25]),
          e([0.75, 0.25], [0.75, 0.75]),
          e([0.75, 0.75], [0.25, 0.75]),
          e([0.25, 0.75], [0.25, 0.25]),
        ],
      ],
      bounds: [0.25, 0.25, 0.75, 0.75],
      advance: 1,
    };
    // 20 px wide, half height, sheared: a parallelogram of 10 × 5 px².
    const linear = [20, 5, 0, -10] as const;
    const ref = reference(
      [{ glyph: square, x: 4.3, y: 20.6, size: 20, linear }],
      40,
      30,
      [1],
      3,
    );
    const area = ref.fill.reduce((sum, v) => sum + v, 0);
    expect(Math.abs(area - 0.25 * 200)).toBeLessThan(0.01);
    // A pixel center 2.4 px below the bottom edge (em y 0.25: 20.6 - 2.5 = 18.1 on screen).
    // The bottom edge runs from x 10.55 to 20.55 at y 18.1: horizontal on screen.
    const [cx, cy] = [15.5, 20.5];
    expect(ref.distance[Math.floor(cy) * 40 + Math.floor(cx)]!).toBeCloseTo(
      20.5 - 18.1,
      9,
    );
  });

  it("the vertex dilation moves each edge out by the reach on screen", () => {
    // The screen distance from the original edge's line to the corner moved
    // across it alone (the edge along em's y for `along` 0, along x for 1).
    const perpendicular = (
      h: Homography,
      e: [number, number],
      moved: readonly [number, number],
      along: 0 | 1,
    ): number => {
      const a = apply(h, e);
      const b = apply(
        h,
        along === 0 ? [e[0], e[1] + 1e-4] : [e[0] + 1e-4, e[1]],
      );
      const q = apply(h, along === 0 ? [moved[0], e[1]] : [e[0], moved[1]]);
      const t = [b[0] - a[0], b[1] - a[1]] as const;
      return (
        Math.abs((q[0] - a[0]) * t[1] - (q[1] - a[1]) * t[0]) / Math.hypot(...t)
      );
    };
    const flatMap = affine(10, 50, [16, 0, 0, -16]);
    const tilted = affine(10, 50, [16, 4, 0, -8]);
    for (const h of [flatMap, tilted]) {
      const moved = dilate(h, [0.2, -0.1], [-1, -1], 2.5);
      expect(perpendicular(h, [0.2, -0.1], moved, 0)).toBeCloseTo(2.5, 9);
      expect(perpendicular(h, [0.2, -0.1], moved, 1)).toBeCloseTo(2.5, 9);
    }
    // Under perspective the move is first order: close to the reach.
    const g = ground(1920, 1080, (25 * Math.PI) / 180, (50 * Math.PI) / 180);
    const at = groundAt(g, 700, 800);
    const h = onGround(g, at.u, at.v, unitsPerEm(g, 32));
    const moved = dilate(h, [0.6, 0.7], [1, 1], 0.5);
    expect(Math.abs(perpendicular(h, [0.6, 0.7], moved, 0) - 0.5)).toBeLessThan(
      0.01,
    );
    expect(Math.abs(perpendicular(h, [0.6, 0.7], moved, 1) - 0.5)).toBeLessThan(
      0.01,
    );
  });

  it("the vertex dilation is capped, above what the timed scenes reach", () => {
    // A glyph seen edge-on: its Jacobian is singular, and the cap holds.
    const edgeOn = affine(10, 50, [16, 0, 0, 0]);
    const capped = dilate(edgeOn, [0, 0], [1, 1], 2.5);
    expect(capped[1]).toBe(MAX_GROW_EM);
    // The ground view's labels, with the widest halo's reach (2.5 px), from
    // the far rows to the near ones and across the view, stay under it.
    const g = ground(1920, 1080, (25 * Math.PI) / 180, (50 * Math.PI) / 180);
    const top = rowAtScale(g, 0.25);
    const bottom = Math.min(1060, rowAtScale(g, 2));
    let most = 0;
    for (const size of [12, 128]) {
      const units = unitsPerEm(g, size);
      for (let k = 0; k <= 20; k++) {
        for (const x of [0, 960, 1720]) {
          const at = groundAt(g, x, top + ((bottom - top) * k) / 20);
          const h = onGround(g, at.u, at.v, units);
          for (const e of [
            [-0.1, -0.4],
            [1.2, 1.3],
          ] as const) {
            const moved = dilate(h, e, [1, 1], 2.5);
            most = Math.max(most, moved[0] - e[0], moved[1] - e[1]);
          }
        }
      }
    }
    expect(most).toBeGreaterThan(4);
    expect(most).toBeLessThan(MAX_GROW_EM / 1.5);
  });

  it("the ground view: the size at the center, and the rows at each scale", () => {
    const g = ground(1920, 1080, (25 * Math.PI) / 180, (50 * Math.PI) / 180);
    const center = groundAt(g, 960, 540);
    expect(center.scale).toBeCloseTo(1, 12);
    const h = onGround(g, center.u, center.v, unitsPerEm(g, 32));
    const a = apply(h, [0, 0]);
    const b = apply(h, [0.01, 0]);
    expect((b[0] - a[0]) / 0.01).toBeCloseTo(32, 3);
    expect(a[1]).toBeCloseTo(540, 9);
    for (const scale of [0.25, 0.5, 2]) {
      const row = rowAtScale(g, scale);
      expect(groundAt(g, 960, row).scale).toBeCloseTo(scale, 9);
    }
    // The bottom row is twice the center's scale.
    expect(rowAtScale(g, 2)).toBeCloseTo(1080, 0);
  });
});
