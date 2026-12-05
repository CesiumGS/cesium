// CS-1333's glyph spike, method A2: the coverage kernel over the glyph's
// outline (packages/core/src/shaders/coverage.slang's words and its ray
// test, ported to WGSL), with Slug's antialiasing: each crossing of a ray
// counts by how far across the pixel it lies, along +x over the rows record
// and along +y over the columns record (the outline transposed, same
// words), and the two coverages are combined, each weighted by how near
// its nearest crossing is (Lengyel, JCGT 2017).
//
// Halos need a distance. `distanceMode` 0 takes it from the two rays: the
// nearest crossing along x (dx) and along y (dy) give 1 / sqrt(1/dx² +
// 1/dy²), exact for a straight edge both rays meet, and no halo where
// neither ray meets the outline within reach (off a convex corner). Mode 1
// is the Euclidean distance: every piece in the bands within reach, each
// piece's closest point by its cubic, written from the math (below). Every loop is
// bounded by a constant and every index clamped (AGENTS.md, GPU safety).

@group(0) @binding(3) var<storage, read> words: array<u32>;

const HEADER = 4u;
const BAND_WORDS = 3u;
const PIECE_WORDS = 8u;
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

struct Ray {
  // The crossings counted by how far across the pixel each lies, signed.
  soft: f32,
  // The winding number to +x.
  winding: i32,
  // The distance along the ray to the nearest crossing on either side, within reach.
  nearest: f32,
};

