// Surface projection spike (docs/design/surface-projection.md, section 4): the
// candidate mechanisms for drawing marks (strokes and fills) onto receivers,
// on a synthetic terrain, so their costs and their quality can be compared.
//
// - Receiver-side (M2): the receiver's own fragment shader reads its screen
//   bin's marks, evaluates each one's coverage at its own position, and mixes
//   them into its base color before lighting.
// - Deferred from depth (M1a, binned compute; M1b, volumes as 1.x draws them,
//   without a stencil): after the opaque pass, each pixel's position is rebuilt
//   from depth and the marks are blended over the lit color.
// - Texture space (M3): the marks are drawn into a slice per terrain tile
//   (as imagery is), and the receiver samples its slice.
//
// Positions are float32 meters in a local east-north-up frame; the view's
// matrices are camera-relative. The projection is reversed and infinite, so
// depth is near / distance along the view axis, and the sky is 0.
//
// GPU safety (AGENTS.md): every loop is bounded by a constant, every index is
// clamped, and every list that can fill counts what it dropped.

const GRID: u32 = 33u;
const TILE_PX: u32 = 32u;
const BIN_CAP: u32 = 256u;
const MAX_BINS: u32 = 4096u;
const MAX_BINS_PER_ITEM: u32 = 4096u;
const SLICE_TEXELS: f32 = 256.0;
const NEAR: f32 = 1.0;

struct View {
  viewProj: mat4x4f,
  invViewProj: mat4x4f,
  // xyz: the camera; w: the focal length in pixels.
  camera: vec4f,
  // width, height, bins across, bins down.
  screen: vec4f,
  // xyz: the direction to the sun.
  sun: vec4f,
  // x: items.
  counts: vec4u,
};

struct Tile {
  origin: vec2f,
  size: f32,
  slice: i32,
};

// A mark: a stroke segment (kind 0, p0 to p1) or a fill triangle (kind 1,
// p0, p1, p2, counterclockwise). Marks of one record (a polyline, a polygon)
// are contiguous, and blend once per pixel as one.
struct Item {
  p01: vec4f,
  p2: vec2f,
  zRange: vec2f,
  kind: u32,
  // Strokes: half the width, in pixels.
  halfWidth: f32,
  record: u32,
  // Fills: a bit per edge (p0p1, p1p2, p2p0) that is the polygon's outline.
  // Interior edges aren't antialiased, so a polygon's triangles meet seamlessly.
  edges: u32,
  color: vec4f,
};

struct Slice {
  origin: vec2f,
  size: f32,
  // Meters per pixel the slice draws pixel widths at (at its tile's center).
  mpp: f32,
};

@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> tiles: array<Tile>;
@group(0) @binding(2) var<storage, read> items: array<Item>;
@group(0) @binding(3) var<storage, read_write> binCountRW: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> binItemsRW: array<u32>;
// 0: bin entries dropped, 1: bin entries asked for, 2: M2 pixels covered,
// 3: M1a pixels covered, 4: M3 receiver pixels in the city, 5: M3 magnified
// (a texel over 2 pixels), 6: M3 minified (over 2 texels a pixel),
// 7: M3 pixel widths off by over a half, 8: the fullest bin, 9: M3 city pixels
// with no slice, 10: M2 fragment invocations (depth first, as the engine draws),
// 11: M1a pixels with ground.
@group(0) @binding(5) var<storage, read_write> stats: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read> binCount: array<u32>;
@group(0) @binding(7) var<storage, read> binItems: array<u32>;
@group(0) @binding(8) var depthMs: texture_depth_multisampled_2d;
@group(0) @binding(9) var resolvedIn: texture_2d<f32>;
@group(0) @binding(10) var outColor: texture_storage_2d<rgba16float, write>;
@group(0) @binding(11) var slices: texture_2d_array<f32>;
@group(0) @binding(12) var sliceSampler: sampler;
@group(0) @binding(13) var<storage, read> sliceInfo: array<Slice>;
@group(0) @binding(14) var<storage, read> sliceItems: array<u32>;
@group(0) @binding(15) var<storage, read> sliceOf: array<u32>;
@group(0) @binding(16) var blitSource: texture_2d<f32>;
// The single-sampled depth prepass, its draw index per pixel, and the projection
// buffer the resolve writes (the design's section 4).
@group(0) @binding(17) var prepassDepth: texture_depth_2d;
@group(0) @binding(18) var projection: texture_2d<f32>;
@group(0) @binding(19) var prepassDraw: texture_2d<u32>;

