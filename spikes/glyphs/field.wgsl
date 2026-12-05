// CS-1333's glyph spike, method A3: a multi-channel distance field with the
// true distance in alpha (MTSDF), sampled from an atlas (msdf.ts makes it).
// The fill reads the median of red, green and blue; the halo reads alpha,
// the true distance, since the median's corners are only right near the
// edge. Values encode 0.5 - distance / (2 range), so 0.5 is the edge.

@group(0) @binding(3) var atlas: texture_2d<f32>;
@group(0) @binding(4) var atlasSampler: sampler;

fn median3(v: vec3f) -> f32 {
  return max(min(v.x, v.y), min(max(v.x, v.y), v.z));
}

struct Field {
  // Signed distances in pixels, negative inside: the median's and alpha's.
  median: f32,
  alpha: f32,
};

fn field(g: Glyph, em: vec2f, size: f32) -> Field {
  let texel = g.cell.xy + (em - g.cell.zw) * u.texelsPerEm;
  // Stay half a texel inside the cell, so no neighbor bleeds in.
  let lo = g.cell.xy + vec2f(0.5);
  let hi = g.cell.xy + max(g.cellSize.xy - vec2f(0.5), vec2f(0.5));
  let s = textureSampleLevel(atlas, atlasSampler, clamp(texel, lo, hi) / u.atlasSize, 0.0);
  let toPixels = 2.0 * u.rangeEm * size;
  var out: Field;
  out.median = (0.5 - median3(s.rgb)) * toPixels;
  out.alpha = (0.5 - s.a) * toPixels;
  return out;
}

@fragment
fn fsQuality(v: VOut) -> QualityOut {
  let g = glyphs[min(v.glyph, arrayLength(&glyphs) - 1u)];
  let f = field(g, v.em, v.size);
  var out: QualityOut;
  out.cover = vec4f(clamp(0.5 - f.median, 0.0, 1.0), haloOf(1.0, f.alpha), haloOf(2.0, f.alpha), 1.0);
  out.distance = vec4f(f.alpha, 0.0, 0.0, 0.0);
  return out;
}

@fragment
fn fsDraw(v: VOut) -> @location(0) vec4f {
  let g = glyphs[min(v.glyph, arrayLength(&glyphs) - 1u)];
  let f = field(g, v.em, v.size);
  var halo = 0.0;
  if (u.halo > 0.0) {
    halo = haloOf(u.halo, f.alpha);
  }
  return composite(clamp(0.5 - f.median, 0.0, 1.0), halo);
}
