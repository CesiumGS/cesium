// Clustered forward shading (Olsson, Billeter and Assarsson 2012): each
// froxel of the view (scene/lights.ts `CLUSTERS`) lists the lights whose
// reach (a sphere) meets its box in view space, the CLUSTER_LIGHTS
// brightest there (candela over the squared distance to the box) when more
// do; the opaque pass shades a pixel's froxel's lights.
//
// The view's light table (common `LightTable`, scene/lights.ts): its
// header, MAX_VIEW_LIGHTS lights, then the froxels' lists. A struct ending
// in a runtime-sized array, so it is read here as bytes at the same
// offsets: the lights read, the lists written.

import common;

[[vk::binding(0, 0)]] RWByteAddressBuffer lightTable;

static const uint HEADER_BYTES = 112u;         // sizeof(LightHeader)
static const uint LIGHT_BYTES = 64u;           // sizeof(Light)
static const uint CLUSTERS_BYTES = HEADER_BYTES + MAX_VIEW_LIGHTS * LIGHT_BYTES;

Light lightAt(uint l) {
  return lightTable.Load<Light>(HEADER_BYTES + l * LIGHT_BYTES);
}

// A workgroup per tile of the screen, a thread per slice in depth: the
// tile's column culls the view's lights into `tileLights` together, then
// each slice sorts its own from those.
static const uint SLICES = 32u;            // scene/lights.ts CLUSTERS[2]
static const uint TILE_LIGHTS = MAX_VIEW_LIGHTS;
groupshared uint tileLights[TILE_LIGHTS];
groupshared Atomic<uint> tileCount;

[shader("compute")]
[numthreads(SLICES, 1, 1)]
void assign(uint3 tile : SV_GroupID, uint k : SV_GroupIndex) {
  LightHeader h = lightTable.Load<LightHeader>(0);
  uint3 dims = uint3(h.grid.xyz);
  uint i = tile.x;
  uint j = tile.y; // from the top
  // The tile's side planes, by their slopes: x/z in [sx.x, sx.y], y/z in
  // [sy.x, sy.y], from the principal point (right.w, up.w), and where their
  // rays start (ox, oy: 0 through one eye point); their outward normals,
  // unit, and offsets (w). A light's center v is outside one by more than
  // its reach r where dot(plane.xyz, v) + plane.w > r.
  float2 ndcX = float2(float(i), float(i + 1u)) / float(dims.x) * 2.0 - 1.0;
  float2 ndcY = 1.0 - float2(float(j + 1u), float(j)) / float(dims.y) * 2.0;
  float2 sx = (ndcX - h.right.w) * h.depth.z;
  float2 sy = (ndcY - h.up.w) * h.depth.w;
  float2 ox = ndcX * h.origins.x + h.origins.z;
  float2 oy = ndcY * h.origins.y + h.origins.w;
  float4 left = float4(-1.0, 0.0, sx.x, ox.x) * rsqrt(1.0 + sx.x * sx.x);
  float4 right = float4(1.0, 0.0, -sx.y, -ox.y) * rsqrt(1.0 + sx.y * sx.y);
  float4 bottom = float4(0.0, -1.0, sy.x, oy.x) * rsqrt(1.0 + sy.x * sy.x);
  float4 top = float4(0.0, 1.0, -sy.y, -oy.y) * rsqrt(1.0 + sy.y * sy.y);
  if (k == 0u) {
    tileCount.store(0u);
  }
  GroupMemoryBarrierWithGroupSync();
  uint total = uint(h.grid.w);
  total = min(total, MAX_VIEW_LIGHTS);
  for (uint l = k; l < MAX_VIEW_LIGHTS; l += SLICES) {
    if (l >= total) {
      break;
    }
    Light light = lightAt(l);
    float3 c = light.position.xyz;
    float3 v = float3(dot(c, h.right.xyz), dot(c, h.up.xyz), dot(c, h.forward.xyz));
    float r = light.position.w;
    if (dot(left.xyz, v) + left.w <= r && dot(right.xyz, v) + right.w <= r &&
        dot(bottom.xyz, v) + bottom.w <= r && dot(top.xyz, v) + top.w <= r) {
      uint at = tileCount.add(1u);
      if (at < TILE_LIGHTS) {
        tileLights[at] = l;
      }
    }
  }
  GroupMemoryBarrierWithGroupSync();
  uint listed = min(tileCount.load(), TILE_LIGHTS);

  // The slice's depth, counted from o (slices.x: 0 through one eye point).
  float o = h.slices.x;
  float z0 = o + (h.depth.x - o) * exp(float(k) / h.depth.y);
  float z1 = o + (h.depth.x - o) * exp(float(k + 1u) / h.depth.y);
  float3 lo = float3(min(ox.x + sx.x * z0, ox.x + sx.x * z1),
                     min(oy.x + sy.x * z0, oy.x + sy.x * z1), z0);
  float3 hi = float3(max(ox.y + sx.y * z0, ox.y + sx.y * z1),
                     max(oy.y + sy.y * z0, oy.y + sy.y * z1), z1);
  uint base = ((k * dims.y + j) * dims.x + i) * (1u + CLUSTER_LIGHTS);
  // Kept brightest first (insertion: the dimmest drops off the end).
  uint kept[CLUSTER_LIGHTS];
  float score[CLUSTER_LIGHTS];
  uint count = 0u;
  for (uint t = 0u; t < TILE_LIGHTS; t++) {
    if (t >= listed) {
      break;
    }
    uint l = min(tileLights[t], MAX_VIEW_LIGHTS - 1u);
    Light light = lightAt(l);
    float3 c = light.position.xyz;
    float3 v = float3(dot(c, h.right.xyz), dot(c, h.up.xyz), dot(c, h.forward.xyz));
    float3 d = v - clamp(v, lo, hi);
    float d2 = dot(d, d);
    if (d2 > light.position.w * light.position.w) {
      continue;
    }
    float s = max(light.color.r, max(light.color.g, light.color.b)) / max(d2, 1.0);
    if (count == CLUSTER_LIGHTS && s <= score[CLUSTER_LIGHTS - 1u]) {
      continue;
    }
    uint at = min(count, CLUSTER_LIGHTS - 1u);
    // At most CLUSTER_LIGHTS - 1 moves: `at` starts below CLUSTER_LIGHTS.
    for (uint shift = 0u; shift < CLUSTER_LIGHTS; shift++) {
      if (at == 0u || !(score[at - 1u] < s)) {
        break;
      }
      kept[at] = kept[at - 1u];
      score[at] = score[at - 1u];
      at--;
    }
    kept[at] = l;
    score[at] = s;
    count = min(count + 1u, CLUSTER_LIGHTS);
  }
  for (uint t = 0u; t < CLUSTER_LIGHTS; t++) {
    if (t >= count) {
      break;
    }
    lightTable.Store(CLUSTERS_BYTES + (base + 1u + t) * 4u, kept[t]);
  }
  lightTable.Store(CLUSTERS_BYTES + base * 4u, count);
}