fn height(p: vec2f) -> f32 {
  return 110.0 * sin(p.x * 0.0011) * cos(p.y * 0.0007) +
    35.0 * sin(p.x * 0.0047 + p.y * 0.0031) +
    8.0 * sin(p.x * 0.021) * sin(p.y * 0.017);
}

fn heightGradient(p: vec2f) -> vec2f {
  let dx = 110.0 * 0.0011 * cos(p.x * 0.0011) * cos(p.y * 0.0007) +
    35.0 * 0.0047 * cos(p.x * 0.0047 + p.y * 0.0031) +
    8.0 * 0.021 * cos(p.x * 0.021) * sin(p.y * 0.017);
  let dy = -110.0 * 0.0007 * sin(p.x * 0.0011) * sin(p.y * 0.0007) +
    35.0 * 0.0031 * cos(p.x * 0.0047 + p.y * 0.0031) +
    8.0 * 0.017 * sin(p.x * 0.021) * cos(p.y * 0.017);
  return vec2f(dx, dy);
}

fn item(i: u32) -> Item {
  return items[min(i, arrayLength(&items) - 1u)];
}

fn albedo(world: vec3f) -> vec3f {
  return mix(vec3f(0.20, 0.28, 0.14), vec3f(0.42, 0.38, 0.30), clamp(world.z / 160.0 + 0.5, 0.0, 1.0));
}

// The receiver's lighting: the sun, the sky's ambient and a little haze.
fn shade(base: vec3f, world: vec3f) -> vec4f {
  let g = heightGradient(world.xy);
  let n = normalize(vec3f(-g.x, -g.y, 1.0));
  let lit = base * (0.25 + 0.9 * max(dot(n, view.sun.xyz), 0.0));
  let haze = 1.0 - exp(-distance(world, view.camera.xyz) * 0.00004);
  return vec4f(mix(lit, vec3f(0.55, 0.65, 0.80), haze), 1.0);
}

fn edgeDistance(a: vec2f, b: vec2f, p: vec2f, outline: bool) -> f32 {
  if (!outline) {
    // An interior edge: inside by its side alone, never antialiased.
    let ab = b - a;
    return select(-1e9, 1e9, ab.x * (p.y - a.y) - ab.y * (p.x - a.x) >= 0.0);
  }
  let ab = b - a;
  let n = vec2f(-ab.y, ab.x) / max(length(ab), 1e-6);
  return dot(p - a, n);
}

// A mark's coverage at ground point p: a stroke's distance from its center line
// against its half width, or a fill's distance inside its outline, over `aa`
// meters (a pixel's, or a texel's). `widthMpp` turns a stroke's pixels into meters.
fn coverage(it: Item, p: vec2f, widthMpp: f32, aa: f32) -> f32 {
  let a = it.p01.xy;
  let b = it.p01.zw;
  if (it.kind == 0u) {
    let ab = b - a;
    let t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
    let d = length(p - (a + t * ab));
    return clamp(0.5 + (it.halfWidth * widthMpp - d) / aa, 0.0, 1.0);
  }
  let c = it.p2;
  let e = min(
    min(edgeDistance(a, b, p, (it.edges & 1u) != 0u), edgeDistance(b, c, p, (it.edges & 2u) != 0u)),
    edgeDistance(c, a, p, (it.edges & 4u) != 0u),
  );
  return clamp(0.5 + e / aa, 0.0, 1.0);
}

fn binOf(pixel: vec2f) -> u32 {
  let bins = vec2u(view.screen.zw);
  let b = vec2u(pixel) / TILE_PX;
  return min(min(b.y, bins.y - 1u) * bins.x + min(b.x, bins.x - 1u), MAX_BINS - 1u);
}

