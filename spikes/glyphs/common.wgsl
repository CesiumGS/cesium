// CS-1333's glyph spike: what both methods share. One quad per glyph,
// expanded from the vertex index (six vertices per glyph), prepended to
// coverage.wgsl or field.wgsl.
//
// CS-1938: each glyph carries a 3 × 3 homography from em to pixels, so the
// same path draws flat labels (a scale and a translation), a label's local
// affine map, and labels under perspective. The quad is dilated in the
// vertex shader, after Slug's dynamic dilation (Lengyel's "Dynamic Glyph
// Dilation", 2019): each edge of the glyph's box moves out by `reach`
// pixels on screen, so every pixel a method can shade is rasterized and no
// more. New here: the move is per axis, from the inverse of the
// homography's Jacobian at the corner (each em-space edge moves by `reach`
// times the length of that axis's row of the inverse), which is exact for
// an affine map and first order under perspective.

struct Uniforms {
  viewport: vec2f,
  // The halo's width in pixels for the drawn output (0: none).
  halo: f32,
  // How far the quad's edges move out on screen, and the distance search's reach, pixels.
  reach: f32,
  textColor: vec4f,
  haloColor: vec4f,
  atlasSize: vec2f,
  texelsPerEm: f32,
  rangeEm: f32,
  // The coverage kernel's distance: 0 from its two rays, 1 Euclidean, 2 the soft glow's read-back.
  distanceMode: u32,
  // The coverage kernel's band split (the paper's section 3): 1 on, 0 rays toward + only.
  bandSplit: u32,
  pad1: u32,
  pad2: u32,
};

struct Instance {
  // The homography's rows: pixels (x right, y down) = (h0 · e, h1 · e) / (h2 · e),
  // e = (em x, em y, 1). h0.w holds the glyph's index (its bits).
  h0: vec4f,
  h1: vec4f,
  h2: vec4f,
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

// The smallest homogeneous w a corner may have: the scenes keep every glyph
// in front of the eye, and this keeps a stray one finite.
const MIN_W = 1.0e-6;
// The most an edge of the glyph's box moves out, em (view.ts MAX_GROW_EM).
// A glyph seen nearly edge-on has a Jacobian near singular, and its growth
// would have no bound. The spike's scenes reach about 8 em (the ground
// view's far labels with a 2 px halo), so the cap changes none of their
// pixels. An engine port needs a cap like this, or culls near edge-on glyphs.
const MAX_GROW_EM = 16.0;

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let inst = instances[min(ii, arrayLength(&instances) - 1u)];
  let glyphIndex = min(bitcast<u32>(inst.h0.w), arrayLength(&glyphs) - 1u);
  let g = glyphs[glyphIndex];
  let corner = CORNERS[min(vi, 5u)];
  let side = corner * 2.0 - vec2f(1.0);
  let e = mix(g.bounds.xy, g.bounds.zw, corner);
  // The Jacobian of pixels by em at the corner.
  let w = max(dot(inst.h2.xyz, vec3f(e, 1.0)), MIN_W);
  let px = vec2f(dot(inst.h0.xyz, vec3f(e, 1.0)), dot(inst.h1.xyz, vec3f(e, 1.0))) / w;
  let jx = (inst.h0.xy - px.x * inst.h2.xy) / w;
  let jy = (inst.h1.xy - px.y * inst.h2.xy) / w;
  // Rows of the inverse: |(jy.y, -jx.y)| / |det| and |(-jy.x, jx.x)| / |det|.
  let det = max(abs(jx.x * jy.y - jx.y * jy.x), 1.0e-20);
  let grow = min(u.reach * vec2f(length(vec2f(jy.y, jx.y)), length(vec2f(jy.x, jx.x))) / det, vec2f(MAX_GROW_EM));
  let em = e + side * grow;
  let p = vec3f(
    dot(inst.h0.xyz, vec3f(em, 1.0)),
    dot(inst.h1.xyz, vec3f(em, 1.0)),
    max(dot(inst.h2.xyz, vec3f(em, 1.0)), MIN_W),
  );
  var out: VOut;
  // Clip space keeps w, so em is interpolated with perspective.
  out.position = vec4f(2.0 * p.x / u.viewport.x - p.z, p.z - 2.0 * p.y / u.viewport.y, 0.0, p.z);
  out.em = em;
  out.glyph = glyphIndex;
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

// What a pixel covers in em, from the derivatives of em across the screen
// (`ex` per pixel to the right, `ey` per pixel down): the Jacobian J of em
// by pixels, with columns ex and ey.
struct Footprint {
  ex: vec2f,
  ey: vec2f,
  // Em per pixel across an edge perpendicular to em's x and to its y: the
  // lengths of J's rows. A ray along em's x antialiases over w.x.
  w: vec2f,
  // Pixels by em, J's inverse (columns: where em's x and y go on screen).
  toPx: mat2x2f,
};

fn footprint(ex: vec2f, ey: vec2f) -> Footprint {
  var f: Footprint;
  f.ex = ex;
  f.ey = ey;
  f.w = vec2f(length(vec2f(ex.x, ey.x)), length(vec2f(ex.y, ey.y)));
  let det = ex.x * ey.y - ey.x * ex.y;
  let inv = 1.0 / select(1.0e-20, det, abs(det) > 1.0e-20);
  f.toPx = mat2x2f(vec2f(ey.y, -ex.y) * inv, vec2f(-ey.x, ex.x) * inv);
  return f;
}
