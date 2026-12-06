// CS-1333's glyph spike, method A2: the coverage kernel over the glyph's
// outline (packages/core/src/shaders/coverage.slang's ray test, ported to
// WGSL), with the antialiasing of Lengyel's paper (JCGT 2017): each crossing
// of a ray counts by how far across the pixel it lies (equation 3), along x
// over the rows record and along y over the columns record (the outline
// transposed). The paper says the coverages from the two ray directions are
// averaged; how they are combined here is the spike's own (`combine`, below,
// with its derivation).
//
// CS-1938 tunes it toward the paper's method (words.ts says what the words
// hold): each band's pieces are sorted so the loop exits early (descending
// largest x for rays toward +x, as before); with `bandSplit` on, a pixel on
// the low side of its band's split fires its ray toward -x over the second
// list, sorted by ascending smallest x, with each crossing's contribution
// negated (the paper's section 3, equations 5 and 6); a piece is read as two
// four-float loads (section 4's two texels a curve). Each ray antialiases
// over the pixel's width in em across its own edges, the length of a row of
// the Jacobian of em by pixels (common.wgsl `footprint`). New here: the
// Euclidean distance is measured in pixels, each piece mapped to the screen
// by the footprint's inverse, so a halo keeps its width on screen when the
// glyph is foreshortened.
//
// Halos need a distance. `distanceMode` 0 takes it from the two rays: the
// nearest crossing along x (dx) and along y (dy) give 1 / sqrt(1/dx² +
// 1/dy²), exact for a straight edge both rays meet, and no halo where
// neither ray meets the outline within reach (off a convex corner). Mode 1
// is the Euclidean distance: every piece in the bands within reach, each
// piece's closest point by its cubic, written from the math (below). Mode 2
// is the paper's soft glow (section 6: the pixel's footprint inflated, so the
// coverage blurs): the same rays count each crossing over a ramp `reach`
// pixels either side of the edge, in the same walk as the fill, and the
// blurred coverage g is read back as a signed distance, reach · (1 − 2 g)
// pixels (`glowDistance`). Every loop is bounded by a constant and every
// index clamped (AGENTS.md, GPU safety).

@group(0) @binding(3) var<storage, read> words: array<u32>;
// The same buffer as four-float vectors: a piece starts on one, at its word offset / 4.
@group(0) @binding(4) var<storage, read> pieces: array<vec4f>;

const HEADER = 4u;
const BAND_WORDS = 4u;
const MAX_BAND_PIECES = 256u;
// The most bands the Euclidean search walks (words.ts MAX_GLYPH_BANDS).
const MAX_DISTANCE_BANDS = 32u;
const FAR = 3.0e38;

fn word(i: u32) -> u32 {
  return words[min(i, arrayLength(&words) - 1u)];
}

fn wordF(i: u32) -> f32 {
  return bitcast<f32>(word(i));
}

struct Piece {
  // x0 y0 x1 y1, then x2 y2, the largest x, the sign.
  a: vec4f,
  b: vec4f,
};

// The piece at word offset s (a multiple of 4), clamped into the buffer.
fn piece(s: u32) -> Piece {
  let last = max(arrayLength(&pieces), 2u) - 2u;
  let v = min(s / 4u, last);
  var out: Piece;
  out.a = pieces[v];
  out.b = pieces[v + 1u];
  return out;
}

struct Ray {
  // The crossings counted by how far across the pixel each lies, signed.
  soft: f32,
  // The winding number (the same either way the ray goes).
  winding: i32,
  // The distance along the ray to the nearest crossing on either side, within reach.
  nearest: f32,
  // The crossings counted over the soft glow's wider ramp, signed (0 without one).
  glow: f32,
};