// One record's ray from p (relative to the record's corner); `w` is a
// pixel in em, `reach` the distance wanted in em.
fn ray(base: u32, p: vec2f, w: f32, reach: f32) -> Ray {
  var result: Ray;
  result.soft = 0.0;
  result.winding = 0;
  result.nearest = FAR;
  let count = arrayLength(&words);
  let lastRecord = select(0u, count - BAND_WORDS, count >= BAND_WORDS);
  let lastPiece = select(0u, count - PIECE_WORDS, count >= PIECE_WORDS);
  let head = min(base, max(count, 2u) - 2u);
  let bands = max(word(head), 1u);
  let scale = wordF(head + 1u);
  let band = clamp(i32(floor(p.y * scale)), 0, i32(bands) - 1);
  let record = min(base + HEADER + u32(band) * BAND_WORDS, lastRecord);
  let list = base + word(record);
  let n = min(word(record + 1u), MAX_BAND_PIECES);
  if (n == 0u) {
    result.winding = bitcast<i32>(word(record + 2u));
    result.soft = f32(result.winding);
    return result;
  }
  let r = max(reach, 0.5 * w);
  for (var i = 0u; i < MAX_BAND_PIECES; i++) {
    if (i >= n) {
      break;
    }
    let s = min(base + word(list + i), lastPiece);
    if (wordF(s + 6u) < p.x - r) {
      break;
    }
    let y0 = wordF(s + 1u) - p.y;
    let y2 = wordF(s + 5u) - p.y;
    if (!(y0 <= 0.0 && y2 > 0.0)) {
      continue;
    }
    let y1 = wordF(s + 3u) - p.y;
    let a = y0 - 2.0 * y1 + y2;
    let b = y0 - y1;
    let d = sqrt(max(b * b - a * y0, 0.0));
    let q = b + select(d, -d, b < 0.0);
    let t1 = select(1.0e30, q / a, abs(a) > 1.0e-30);
    let t2 = select(0.0, y0 / q, q != 0.0);
    let e1 = abs(t1 - clamp(t1, 0.0, 1.0));
    let e2 = abs(t2 - clamp(t2, 0.0, 1.0));
    let t = clamp(select(t2, t1, e1 <= e2), 0.0, 1.0);
    let rt = 1.0 - t;
    let x = rt * rt * (wordF(s) - p.x) + 2.0 * rt * t * (wordF(s + 2u) - p.x) + t * t * (wordF(s + 4u) - p.x);
    let sign = select(-1.0, 1.0, wordF(s + 7u) > 0.0);
    result.nearest = min(result.nearest, abs(x));
    result.soft += sign * clamp(0.5 + x / w, 0.0, 1.0);
    if (x > 0.0) {
      result.winding += i32(sign);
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

// The Euclidean distance from p to the rows record's outline, if within
// `reach` em (else FAR).
fn euclidean(base: u32, p: vec2f, reach: f32) -> f32 {
  let count = arrayLength(&words);
  let lastRecord = select(0u, count - BAND_WORDS, count >= BAND_WORDS);
  let lastPiece = select(0u, count - PIECE_WORDS, count >= PIECE_WORDS);
  let head = min(base, max(count, 2u) - 2u);
  let bands = max(word(head), 1u);
  let scale = wordF(head + 1u);
  let low = clamp(i32(floor((p.y - reach) * scale)), 0, i32(bands) - 1);
  let high = clamp(i32(floor((p.y + reach) * scale)), 0, i32(bands) - 1);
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
      let s = min(base + word(list + i), lastPiece);
      if (wordF(s + 6u) < p.x - best) {
        break;
      }
      let A = vec2f(wordF(s), wordF(s + 1u));
      let B = vec2f(wordF(s + 2u), wordF(s + 3u));
      let C = vec2f(wordF(s + 4u), wordF(s + 5u));
      if (A.y > p.y + best || C.y < p.y - best || min(A.x, min(B.x, C.x)) > p.x + best) {
        continue;
      }
      best = min(best, bezierDistance(p, A, B, C));
    }
  }
  return select(FAR, best, best < reach);
}

struct Coverage {
  fill: f32,
  inside: bool,
  // Distance to the outline, em (FAR beyond reach).
  distance: f32,
};

fn coverage(g: Glyph, em: vec2f, size: f32, wantDistance: bool) -> Coverage {
  let w = 1.0 / size;
  let reach = select(0.0, u.reach * w, wantDistance);
  let rel = em - g.bounds.xy;
  let rows = ray(g.rows, rel, w, reach);
  let columns = ray(g.columns, rel.yx, w, reach);
  // Slug's combination: each ray counts by how near the pixel's center its
  // nearest crossing is (within half a pixel), and where neither has one,
  // both rays agree on the winding.
  let xc = min(abs(rows.soft), 1.0);
  let yc = min(abs(columns.soft), 1.0);
  let xw = clamp(1.0 - 2.0 * rows.nearest / w, 0.0, 1.0);
  let yw = clamp(1.0 - 2.0 * columns.nearest / w, 0.0, 1.0);
  var out: Coverage;
  out.fill = clamp(max((xc * xw + yc * yw) / max(xw + yw, 1.0 / 65536.0), min(xc, yc)), 0.0, 1.0);
  out.inside = rows.winding != 0;
  out.distance = FAR;
  if (wantDistance) {
    if (u.distanceMode == 1u) {
      out.distance = euclidean(g.rows, rel, reach);
    } else if (rows.nearest < FAR || columns.nearest < FAR) {
      let ix = select(0.0, 1.0 / (rows.nearest * rows.nearest), rows.nearest < FAR);
      let iy = select(0.0, 1.0 / (columns.nearest * columns.nearest), columns.nearest < FAR);
      out.distance = 1.0 / sqrt(max(ix + iy, 1.0e-30));
    }
  }
  return out;
}

fn signedPixels(c: Coverage, size: f32) -> f32 {
  let d = select(1.0e4, c.distance * size, c.distance < FAR);
  return select(d, -d, c.inside);
}

@fragment
fn fsQuality(v: VOut) -> QualityOut {
  let g = glyphs[min(v.glyph, arrayLength(&glyphs) - 1u)];
  let c = coverage(g, v.em, v.size, true);
  let d = signedPixels(c, v.size);
  var out: QualityOut;
  out.cover = vec4f(c.fill, haloOf(1.0, d), haloOf(2.0, d), 1.0);
  out.distance = vec4f(d, 0.0, 0.0, 0.0);
  return out;
}

@fragment
fn fsDraw(v: VOut) -> @location(0) vec4f {
  let g = glyphs[min(v.glyph, arrayLength(&glyphs) - 1u)];
  let wantHalo = u.halo > 0.0;
  let c = coverage(g, v.em, v.size, wantHalo);
  var halo = 0.0;
  if (wantHalo) {
    halo = haloOf(u.halo, signedPixels(c, v.size));
  }
  return composite(c.fill, halo);
}
