// Reads the feature ID and depth under a pixel. Integer targets cannot be
// MSAA-resolved, so this loads the multisampled ID target's samples
// directly. The ID is stored as (lo16, hi16) because r32uint does not
// support multisampling.
//
// The picked feature is sample 0's. Its depth alone is not the depth at the
// pixel's center: sample 0 sits 0.4 px from it (WebGPU's standard 4×
// pattern, `SAMPLE_OFFSETS` in surface.slang), and on a sloped surface at
// 50 m that put the picked position tens of millimeters along the ray from
// the center's (CS-1464). So it writes every sample's depth, and which
// samples hold sample 0's feature; the CPU fits the depth at the center from
// those (`pixelCenterDepth`, render/view/pickDepth.ts).
//
// `result`'s words (`PICK_PASS_BYTES`, render/layout.ts):
//   0: sample 0's ID; 1: sample 0's reverse-Z depth (0: nothing drawn);
//   2: the samples holding sample 0's ID, one bit each (bit 0 always);
//   3: 0; 4, 5, 6: samples 1, 2 and 3's depths (0 with fewer samples).
// No loops: the engine's targets have 4 samples, read unrolled. At 2× or 8×
// (no engine target has them today) sample 0 is off the center too, and only
// it is written.

struct PickParams {
  uint2 pixel;
  uint2 pad;
};

[[vk::binding(0, 0)]] Texture2DMS<uint4> ids;
[[vk::binding(1, 0)]] ConstantBuffer<PickParams> params;
[[vk::binding(2, 0)]] RWStructuredBuffer<uint> result;
[[vk::binding(3, 0)]] DepthTexture2DMS depth;

// Bit `bit` if sample `s` holds the ID `id`, else 0.
uint sameId(int2 p, int s, uint2 id, uint bit) {
  return all(ids.Load(p, s).rg == id) ? bit : 0u;
}

[shader("compute")]
[numthreads(1, 1, 1)]
void main() {
  int2 p = int2(params.pixel);
  uint2 id = ids.Load(p, 0).rg;
  result[0] = id.x | (id.y << 16u);
  // Reverse-Z depth (0: nothing drawn), for picked positions.
  result[1] = asuint(depth.Load(p, 0));
  uint width;
  uint height;
  uint samples;
  depth.GetDimensions(width, height, samples);
  uint same = 1u;
  uint3 others = uint3(0u, 0u, 0u);
  if (samples == 4u) {
    same |= sameId(p, 1, id, 2u) | sameId(p, 2, id, 4u) | sameId(p, 3, id, 8u);
    others = uint3(asuint(depth.Load(p, 1)), asuint(depth.Load(p, 2)), asuint(depth.Load(p, 3)));
  }
  result[2] = same;
  result[3] = 0u;
  result[4] = others.x;
  result[5] = others.y;
  result[6] = others.z;
}
