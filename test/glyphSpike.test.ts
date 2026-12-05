// CS-1333's glyph spike (spikes/glyphs/): its CPU halves on the real font,
// so the GPU comparison stands on a sound reference. The coverage kernel's
// words answer the exact winding; the reference's area matches a square's
// within its stated error, and removing overlapping contours keeps the union; the field's median and alpha agree in sign
// with the winding away from the edge.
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
import { glyphWords, wordsWinding } from "../spikes/glyphs/words.ts";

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
});
