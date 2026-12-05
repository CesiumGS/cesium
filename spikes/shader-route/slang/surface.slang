// CS-32's minimal surface for WebGL 2: the shape CS-36's first draws take
// (docs/superpowers/plans/2026-11-13-webgl2-renderer.md, section 4):
// vertex attributes, one uniform block, a data texture of per-feature
// records (RGBA32UI, read by feature ID), and a base color texture with its
// sampler. No storage buffers. Throwaway: it exists to go through Slang →
// WGSL → naga → GLSL ES 3.00 and be drawn beside WebGPU.
//
// It also carries what the plan asks CS-32 to check: the uniform block's
// layout against std140 (a float3x3, a float3x2 texture transform, vectors
// after scalars), a combined texture and sampler, an integer texture, a
// flat integer varying, and the facing builtin.

struct Frame {
  float4x4 viewProjection;
  float4x4 model;
  // The normal matrix: three columns of 16 bytes in both layouts.
  float3x3 normalMatrix;
  // A texture transform (KHR_texture_transform's 3 × 2 affine form): WGSL's
  // mat3x2, whose columns are 8 bytes apart in WGSL's uniform layout and 16
  // in std140 (naga's open issue on matCx2 in uniform blocks).
  float3x2 uvTransform;
  float3 lightDirection; // unit, toward the light, world space
  float exposure;
  uint recordsWidth;     // the data texture's width, texels
  uint featureCount;
  float2 pad;
};

[[vk::binding(0, 0)]] ConstantBuffer<Frame> frame;
// Per-feature records: x the color (RGBA8, packed), y flags (bit 0: hidden).
[[vk::binding(1, 0)]] Texture2D<uint4> records;
[[vk::binding(2, 0)]] Texture2D<float4> baseColor;
[[vk::binding(3, 0)]] SamplerState baseSampler;

struct Attributes {
  float3 position : POSITION;
  float3 normal : NORMAL;
  float2 uv : TEXCOORD0;
  uint feature : FEATURE;
};

struct Varying {
  float4 position : SV_Position;
  float3 normal : NORMAL;
  float2 uv : TEXCOORD0;
  nointerpolation uint feature : FEATURE;
};

[shader("vertex")]
Varying surfaceVertex(Attributes a) {
  Varying v;
  float4 world = mul(frame.model, float4(a.position, 1.0));
  v.position = mul(frame.viewProjection, world);
  v.normal = mul(frame.normalMatrix, a.normal);
  v.uv = mul(float3(a.uv, 1.0), frame.uvTransform);
  v.feature = a.feature;
  return v;
}

// The record of a feature, its index clamped into the table (GPU safety).
uint4 record(uint feature) {
  uint id = min(feature, max(frame.featureCount, 1u) - 1u);
  uint width = max(frame.recordsWidth, 1u);
  return records.Load(int3(int(id % width), int(id / width), 0));
}

float4 unpackColor(uint c) {
  return float4(float(c & 0xffu), float((c >> 8u) & 0xffu), float((c >> 16u) & 0xffu), float(c >> 24u)) / 255.0;
}

[shader("fragment")]
float4 surfaceFragment(Varying v, bool front : SV_IsFrontFace) : SV_Target {
  uint4 r = record(v.feature);
  if ((r.y & 1u) != 0u) {
    discard;
  }
  float4 color = baseColor.Sample(baseSampler, v.uv) * unpackColor(r.x);
  float3 n = normalize(v.normal) * (front ? 1.0 : -1.0);
  float lambert = max(dot(n, frame.lightDirection), 0.0) * 0.8 + 0.2;
  // The back faces are tinted, so a winding mismatch between the two APIs shows.
  float3 tint = front ? float3(1.0) : float3(1.0, 0.25, 0.25);
  return float4(color.rgb * lambert * tint * frame.exposure, color.a);
}
