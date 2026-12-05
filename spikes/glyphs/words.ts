// A glyph's outline in the coverage kernel's words (packages/core/src/
// shaders/coverage.slang, written for trims by src/brep/gpuTrims.ts), for
// CS-1333's glyph spike. The words are unchanged: a glyph has two records in
// them, one banded in y (the ray along +x) and one of the outline transposed,
// banded in x (the ray along +y), which Slug's two-ray antialiasing reads.
// The second record is a second use of the same format, not a new version.
//
//   0 bands B   1 f32 B / extent   2 pieces   3 0
//   4 + 3 b: band b's list offset, count, constant winding (i32)
//   then the lists (each entry a piece's offset), then the pieces, 8 words:
//   f32 x0 y0 x1 y1 x2 y2 (relative to the record's corner), the largest of
//   x0 x1 x2, the sign (f32 ±1).

import type { GlyphOutline, Vec2 } from "./font.ts";
import { monotoneParts, pointAt, quadOf, type Quad } from "./geometry.ts";

export const HEADER_WORDS = 4;
export const BAND_WORDS = 3;
export const PIECE_WORDS = 8;
/** coverage.slang's `MAX_BAND_PIECES`: the most a band's list is read for. */
export const MAX_BAND_PIECES = 256;
/** The most bands a glyph's record has (trims allow 256; a glyph needs far fewer). */
export const MAX_GLYPH_BANDS = 32;
/** Bands double while a band lists more pieces than this on average (gpuTrims.ts's value). */
const TARGET_PER_BAND = 1.5;
/** A band's range holds a piece this far over, as a share of the extent (float32 rounding). */
const BAND_PAD = 1e-5;

export interface GlyphRecord {
  readonly words: Uint32Array;
  readonly bands: number;
  readonly pieces: number;
  readonly maxPerBand: number;
}

export interface GlyphWords {
  /** Banded in y, coordinates relative to (xMin, yMin). */
  readonly rows: GlyphRecord;
  /** The outline transposed (x and y swapped), banded in the original x, relative to (yMin, xMin). */
  readonly columns: GlyphRecord;
}

/** Both records of a glyph. */
export function glyphWords(glyph: GlyphOutline): GlyphWords {
  const [x0, y0, x1, y1] = glyph.bounds;
  const quads = glyph.contours.flatMap((c) => c.map(quadOf));
  const rel = (q: Quad, swap: boolean): Quad =>
    q.map((p) =>
      swap
        ? ([p[1] - y0, p[0] - x0] as Vec2)
        : ([p[0] - x0, p[1] - y0] as Vec2),
    ) as unknown as Quad;
  return {
    rows: record(
      quads.map((q) => rel(q, false)),
      y1 - y0,
    ),
    columns: record(
      quads.map((q) => rel(q, true)),
      x1 - x0,
    ),
  };
}

interface Piece {
  readonly c: readonly number[];
  readonly reach: number;
  readonly sign: 1 | -1;
}

