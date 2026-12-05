// CS-1333's glyph spike: what both methods share. One quad per glyph,
// grown by `reach` pixels for antialiasing and halos, expanded from the
// vertex index (six vertices per glyph). Prepended to coverage.wgsl or
// field.wgsl.

struct Uniforms {
  viewport: vec2f,
  // The halo's width in pixels for the drawn output (0: none).
  halo: f32,
  // How far the quad grows past the glyph's bounds, and the distance search's reach, pixels.
  reach: f32,
  textColor: vec4f,
  haloColor: vec4f,
  atlasSize: vec2f,
  texelsPerEm: f32,
  rangeEm: f32,
  // The coverage kernel's distance: 0 from its two rays, 1 Euclidean.
  distanceMode: u32,
  pad0: u32,
  pad1: u32,
  pad2: u32,
};

struct Instance {
  // The pen's position on the baseline, pixels (y down).
  pos: vec2f,
  // The em size, pixels.
  size: f32,
  glyph: u32,
};

struct Glyph {
  // The outline's bounds, em: x0, y0, x1, y1.
  bounds: vec4f,
  // The coverage kernel's two records: word offsets.
  rows: u32,
  columns: u32,
  pad0: u32,
  pad1: u32,
  // The field's cell: its texel origin (x, y) and the em position of that corner.
  cell: vec4f,
  // The cell's size in texels.
  cellSize: vec4f,
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> instances: array<Instance>;
@group(0) @binding(2) var<storage, read> glyphs: array<Glyph>;

struct VOut {
  @builtin(position) position: vec4f,
  // The fragment's position in em, relative to the glyph's origin.
  @location(0) em: vec2f,
  @location(1) @interpolate(flat) glyph: u32,
  @location(2) @interpolate(flat) size: f32,
};

struct QualityOut {
  // Fill, halo of 1 px, halo of 2 px (blended "over").
  @location(0) cover: vec4f,
  // The signed distance the halo reads, pixels, negative inside (blended "min").
  @location(1) distance: vec4f,
};

const CORNERS = array<vec2f, 6>(
  vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0),
  vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0),
);

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let inst = instances[min(ii, arrayLength(&instances) - 1u)];
  let glyphIndex = min(inst.glyph, arrayLength(&glyphs) - 1u);
  let g = glyphs[glyphIndex];
  let size = max(inst.size, 1.0);
  let grow = u.reach / size;
  let em = mix(g.bounds.xy - vec2f(grow), g.bounds.zw + vec2f(grow), CORNERS[min(vi, 5u)]);
  let px = inst.pos + vec2f(em.x, -em.y) * size;
  var out: VOut;
  out.position = vec4f(px.x / u.viewport.x * 2.0 - 1.0, 1.0 - px.y / u.viewport.y * 2.0, 0.0, 1.0);
  out.em = em;
  out.glyph = glyphIndex;
  out.size = size;
  return out;
}

// A halo of width h pixels from a signed distance in pixels (negative inside).
fn haloOf(h: f32, d: f32) -> f32 {
  return clamp(h + 0.5 - d, 0.0, 1.0);
}

// Text over its halo, premultiplied.
fn composite(fill: f32, halo: f32) -> vec4f {
  let rest = (1.0 - fill) * halo;
  return vec4f(fill * u.textColor.rgb + rest * u.haloColor.rgb, fill + rest);
}
