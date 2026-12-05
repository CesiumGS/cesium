// Probe: packing and unpacking four 8-bit values. WGSL's pack4x8unorm and
// unpack4x8unorm become GLSL's packUnorm4x8 and unpackUnorm4x8, which
// GLSL ES has only from 3.10.
struct Params {
  float4 color;
};
[[vk::binding(0, 0)]] ConstantBuffer<Params> params;

[shader("vertex")]
float4 vs(uint i : SV_VertexID) : SV_Position {
  float2 uv = float2(float((i << 1u) & 2u), float(i & 2u));
  return float4(uv * 2.0 - 1.0, 0.0, 1.0);
}

[shader("fragment")]
float4 fs(float4 frag : SV_Position) : SV_Target {
  uint packed = packUnorm4x8(params.color);
  return unpackUnorm4x8ToFloat(packed);
}
