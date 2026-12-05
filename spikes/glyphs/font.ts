// A minimal TrueType reader for CS-1333's glyph spike: enough of `cmap`,
// `head`, `hhea`, `hmtx`, `maxp`, `loca` and `glyf` to get a glyph's
// quadratic outline and advance. No hinting, no kerning, no shaping: the
// spike lays out one line by advances (labels are shaped by the runtime,
// CS-1326). Throwaway code; nothing in a package imports it.

/** A point of an outline, em units, y up. */
export type Vec2 = readonly [number, number];

/** One piece of a contour: a line (`c` absent) or a quadratic Bézier. */
export interface Edge {
  readonly p0: Vec2;
  /** The control point of a quadratic; absent for a line. */
  readonly c?: Vec2;
  readonly p1: Vec2;
  /** The outline is cut before this edge (an interior piece was removed): a corner. */
  readonly cut?: boolean;
}

/** A glyph's closed contours, in em units (font units over unitsPerEm), y up. */
export interface GlyphOutline {
  readonly id: number;
  readonly contours: readonly (readonly Edge[])[];
  /** [xMin, yMin, xMax, yMax], em; all 0 for an empty glyph. */
  readonly bounds: readonly [number, number, number, number];
  /** The advance width, em. */
  readonly advance: number;
}

export interface Font {
  readonly unitsPerEm: number;
  readonly glyphCount: number;
  /** The glyph for a code point (0, .notdef, when the font has none). */
  glyphFor(codePoint: number): number;
  outline(glyph: number): GlyphOutline;
}

interface Table {
  readonly offset: number;
  readonly length: number;
}

/** Reads a TrueType (glyf) font. Throws on a CFF font or a missing table. */
export function readFont(bytes: ArrayBuffer): Font {
  const view = new DataView(bytes);
  const tables = new Map<string, Table>();
  const count = view.getUint16(4);
  for (let i = 0; i < count; i++) {
    const at = 12 + 16 * i;
    const tag = String.fromCharCode(
      view.getUint8(at),
      view.getUint8(at + 1),
      view.getUint8(at + 2),
      view.getUint8(at + 3),
    );
    tables.set(tag, {
      offset: view.getUint32(at + 8),
      length: view.getUint32(at + 12),
    });
  }
  const table = (tag: string): Table => {
    const t = tables.get(tag);
    if (!t) {
      throw new Error(`font: no ${tag} table (a TrueType font is needed)`);
    }
    return t;
  };
  const head = table("head");
  const unitsPerEm = view.getUint16(head.offset + 18);
  const longLoca = view.getInt16(head.offset + 50) === 1;
  const glyphCount = view.getUint16(table("maxp").offset + 4);
  const hhea = table("hhea");
  const longMetrics = view.getUint16(hhea.offset + 34);
  const hmtx = table("hmtx");
  const loca = table("loca");
  const glyf = table("glyf");

  const advanceOf = (glyph: number): number =>
    view.getUint16(hmtx.offset + 4 * Math.min(glyph, longMetrics - 1));
  const glyphRange = (glyph: number): [number, number] => {
    if (longLoca) {
      return [
        view.getUint32(loca.offset + 4 * glyph),
        view.getUint32(loca.offset + 4 * glyph + 4),
      ];
    }
    return [
      2 * view.getUint16(loca.offset + 2 * glyph),
      2 * view.getUint16(loca.offset + 2 * glyph + 2),
    ];
  };

  const cmap = readCmap(view, table("cmap"));

  /** A glyph's contours as on/off points in font units, after composite transforms. */
  const points = (glyph: number, depth: number): Pt[][] => {
    if (glyph < 0 || glyph >= glyphCount || depth > 8) {
      return [];
    }
    const [start, end] = glyphRange(glyph);
    if (end <= start) {
      return [];
    }
    const at = glyf.offset + start;
    const contours = view.getInt16(at);
    if (contours >= 0) {
      return simpleGlyph(view, at, contours);
    }
    return compositeGlyph(view, at + 10, (g) => points(g, depth + 1));
  };

  const cache = new Map<number, GlyphOutline>();
  return {
    unitsPerEm,
    glyphCount,
    glyphFor: (codePoint) => cmap(codePoint),
    outline(glyph) {
      const hit = cache.get(glyph);
      if (hit) {
        return hit;
      }
      const s = 1 / unitsPerEm;
      const contours = points(glyph, 0)
        .map((c) => contourEdges(c, s))
        .filter((c) => c.length > 0);
      const bounds = boundsOf(contours);
      const outline = {
        id: glyph,
        contours,
        bounds,
        advance: advanceOf(glyph) * s,
      };
      cache.set(glyph, outline);
      return outline;
    },
  };
}

