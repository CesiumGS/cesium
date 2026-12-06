// CS-1333's glyph spike, method A3: a multi-channel distance field with the
// true distance in alpha (MTSDF), sampled from an atlas (msdf.ts makes it).
// The fill reads the median of red, green and blue; the halo reads alpha,
// the true distance, since the median's corners are only right near the
// edge. Values encode 0.5 - distance / (2 range), so 0.5 is the edge.
// CS-1938: distances turn from em into pixels by the footprint along the
// distance's direction (`pxPerEm`), so the same shader draws labels under
// perspective.

@group(0) @binding(3) var atlas: texture_2d<f32>;
@group(0) @binding(4) var atlasSampler: sampler;

fn median3(v: vec3f) -> f32 {
  return max(min(v.x, v.y), min(max(v.x, v.y), v.z));
}

struct Field {
  // Signed distances in em, negative inside: the median's and alpha's.
  median: f32,
  alpha: f32,
};

fn field(g: Glyph, em: vec2f) -> Field {
  let texel = g.cell.xy + (em - g.cell.zw) * u.texelsPerEm;
  // Stay half a texel inside the cell, so no neighbor bleeds in.
  let lo = g.cell.xy + vec2f(0.5);
  let hi = g.cell.xy + max(g.cellSize.xy - vec2f(0.5), vec2f(0.5));
  let s = textureSampleLevel(atlas, atlasSampler, clamp(texel, lo, hi) / u.atlasSize, 0.0);
  let toEm = 2.0 * u.rangeEm;
  var out: Field;
  out.median = (0.5 - median3(s.rgb)) * toEm;
  out.alpha = (0.5 - s.a) * toEm;
  return out;
}

// Pixels per em along the distance's direction (CS-1938): the direction in
// em is the screen gradient of alpha's distance (`grad`) pulled back
// through the footprint, and a unit step along it spans |(n · ex, n · ey)|
// em per pixel. For a flat glyph that is the em size whatever the
// direction; where alpha is flat (beyond the field's range), the square root
// of the footprint's area scale.
fn pxPerEm(f: Footprint, grad: vec2f) -> f32 {
  let m = vec2f(f.ey.y * grad.x - f.ex.y * grad.y, f.ex.x * grad.y - f.ey.x * grad.x);
  let det = abs(f.ex.x * f.ey.y - f.ey.x * f.ex.y);
  let iso = 1.0 / sqrt(max(det, 1.0e-30));
  if (dot(m, m) < 1.0e-30) {
    return iso;
  }
  let n = normalize(m);
  return 1.0 / max(length(vec2f(dot(n, f.ex), dot(n, f.ey))), 1.0e-30);
}

@fragment
fn fsQuality(v: VOut) -> QualityOut {
  // Derivatives first, in uniform control flow.
  let fp = footprint(dpdxFine(v.em), dpdyFine(v.em));
  let g = glyphs[min(v.glyph, arrayLength(&glyphs) - 1u)];
  let f = field(g, v.em);
  let scale = pxPerEm(fp, vec2f(dpdxFine(f.alpha), dpdyFine(f.alpha)));
  let median = f.median * scale;
  let alpha = f.alpha * scale;
  var out: QualityOut;
  out.cover = vec4f(clamp(0.5 - median, 0.0, 1.0), haloOf(1.0, alpha), haloOf(2.0, alpha), 1.0);
  out.distance = vec4f(alpha, 0.0, 0.0, 0.0);
  return out;
}

@fragment
fn fsDraw(v: VOut) -> @location(0) vec4f {
  let fp = footprint(dpdxFine(v.em), dpdyFine(v.em));
  let g = glyphs[min(v.glyph, arrayLength(&glyphs) - 1u)];
  let f = field(g, v.em);
  let scale = pxPerEm(fp, vec2f(dpdxFine(f.alpha), dpdyFine(f.alpha)));
  var halo = 0.0;
  if (u.halo > 0.0) {
    halo = haloOf(u.halo, f.alpha * scale);
  }
  return composite(clamp(0.5 - f.median * scale, 0.0, 1.0), halo);
}