// One record's ray from p (relative to the record's corner); `w` is a
// pixel's width in em across this ray's edges, `reach` the distance wanted
// in em, and `glowW` the soft glow's ramp in em (0: none; at most 2 reach).
fn ray(base: u32, p: vec2f, w: f32, reach: f32, glowW: f32) -> Ray {
  var result: Ray;
  result.soft = 0.0;
  result.winding = 0;
  result.nearest = FAR;
  result.glow = 0.0;
  let count = arrayLength(&words);
  let lastRecord = select(0u, count - BAND_WORDS, count >= BAND_WORDS);
  let head = min(base, max(count, 2u) - 2u);
  let bands = max(word(head), 1u);
  let scale = wordF(head + 1u);
  let band = clamp(i32(floor(p.y * scale)), 0, i32(bands) - 1);
  let record = min(base + HEADER + u32(band) * BAND_WORDS, lastRecord);
  let listed = word(record + 1u);
  let n = min(listed, MAX_BAND_PIECES);
  if (n == 0u) {
    result.winding = bitcast<i32>(word(record + 2u));
    result.soft = f32(result.winding);
    result.glow = result.soft;
    return result;
  }
  // Toward -x on the low side of the split: the second list, contributions negated.
  let negative = u.bandSplit != 0u && p.x < wordF(record + 3u);
  let list = base + word(record) + select(0u, listed, negative);
  let dir = select(1.0, -1.0, negative);
  let r = max(reach, 0.5 * w);
  for (var i = 0u; i < MAX_BAND_PIECES; i++) {
    if (i >= n) {
      break;
    }
    let q = piece(base + word(list + i));
    if (negative) {
      if (min(q.a.x, min(q.a.z, q.b.x)) > p.x + r) {
        break;
      }
    } else if (q.b.z < p.x - r) {
      break;
    }
    let y0 = q.a.y - p.y;
    let y2 = q.b.y - p.y;
    if (!(y0 <= 0.0 && y2 > 0.0)) {
      continue;
    }
    let y1 = q.a.w - p.y;
    let a = y0 - 2.0 * y1 + y2;
    let b = y0 - y1;
    let d = sqrt(max(b * b - a * y0, 0.0));
    let qq = b + select(d, -d, b < 0.0);
    let t1 = select(1.0e30, qq / a, abs(a) > 1.0e-30);
    let t2 = select(0.0, y0 / qq, qq != 0.0);
    let e1 = abs(t1 - clamp(t1, 0.0, 1.0));
    let e2 = abs(t2 - clamp(t2, 0.0, 1.0));
    let t = clamp(select(t2, t1, e1 <= e2), 0.0, 1.0);
    let rt = 1.0 - t;
    let x = rt * rt * (q.a.x - p.x) + 2.0 * rt * t * (q.a.z - p.x) + t * t * (q.b.x - p.x);
    let sign = select(-1.0, 1.0, q.b.w > 0.0);
    result.nearest = min(result.nearest, abs(x));
    result.soft += dir * sign * clamp(0.5 + dir * x / w, 0.0, 1.0);
    if (glowW > 0.0) {
      result.glow += dir * sign * clamp(0.5 + dir * x / glowW, 0.0, 1.0);
    }
    if (dir * x > 0.0) {
      result.winding += i32(dir * sign);
    }
  }
  return result;
}

fn dot2(v: vec2f) -> f32 {
  return dot(v, v);
}

// The distance from p to the quadratic Bézier A, B, C, written from the
// math: with P(t) = A + 2 (B - A) t + (A - 2 B + C) t², the closest point
// has (P(t) - p) · P'(t) = 0, a cubic in t. It is solved in closed form
// (Cardano's formula with one real root, the trigonometric form with
// three), each root is clamped to [0, 1] (which covers the end points), and
// the nearest wins. A near-straight piece is taken as its chord.
fn bezierDistance(p: vec2f, A: vec2f, B: vec2f, C: vec2f) -> f32 {
  let lin = 2.0 * (B - A);
  let quad = A - 2.0 * B + C;
  let off = A - p;
  let e = C - A;
  // |quad| / 4 is the most the curve leaves its chord: under 10⁻⁵ em, a line.
  let qq = dot(quad, quad);
  if (qq < 1.6e-9) {
    let t = clamp(dot(p - A, e) / max(dot(e, e), 1.0e-20), 0.0, 1.0);
    return length(A + e * t - p);
  }
  // (P(t) - p) · P'(t) / (2 qq) = t³ + k2 t² + k1 t + k0.
  let k2 = 1.5 * dot(lin, quad) / qq;
  let k1 = (2.0 * dot(off, quad) + dot(lin, lin)) / (2.0 * qq);
  let k0 = dot(off, lin) / (2.0 * qq);
  // The depressed cubic s³ + dp s + dq = 0, with t = s - k2 / 3.
  let dp = k1 - k2 * k2 / 3.0;
  let dq = (2.0 * k2 * k2 * k2) / 27.0 - k2 * k1 / 3.0 + k0;
  let disc = dq * dq * 0.25 + dp * dp * dp / 27.0;
  let shift = -k2 / 3.0;
  var best = 1.0e30;
  if (disc >= 0.0) {
    let r = sqrt(disc);
    let u = -0.5 * dq + r;
    let v = -0.5 * dq - r;
    let s = sign(u) * pow(abs(u), 1.0 / 3.0) + sign(v) * pow(abs(v), 1.0 / 3.0);
    let t = clamp(s + shift, 0.0, 1.0);
    best = dot2(off + (lin + quad * t) * t);
  } else {
    let m = 2.0 * sqrt(-dp / 3.0);
    let angle = acos(clamp(3.0 * dq / (dp * m), -1.0, 1.0)) / 3.0;
    let ts = clamp(
      vec3f(
        m * cos(angle),
        m * cos(angle - 2.0943951),
        m * cos(angle - 4.1887902),
      ) + shift,
      vec3f(0.0),
      vec3f(1.0),
    );
    let d0 = dot2(off + (lin + quad * ts.x) * ts.x);
    let d1 = dot2(off + (lin + quad * ts.y) * ts.y);
    let d2 = dot2(off + (lin + quad * ts.z) * ts.z);
    best = min(d0, min(d1, d2));
  }
  return sqrt(best);
}