interface Pt {
  x: number;
  y: number;
  on: boolean;
}

function simpleGlyph(view: DataView, at: number, contours: number): Pt[][] {
  const ends: number[] = [];
  let p = at + 10;
  for (let i = 0; i < contours; i++) {
    ends.push(view.getUint16(p));
    p += 2;
  }
  const n = contours > 0 ? ends[contours - 1]! + 1 : 0;
  const instructions = view.getUint16(p);
  p += 2 + instructions;
  const flags: number[] = [];
  while (flags.length < n) {
    const f = view.getUint8(p++);
    flags.push(f);
    if (f & 8) {
      let repeat = view.getUint8(p++);
      while (repeat-- > 0 && flags.length < n) {
        flags.push(f);
      }
    }
  }
  const coords = (short: number, same: number): number[] => {
    const out: number[] = [];
    let v = 0;
    for (const f of flags) {
      if (f & short) {
        const d = view.getUint8(p++);
        v += f & same ? d : -d;
      } else if (!(f & same)) {
        v += view.getInt16(p);
        p += 2;
      }
      out.push(v);
    }
    return out;
  };
  const xs = coords(2, 16);
  const ys = coords(4, 32);
  const result: Pt[][] = [];
  let first = 0;
  for (const last of ends) {
    const contour: Pt[] = [];
    for (let i = first; i <= last; i++) {
      contour.push({ x: xs[i]!, y: ys[i]!, on: (flags[i]! & 1) !== 0 });
    }
    result.push(contour);
    first = last + 1;
  }
  return result;
}

function compositeGlyph(
  view: DataView,
  at: number,
  child: (glyph: number) => Pt[][],
): Pt[][] {
  const result: Pt[][] = [];
  let p = at;
  for (;;) {
    const flags = view.getUint16(p);
    const glyph = view.getUint16(p + 2);
    p += 4;
    let dx: number;
    let dy: number;
    if (flags & 1) {
      dx = view.getInt16(p);
      dy = view.getInt16(p + 2);
      p += 4;
    } else {
      dx = view.getInt8(p);
      dy = view.getInt8(p + 1);
      p += 2;
    }
    let a = 1;
    let b = 0;
    let c = 0;
    let d = 1;
    const f2dot14 = (o: number): number => view.getInt16(o) / 16384;
    if (flags & 8) {
      a = d = f2dot14(p);
      p += 2;
    } else if (flags & 0x40) {
      a = f2dot14(p);
      d = f2dot14(p + 2);
      p += 4;
    } else if (flags & 0x80) {
      a = f2dot14(p);
      b = f2dot14(p + 2);
      c = f2dot14(p + 4);
      d = f2dot14(p + 6);
      p += 8;
    }
    // ARGS_ARE_XY_VALUES (2) is assumed: point matching is not read.
    if (!(flags & 2)) {
      dx = 0;
      dy = 0;
    }
    for (const contour of child(glyph)) {
      result.push(
        contour.map((q) => ({
          x: a * q.x + c * q.y + dx,
          y: b * q.x + d * q.y + dy,
          on: q.on,
        })),
      );
    }
    if (!(flags & 0x20)) {
      break;
    }
  }
  return result;
}