function record(quads: readonly Quad[], height: number): GlyphRecord {
  const pieces: Piece[] = [];
  for (const q of quads) {
    for (const p of monotoneParts(q, 1)) {
      const up = p[0][1] <= p[2][1];
      const o = up ? p : ([p[2], p[1], p[0]] as Quad);
      pieces.push({
        c: [o[0][0], o[0][1], o[1][0], o[1][1], o[2][0], o[2][1]],
        reach: Math.max(o[0][0], o[1][0], o[2][0]),
        sign: up ? 1 : -1,
      });
    }
  }
  const pad = BAND_PAD * height;
  const bandsOf = (count: number): { low: number[]; high: number[] } => {
    const scale = height > 0 ? count / height : 0;
    const at = (v: number): number =>
      Math.min(Math.max(Math.floor(v * scale), 0), count - 1);
    return {
      low: pieces.map((p) => at(p.c[1]! - pad)),
      high: pieces.map((p) => at(p.c[5]! + pad)),
    };
  };
  const mean = (count: number): number => {
    const { low, high } = bandsOf(count);
    let total = 0;
    for (let i = 0; i < pieces.length; i++) {
      total += high[i]! - low[i]! + 1;
    }
    return total / count;
  };
  let bands = 1;
  if (height > 0 && pieces.length > 0) {
    let current = mean(1);
    while (current > TARGET_PER_BAND && bands < MAX_GLYPH_BANDS) {
      const next = mean(bands * 2);
      if (next > 0.9 * current) {
        break;
      }
      bands *= 2;
      current = next;
    }
  }
  const { low, high } = bandsOf(bands);
  const lists: number[][] = Array.from({ length: bands }, () => []);
  for (let i = 0; i < pieces.length; i++) {
    for (let b = low[i]!; b <= high[i]!; b++) {
      lists[b]!.push(i);
    }
  }
  for (const list of lists) {
    list.sort((a, b) => pieces[b]!.reach - pieces[a]!.reach);
  }
  const entries = lists.reduce((n, l) => n + l.length, 0);
  const listsStart = HEADER_WORDS + BAND_WORDS * bands;
  const piecesStart = listsStart + entries;
  const words = new Uint32Array(piecesStart + PIECE_WORDS * pieces.length);
  const f32 = new Float32Array(words.buffer);
  words[0] = bands;
  f32[1] = height > 0 ? bands / height : 0;
  words[2] = pieces.length;
  let at = listsStart;
  let maxPerBand = 0;
  lists.forEach((list, b) => {
    const r = HEADER_WORDS + BAND_WORDS * b;
    words[r] = at;
    words[r + 1] = list.length;
    // A band no piece overlaps has no outline at its height: outside.
    words[r + 2] = 0;
    maxPerBand = Math.max(maxPerBand, list.length);
    for (const i of list) {
      words[at++] = piecesStart + PIECE_WORDS * i;
    }
  });
  pieces.forEach((p, i) => {
    const o = piecesStart + PIECE_WORDS * i;
    for (let k = 0; k < 6; k++) {
      f32[o + k] = p.c[k]!;
    }
    f32[o + 6] = Math.fround(p.reach);
    f32[o + 7] = p.sign;
  });
  return { words, bands, pieces: pieces.length, maxPerBand };
}

/**
 * The kernel's winding test on the words, in float64 (coverage.slang's
 * `crossings` without the reach): a CPU twin for the spike's tests.
 */
export function wordsWinding(words: Uint32Array, p: Vec2): number {
  const f32 = new Float32Array(words.buffer, words.byteOffset, words.length);
  const bands = words[0]!;
  const scale = f32[1]!;
  const band = Math.min(Math.max(Math.floor(p[1] * scale), 0), bands - 1);
  const r = HEADER_WORDS + BAND_WORDS * band;
  const list = words[r]!;
  const count = Math.min(words[r + 1]!, MAX_BAND_PIECES);
  if (count === 0) {
    return words[r + 2]! | 0;
  }
  let winding = 0;
  for (let i = 0; i < count; i++) {
    const s = words[list + i]!;
    const y0 = f32[s + 1]! - p[1];
    const y2 = f32[s + 5]! - p[1];
    if (!(y0 <= 0 && y2 > 0)) {
      continue;
    }
    const q: Quad = [
      [f32[s]!, f32[s + 1]!],
      [f32[s + 2]!, f32[s + 3]!],
      [f32[s + 4]!, f32[s + 5]!],
    ];
    const y1 = f32[s + 3]! - p[1];
    const a = y0 - 2 * y1 + y2;
    const b = y0 - y1;
    const d = Math.sqrt(Math.max(b * b - a * y0, 0));
    const qq = b + (b < 0 ? -d : d);
    const t1 = Math.abs(a) > 1e-30 ? qq / a : 1e30;
    const t2 = qq !== 0 ? y0 / qq : 0;
    const c = (t: number): number => Math.min(Math.max(t, 0), 1);
    const t = c(Math.abs(t1 - c(t1)) <= Math.abs(t2 - c(t2)) ? t1 : t2);
    if (pointAt(q, t)[0] - p[0] > 0) {
      winding += f32[s + 7]! > 0 ? 1 : -1;
    }
  }
  return winding;
}