// The Euclidean distance in pixels from p to the rows record's outline, if
// within `reach` pixels (else FAR). Each piece is mapped to the screen by
// the footprint's inverse before its distance is taken; the box a distance
// of `best` pixels spans in em is best · f.w either way.
fn euclidean(base: u32, p: vec2f, reach: f32, f: Footprint) -> f32 {
  let count = arrayLength(&words);
  let lastRecord = select(0u, count - BAND_WORDS, count >= BAND_WORDS);
  let head = min(base, max(count, 2u) - 2u);
  let bands = max(word(head), 1u);
  let scale = wordF(head + 1u);
  let low = clamp(i32(floor((p.y - reach * f.w.y) * scale)), 0, i32(bands) - 1);
  let high = clamp(i32(floor((p.y + reach * f.w.y) * scale)), 0, i32(bands) - 1);
  var best = reach;
  for (var k = 0u; k < MAX_DISTANCE_BANDS; k++) {
    let band = low + i32(k);
    if (band > high) {
      break;
    }
    let record = min(base + HEADER + u32(band) * BAND_WORDS, lastRecord);
    let list = base + word(record);
    let n = min(word(record + 1u), MAX_BAND_PIECES);
    for (var i = 0u; i < MAX_BAND_PIECES; i++) {
      if (i >= n) {
        break;
      }
      let q = piece(base + word(list + i));
      let span = best * f.w;
      if (q.b.z < p.x - span.x) {
        break;
      }
      if (q.a.y > p.y + span.y || q.b.y < p.y - span.y || min(q.a.x, min(q.a.z, q.b.x)) > p.x + span.x) {
        continue;
      }
      let A = f.toPx * (q.a.xy - p);
      let B = f.toPx * (q.a.zw - p);
      let C = f.toPx * (q.b.xy - p);
      best = min(best, bezierDistance(vec2f(0.0), A, B, C));
    }
  }
  return select(FAR, best, best < reach);
}

struct Coverage {
  fill: f32,
  inside: bool,
  // Distance to the outline, pixels (FAR beyond reach). The soft glow's is
  // signed (negative inside), with `inside` false.
  distance: f32,
};

// The two rays' coverages combined into one (CS-1938, the spike's own rule,
// from the paper's idea of averaging the two directions and from first
// principles). `xc` and `yc` are the rays' coverages; `tx` and `ty` the
// distance along each ray to its nearest crossing, in units of its ramp.
//
// Why: take a straight edge with unit normal (nx, ny) at distance d from the
// pixel's center, over a square pixel one ramp wide. The ray along x meets
// it at d / |nx| and ramps as clamp(0.5 + d / |nx|); the ray along y at
// d / |ny|. The pixel's exact area is the edge's position under the pixel
// projected on the normal: a trapezoid, whose middle is flat at height
// 1 / max(|nx|, |ny|) while |d| ≤ ||nx| − |ny|| / 2. There the exact
// coverage is 0.5 + d / max(|nx|, |ny|), which is the ray nearer the
// normal's direction alone: the one whose crossing is nearer, since
// tx / ty = |ny| / |nx|. A plain average is off by up to a quarter of a unit
// (an edge along y half a pixel from the center: one ray ramps, the other
// reads 0 or 1). Choosing the nearer ray outright is exact there, but it
// jumps where two rays see different pieces (corners, curves). So each ray
// weighs as the other's distance to the eighth power: the weight is near 1
// once one crossing is about 1.5 times nearer than the other, the two weigh
// alike where the distances match (where a straight edge gives xc = yc), and
// the result is continuous. A CPU check against exact areas (straight edges
// at every angle, disks, rectangles thinner than a pixel) put the eighth
// power within about 6% of choosing outright by RMS, and better at a
// square's corners; the second power's RMS was a fifth to a third higher. Distances are capped at 2 ramps,
// where both rays read their winding and agree, so the powers stay finite;
// the 10⁻⁸ terms take over whenever both crossings lie within about 0.1 ramp,
// pull the weights toward one half, and add up to about 0.036 of coverage
// error near a nearly axis-aligned edge very close to the pixel center.
fn combine(xc: f32, yc: f32, tx: f32, ty: f32) -> f32 {
  let ax = min(tx, 2.0);
  let ay = min(ty, 2.0);
  let ax2 = ax * ax;
  let ay2 = ay * ay;
  let ax8 = (ax2 * ax2) * (ax2 * ax2);
  let ay8 = (ay2 * ay2) * (ay2 * ay2);
  let wx = (ay8 + 1.0e-8) / (ax8 + ay8 + 2.0e-8);
  return clamp(mix(yc, xc, wx), 0.0, 1.0);
}