/** On and off points to edges, with implied on points between two off ones. */
function contourEdges(points: readonly Pt[], s: number): Edge[] {
  const n = points.length;
  if (n < 2) {
    return [];
  }
  const v = (q: { x: number; y: number }): Vec2 => [q.x * s, q.y * s];
  const mid = (a: Pt, b: Pt): Pt => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    on: true,
  });
  // Start at an on point (or the midpoint of the first two off points).
  let startIndex = points.findIndex((q) => q.on);
  let start: Pt;
  if (startIndex < 0) {
    start = mid(points[0]!, points[1]!);
    startIndex = 0;
  } else {
    start = points[startIndex]!;
    startIndex += 1;
  }
  const edges: Edge[] = [];
  let current = start;
  let control: Pt | undefined;
  for (let k = 0; k < n; k++) {
    const q = points[(startIndex + k) % n]!;
    if (q.on) {
      edges.push(
        control
          ? { p0: v(current), c: v(control), p1: v(q) }
          : { p0: v(current), p1: v(q) },
      );
      current = q;
      control = undefined;
    } else if (control) {
      const m = mid(control, q);
      edges.push({ p0: v(current), c: v(control), p1: v(m) });
      current = m;
      control = q;
    } else {
      control = q;
    }
  }
  if (current !== start || control) {
    edges.push(
      control
        ? { p0: v(current), c: v(control), p1: v(start) }
        : { p0: v(current), p1: v(start) },
    );
  }
  return edges.filter(
    (e) =>
      e.p0[0] !== e.p1[0] ||
      e.p0[1] !== e.p1[1] ||
      (e.c !== undefined && (e.c[0] !== e.p0[0] || e.c[1] !== e.p0[1])),
  );
}

function boundsOf(
  contours: readonly (readonly Edge[])[],
): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const contour of contours) {
    for (const e of contour) {
      for (const p of e.c ? [e.p0, e.c, e.p1] : [e.p0, e.p1]) {
        x0 = Math.min(x0, p[0]);
        y0 = Math.min(y0, p[1]);
        x1 = Math.max(x1, p[0]);
        y1 = Math.max(y1, p[1]);
      }
    }
  }
  return x0 === Infinity ? [0, 0, 0, 0] : [x0, y0, x1, y1];
}

function readCmap(view: DataView, cmap: Table): (codePoint: number) => number {
  const count = view.getUint16(cmap.offset + 2);
  let best = -1;
  let bestFormat = 0;
  for (let i = 0; i < count; i++) {
    const at = cmap.offset + 4 + 8 * i;
    const platform = view.getUint16(at);
    const encoding = view.getUint16(at + 2);
    const offset = cmap.offset + view.getUint32(at + 4);
    const format = view.getUint16(offset);
    const unicode = platform === 0 || (platform === 3 && encoding !== 0);
    if (unicode && (format === 12 || (format === 4 && bestFormat !== 12))) {
      best = offset;
      bestFormat = format;
    }
  }
  if (best < 0) {
    return () => 0;
  }
  if (bestFormat === 12) {
    const groups = view.getUint32(best + 12);
    return (cp) => {
      for (let g = 0; g < groups; g++) {
        const at = best + 16 + 12 * g;
        const lo = view.getUint32(at);
        const hi = view.getUint32(at + 4);
        if (cp >= lo && cp <= hi) {
          return view.getUint32(at + 8) + cp - lo;
        }
      }
      return 0;
    };
  }
  const segments = view.getUint16(best + 6) / 2;
  const ends = best + 14;
  const starts = ends + 2 * segments + 2;
  const deltas = starts + 2 * segments;
  const ranges = deltas + 2 * segments;
  return (cp) => {
    if (cp > 0xffff) {
      return 0;
    }
    for (let s = 0; s < segments; s++) {
      if (cp > view.getUint16(ends + 2 * s)) {
        continue;
      }
      const start = view.getUint16(starts + 2 * s);
      if (cp < start) {
        return 0;
      }
      const delta = view.getInt16(deltas + 2 * s);
      const range = view.getUint16(ranges + 2 * s);
      if (range === 0) {
        return (cp + delta) & 0xffff;
      }
      const g = view.getUint16(ranges + 2 * s + range + 2 * (cp - start));
      return g === 0 ? 0 : (g + delta) & 0xffff;
    }
    return 0;
  };
}