// The marks of a bin over `base`, in order, a record at a time: a record's
// coverage is the largest of its marks', so its joins and its triangles blend
// once. Returns the color and the largest coverage.
fn marks(base: vec3f, p: vec2f, bin: u32, mpp: f32) -> vec4f {
  let count = min(binCount[bin], BIN_CAP);
  var color = base;
  var record = 0xffffffffu;
  var cov = 0.0;
  var tint = vec4f(0.0);
  var most = 0.0;
  for (var i = 0u; i < BIN_CAP; i++) {
    if (i >= count) {
      break;
    }
    let it = item(binItems[min(bin * BIN_CAP + i, MAX_BINS * BIN_CAP - 1u)]);
    if (it.record != record) {
      color = mix(color, tint.rgb, cov * tint.a);
      most = max(most, cov);
      record = it.record;
      cov = 0.0;
      tint = it.color;
    }
    cov = max(cov, coverage(it, p, mpp, mpp));
  }
  most = max(most, cov);
  return vec4f(mix(color, tint.rgb, cov * tint.a), most);
}

// ---- Terrain: the receiver -------------------------------------------------

struct TerrainOut {
  // Invariant: the depth-first draw and the shading draw must agree exactly.
  @builtin(position) @invariant position: vec4f,
  @location(0) world: vec3f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) slice: i32,
  @location(3) @interpolate(flat) draw: u32,
};