// The soft glow's signed distance in pixels from its blurred coverage g,
// over a ramp `reach` pixels either side of the edge: g = 0.5 − d / (2 reach)
// for a straight edge, so d = reach (1 − 2 g). FAR where g is 0 (beyond).
fn glowDistance(g: f32, reach: f32) -> f32 {
  return select(FAR, reach * (1.0 - 2.0 * g), g > 0.0);
}

// `reach` is the distance wanted, pixels (0: none).
fn coverage(g: Glyph, em: vec2f, f: Footprint, reach: f32) -> Coverage {
  let rel = em - g.bounds.xy;
  // The soft glow's ramp: `reach` pixels either side of the edge.
  let glow = u.distanceMode == 2u && reach > 0.0;
  let gs = select(0.0, 2.0 * reach, glow);
  let rows = ray(g.rows, rel, f.w.x, reach * f.w.x, gs * f.w.x);
  let columns = ray(g.columns, rel.yx, f.w.y, reach * f.w.y, gs * f.w.y);
  // Each ray's nearest crossing in pixels across its edges (its ramp's width).
  let tx = rows.nearest / f.w.x;
  let ty = columns.nearest / f.w.y;
  var out: Coverage;
  out.fill = combine(min(abs(rows.soft), 1.0), min(abs(columns.soft), 1.0), tx, ty);
  out.inside = rows.winding != 0;
  out.distance = FAR;
  if (reach > 0.0) {
    if (glow) {
      let blurred = combine(min(abs(rows.glow), 1.0), min(abs(columns.glow), 1.0), tx / gs, ty / gs);
      out.inside = false;
      out.distance = glowDistance(blurred, reach);
    } else if (u.distanceMode == 1u) {
      out.distance = euclidean(g.rows, rel, reach, f);
    } else if (rows.nearest < FAR || columns.nearest < FAR) {
      // Each ray's nearest crossing, in pixels along where that ray goes on screen.
      let dx = rows.nearest * length(f.toPx[0]);
      let dy = columns.nearest * length(f.toPx[1]);
      let ix = select(0.0, 1.0 / (dx * dx), rows.nearest < FAR);
      let iy = select(0.0, 1.0 / (dy * dy), columns.nearest < FAR);
      out.distance = 1.0 / sqrt(max(ix + iy, 1.0e-30));
    }
  }
  return out;
}

fn signedPixels(c: Coverage) -> f32 {
  let d = select(1.0e4, c.distance, c.distance < FAR);
  return select(d, -d, c.inside);
}

@fragment
fn fsQuality(v: VOut) -> QualityOut {
  // Derivatives first, in uniform control flow.
  let f = footprint(dpdxFine(v.em), dpdyFine(v.em));
  let g = glyphs[min(v.glyph, arrayLength(&glyphs) - 1u)];
  let c = coverage(g, v.em, f, u.reach);
  let d = signedPixels(c);
  var h1 = haloOf(1.0, d);
  var h2 = haloOf(2.0, d);
  if (u.distanceMode == 2u) {
    // The soft glow is drawn with its ramp as wide as each halo's reach
    // (the halo plus half a pixel), so each halo reads its own.
    h1 = haloOf(1.0, signedPixels(coverage(g, v.em, f, 1.5)));
    h2 = haloOf(2.0, signedPixels(coverage(g, v.em, f, 2.5)));
  }
  var out: QualityOut;
  out.cover = vec4f(c.fill, h1, h2, 1.0);
  out.distance = vec4f(d, 0.0, 0.0, 0.0);
  return out;
}

@fragment
fn fsDraw(v: VOut) -> @location(0) vec4f {
  let f = footprint(dpdxFine(v.em), dpdyFine(v.em));
  let g = glyphs[min(v.glyph, arrayLength(&glyphs) - 1u)];
  let wantHalo = u.halo > 0.0;
  let c = coverage(g, v.em, f, select(0.0, u.reach, wantHalo));
  var halo = 0.0;
  if (wantHalo) {
    halo = haloOf(u.halo, signedPixels(c));
  }
  return composite(c.fill, halo);
}