@vertex
fn vsTerrain(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> TerrainOut {
  let tile = tiles[min(ii, arrayLength(&tiles) - 1u)];
  let g = vec2f(f32(vi % GRID), f32(vi / GRID)) / f32(GRID - 1u);
  let p = tile.origin + g * tile.size;
  let world = vec3f(p, height(p));
  var out: TerrainOut;
  out.position = view.viewProj * vec4f(world - view.camera.xyz, 1.0);
  out.world = world;
  out.uv = vec2f(g.x, 1.0 - g.y);
  out.slice = tile.slice;
  out.draw = ii;
  return out;
}

// The depth prepass's one color target: each pixel's draw.
@fragment
fn fsPrepass(in: TerrainOut) -> @location(0) u32 {
  return in.draw;
}

// The receivers' side of the projection buffer: one load and one compare
// before lighting (the spike's resolve writes a finished color; the engine's
// would write a premultiplied color and its coverage, which costs the same).
@fragment
fn fsApply(in: TerrainOut) -> @location(0) vec4f {
  let p = vec2i(in.position.xy);
  var base = albedo(in.world);
  if (textureLoad(prepassDraw, p, 0).x == in.draw) {
    let m = textureLoad(projection, p, 0);
    base = mix(base, m.rgb, m.a);
  }
  return shade(base, in.world);
}

// No marks: the receiver's own cost.
@fragment
fn fsBase(in: TerrainOut) -> @location(0) vec4f {
  return shade(albedo(in.world), in.world);
}

// M2: the receiver evaluates its bin's marks before lighting.
@fragment
fn fsReceiver(in: TerrainOut) -> @location(0) vec4f {
  let mpp = distance(in.world, view.camera.xyz) / view.camera.w;
  let m = marks(albedo(in.world), in.world.xy, binOf(in.position.xy), mpp);
  return shade(m.rgb, in.world);
}

@fragment
fn fsReceiverCount(in: TerrainOut) -> @location(0) vec4f {
  let mpp = distance(in.world, view.camera.xyz) / view.camera.w;
  let m = marks(albedo(in.world), in.world.xy, binOf(in.position.xy), mpp);
  atomicAdd(&stats[10], 1u);
  if (m.a >= 0.5) {
    atomicAdd(&stats[2], 1u);
  }
  return shade(m.rgb, in.world);
}

// M3: the receiver samples its tile's slice before lighting.
@fragment
fn fsSliced(in: TerrainOut) -> @location(0) vec4f {
  var base = albedo(in.world);
  if (in.slice >= 0) {
    let t = textureSampleLevel(slices, sliceSampler, in.uv, in.slice, 0.0);
    base = base * (1.0 - t.a) + t.rgb;
  }
  return shade(base, in.world);
}

const CITY: f32 = 2000.0;

@fragment
fn fsSlicedCount(in: TerrainOut) -> @location(0) vec4f {
  let texels = in.uv * SLICE_TEXELS;
  let texelsPerPixel = max(length(dpdx(texels)), length(dpdy(texels)));
  var base = albedo(in.world);
  let inCity = all(abs(in.world.xy) <= vec2f(CITY));
  if (in.slice >= 0) {
    let t = textureSampleLevel(slices, sliceSampler, in.uv, in.slice, 0.0);
    base = base * (1.0 - t.a) + t.rgb;
    if (inCity) {
      atomicAdd(&stats[4], 1u);
      if (texelsPerPixel < 0.5) {
        atomicAdd(&stats[5], 1u);
      }
      if (texelsPerPixel > 2.0) {
        atomicAdd(&stats[6], 1u);
      }
      let mpp = distance(in.world, view.camera.xyz) / view.camera.w;
      let ratio = sliceInfo[min(u32(in.slice), arrayLength(&sliceInfo) - 1u)].mpp / mpp;
      if (ratio < 0.5 || ratio > 1.5) {
        atomicAdd(&stats[7], 1u);
      }
    }
  } else if (inCity) {
    atomicAdd(&stats[9], 1u);
  }
  return shade(base, in.world);
}

// ---- Bins: each mark into the screen tiles its footprint can reach ---------

fn toScreen(clip: vec4f) -> vec2f {
  let ndc = clip.xy / clip.w;
  return vec2f((ndc.x * 0.5 + 0.5) * view.screen.x, (0.5 - ndc.y * 0.5) * view.screen.y);
}

fn binAt(gid: vec3u, count: bool) {
  let i = gid.x;
  if (i >= min(view.counts.x, arrayLength(&items))) {
    return;
  }
  let it = items[i];
  var lo = min(it.p01.xy, it.p01.zw);
  var hi = max(it.p01.xy, it.p01.zw);
  if (it.kind == 1u) {
    lo = min(lo, it.p2);
    hi = max(hi, it.p2);
  }
  // The footprint's box, from the lowest to the highest ground under it.
  var smin = vec2f(1e30);
  var smax = vec2f(-1e30);
  var behind = 0u;
  var clips: array<vec4f, 8>;
  for (var k = 0u; k < 8u; k++) {
    let c = vec3f(
      select(lo.x, hi.x, (k & 1u) != 0u),
      select(lo.y, hi.y, (k & 2u) != 0u),
      select(it.zRange.x, it.zRange.y, (k & 4u) != 0u),
    );
    let clip = view.viewProj * vec4f(c - view.camera.xyz, 1.0);
    clips[k] = clip;
    if (clip.w <= NEAR) {
      behind++;
      continue;
    }
    let s = toScreen(clip);
    smin = min(smin, s);
    smax = max(smax, s);
  }
  if (behind == 8u) {
    return;
  }
  if (behind > 0u) {
    // Across the near plane: the box clipped there, by where its 12 edges cross it.
    for (var e = 0u; e < 12u; e++) {
      let axis = 1u << (e / 4u);
      let rest = e % 4u;
      // The 4 corners with the axis bit clear: the other two bits from `rest`.
      let lowBits = rest & (axis - 1u);
      let a = (lowBits | ((rest & ~(axis - 1u)) << 1u)) & 7u;
      let b = a | axis;
      let ca = clips[a];
      let cb = clips[b];
      if ((ca.w <= NEAR) != (cb.w <= NEAR)) {
        let c = mix(ca, cb, (NEAR - ca.w) / (cb.w - ca.w));
        let s = toScreen(vec4f(c.xyz, NEAR));
        smin = min(smin, s);
        smax = max(smax, s);
      }
    }
  }
  let pad = select(1.0, it.halfWidth + 1.0, it.kind == 0u);
  smin -= vec2f(pad);
  smax += vec2f(pad);
  if (smax.x < 0.0 || smax.y < 0.0 || smin.x >= view.screen.x || smin.y >= view.screen.y) {
    return;
  }
  let bins = vec2u(view.screen.zw);
  let last = view.screen.xy - 1.0;
  let t0 = min(vec2u(clamp(smin, vec2f(0.0), last)) / TILE_PX, bins - 1u);
  let t1 = min(vec2u(clamp(smax, vec2f(0.0), last)) / TILE_PX, bins - 1u);
  let w = t1.x - t0.x + 1u;
  let n = w * (t1.y - t0.y + 1u);
  for (var k = 0u; k < MAX_BINS_PER_ITEM; k++) {
    if (k >= n) {
      break;
    }
    let b = min((t0.y + k / w) * bins.x + t0.x + k % w, MAX_BINS - 1u);
    let slot = atomicAdd(&binCountRW[b], 1u);
    if (slot < BIN_CAP) {
      binItemsRW[min(b * BIN_CAP + slot, MAX_BINS * BIN_CAP - 1u)] = i;
    } else {
      atomicAdd(&stats[0], 1u);
    }
    if (count) {
      atomicMax(&stats[8], slot + 1u);
    }
  }
  if (count) {
    atomicAdd(&stats[1], min(n, MAX_BINS_PER_ITEM));
  }
}

@compute @workgroup_size(64)
fn binMarks(@builtin(global_invocation_id) gid: vec3u) {
  binAt(gid, false);
}

// The same, with the bins' statistics (contended atomics: not timed).
@compute @workgroup_size(64)
fn binMarksCount(@builtin(global_invocation_id) gid: vec3u) {
  binAt(gid, true);
}

var<workgroup> keys: array<u32, 256>;
var<workgroup> binFill: u32;

// Each bin's marks in item order (a bitonic sort of up to 256), so records
// stay contiguous and the result doesn't depend on the order atomics ran in.
@compute @workgroup_size(128)
fn sortBins(@builtin(workgroup_id) wid: vec3u, @builtin(local_invocation_index) li: u32) {
  let b = min(wid.x, MAX_BINS - 1u);
  if (li == 0u) {
    binFill = min(atomicLoad(&binCountRW[b]), BIN_CAP);
  }
  let count = workgroupUniformLoad(&binFill);
  if (count <= 1u) {
    return;
  }
  let base = b * BIN_CAP;
  keys[li] = select(0xffffffffu, binItemsRW[min(base + li, MAX_BINS * BIN_CAP - 1u)], li < count);
  keys[li + 128u] = select(0xffffffffu, binItemsRW[min(base + li + 128u, MAX_BINS * BIN_CAP - 1u)], li + 128u < count);
  workgroupBarrier();
  for (var k = 2u; k <= 256u; k <<= 1u) {
    for (var j = k >> 1u; j > 0u; j >>= 1u) {
      let i = 2u * j * (li / j) + (li % j);
      let l = i + j;
      let a = keys[i];
      let c = keys[l];
      if ((a > c) == ((i & k) == 0u)) {
        keys[i] = c;
        keys[l] = a;
      }
      workgroupBarrier();
    }
  }
  if (li < count) {
    binItemsRW[min(base + li, MAX_BINS * BIN_CAP - 1u)] = keys[li];
  }
  if (li + 128u < count) {
    binItemsRW[min(base + li + 128u, MAX_BINS * BIN_CAP - 1u)] = keys[li + 128u];
  }
}

// ---- M1: deferred, from depth ----------------------------------------------

// The ground point under a pixel, rebuilt from the multisampled depth's first
// sample (the harness makes it a plain depth texture when it runs unmultisampled);
// w is 0 for the sky.
fn rebuild(pixel: vec2i) -> vec4f {
  let depth = textureLoad(depthMs, pixel, 0);
  if (depth <= 0.0) {
    return vec4f(0.0);
  }
  let ndc = vec2f(
    (f32(pixel.x) + 0.5) / view.screen.x * 2.0 - 1.0,
    1.0 - (f32(pixel.y) + 0.5) / view.screen.y * 2.0,
  );
  let h = view.invViewProj * vec4f(ndc, depth, 1.0);
  return vec4f(h.xyz / h.w + view.camera.xyz, 1.0);
}

// The same from the single-sampled prepass, as the projection buffer's resolve reads it.
fn rebuildPrepass(pixel: vec2i) -> vec4f {
  let depth = textureLoad(prepassDepth, pixel, 0);
  if (depth <= 0.0) {
    return vec4f(0.0);
  }
  let ndc = vec2f(
    (f32(pixel.x) + 0.5) / view.screen.x * 2.0 - 1.0,
    1.0 - (f32(pixel.y) + 0.5) / view.screen.y * 2.0,
  );
  let h = view.invViewProj * vec4f(ndc, depth, 1.0);
  return vec4f(h.xyz / h.w + view.camera.xyz, 1.0);
}

fn resolveAt(gid: vec3u, count: bool) {
  let size = vec2u(view.screen.xy);
  if (gid.x >= size.x || gid.y >= size.y) {
    return;
  }
  let p = vec2i(gid.xy);
  let lit = textureLoad(resolvedIn, p, 0);
  let ground = rebuildPrepass(p);
  if (ground.w == 0.0) {
    textureStore(outColor, p, lit);
    return;
  }
  let mpp = distance(ground.xyz, view.camera.xyz) / view.camera.w;
  let m = marks(lit.rgb, ground.xy, binOf(vec2f(gid.xy)), mpp);
  if (count) {
    atomicAdd(&stats[11], 1u);
    if (m.a >= 0.5) {
      atomicAdd(&stats[3], 1u);
    }
  }
  textureStore(outColor, p, vec4f(m.rgb, lit.a));
}

// M1a: one pass over the screen, each pixel's bin, from the prepass's depth.
@compute @workgroup_size(8, 8)
fn resolveMarks(@builtin(global_invocation_id) gid: vec3u) {
  resolveAt(gid, false);
}

@compute @workgroup_size(8, 8)
fn resolveMarksCount(@builtin(global_invocation_id) gid: vec3u) {
  resolveAt(gid, true);
}

// M1b: a box per mark, from the lowest to the highest ground under it, drawn
// back faces only with no depth test (so a camera inside one still draws it);
// each fragment rebuilds the ground point and tests the mark. No stencil: the
// mark's own coverage bounds it, as 1.x's ground polylines are bounded.
struct VolumeOut {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) item: u32,
};

// Corner bits: 1 along (x), 2 across (y), 4 up (z); 12 triangles, outward
// and counterclockwise from outside.
var<private> BOX: array<u32, 36> = array<u32, 36>(
  0u, 2u, 1u, 1u, 2u, 3u,
  4u, 5u, 6u, 5u, 7u, 6u,
  0u, 1u, 4u, 1u, 5u, 4u,
  2u, 6u, 3u, 3u, 6u, 7u,
  0u, 4u, 2u, 2u, 4u, 6u,
  1u, 3u, 5u, 3u, 7u, 5u,
);

// A fill's prism: its triangle at the bottom and the top (corners 0 to 2 and
// 3 to 5), then a quad a side; outward and counterclockwise from outside.
var<private> PRISM: array<u32, 24> = array<u32, 24>(
  0u, 2u, 1u, 3u, 4u, 5u,
  0u, 1u, 4u, 0u, 4u, 3u,
  1u, 2u, 5u, 1u, 5u, 4u,
  2u, 0u, 3u, 2u, 3u, 5u,
);

@vertex
fn vsVolume(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VolumeOut {
  let it = item(ii);
  var out: VolumeOut;
  out.item = min(ii, arrayLength(&items) - 1u);
  if (it.kind == 1u) {
    // A fill: its exact prism, as 1.x extrudes a polygon; vertices past it collapse.
    if (vi >= 24u) {
      out.position = vec4f(2.0, 2.0, 0.5, 1.0);
      return out;
    }
    let k = PRISM[vi];
    let v = k % 3u;
    let q = select(select(it.p2, it.p01.zw, v == 1u), it.p01.xy, v == 0u);
    let z = select(it.zRange.x, it.zRange.y, k >= 3u);
    out.position = view.viewProj * vec4f(vec3f(q, z) - view.camera.xyz, 1.0);
    return out;
  }
  let corner = BOX[min(vi, 35u)];
  let high = vec3f(0.5 * (it.p01.xy + it.p01.zw), it.zRange.y);
  // Two pixels' margin at the mark's distance, as 1.x widens its volumes.
  let margin = 2.0 * (it.halfWidth + 1.0) * distance(high, view.camera.xyz) / view.camera.w;
  var p: vec2f;
  {
    let a = it.p01.xy;
    let b = it.p01.zw;
    let dir = normalize(b - a + vec2f(1e-6, 0.0));
    let side = vec2f(-dir.y, dir.x);
    let along = select(-1.0, 1.0, (corner & 1u) != 0u);
    let across = select(-1.0, 1.0, (corner & 2u) != 0u);
    p = select(a, b, (corner & 1u) != 0u) + dir * along * margin + side * across * margin;
  }
  let z = select(it.zRange.x, it.zRange.y, (corner & 4u) != 0u);
  out.position = view.viewProj * vec4f(vec3f(p, z) - view.camera.xyz, 1.0);
  return out;
}

@fragment
fn fsVolume(in: VolumeOut) -> @location(0) vec4f {
  let ground = rebuild(vec2i(in.position.xy));
  if (ground.w == 0.0) {
    discard;
  }
  let it = item(in.item);
  let mpp = distance(ground.xyz, view.camera.xyz) / view.camera.w;
  let c = coverage(it, ground.xy, mpp, mpp) * it.color.a;
  if (c <= 0.0) {
    discard;
  }
  return vec4f(it.color.rgb * c, c);
}

// ---- M3: texture space -----------------------------------------------------

struct SliceOut {
  @builtin(position) position: vec4f,
  @location(0) ground: vec2f,
  @location(1) @interpolate(flat) item: u32,
  @location(2) @interpolate(flat) slice: u32,
};

// A quad over one mark's footprint in one slice: instance k of the slices'
// lists names the mark (sliceItems) and the slice (sliceOf).
@vertex
fn vsSlice(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> SliceOut {
  let k = min(ii, arrayLength(&sliceItems) - 1u);
  let index = min(sliceItems[k], arrayLength(&items) - 1u);
  let s = min(sliceOf[k], arrayLength(&sliceInfo) - 1u);
  let info = sliceInfo[s];
  let it = items[index];
  let texel = info.size / SLICE_TEXELS;
  var lo = min(it.p01.xy, it.p01.zw);
  var hi = max(it.p01.xy, it.p01.zw);
  if (it.kind == 1u) {
    lo = min(lo, it.p2);
    hi = max(hi, it.p2);
  }
  let pad = select(texel, it.halfWidth * info.mpp + texel, it.kind == 0u);
  // Two triangles: corners 0, 1, 2 and 2, 1, 3 (bit 1 east, bit 2 north).
  let c = select(select(vi, 2u, vi == 3u), select(1u, 3u, vi == 5u), vi >= 4u);
  let corner = vec2f(f32(c & 1u), f32(c >> 1u));
  let p = mix(lo - vec2f(pad), hi + vec2f(pad), corner);
  let uv = (p - info.origin) / info.size;
  var out: SliceOut;
  out.position = vec4f(uv * 2.0 - 1.0, 0.0, 1.0);
  out.ground = p;
  out.item = index;
  out.slice = s;
  return out;
}

@fragment
fn fsSlice(in: SliceOut) -> @location(0) vec4f {
  let info = sliceInfo[min(in.slice, arrayLength(&sliceInfo) - 1u)];
  let it = item(in.item);
  let c = coverage(it, in.ground, info.mpp, info.size / SLICE_TEXELS) * it.color.a;
  if (c <= 0.0) {
    discard;
  }
  return vec4f(it.color.rgb * c, c);
}

// ---- Showing a result ------------------------------------------------------

@vertex
fn vsBlit(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn fsBlit(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let c = textureLoad(blitSource, vec2i(position.xy), 0);
  return vec4f(clamp(c.rgb, vec3f(0.0), vec3f(1.0)), 1.0);
}
