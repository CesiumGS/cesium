// Probe: a select over integer vectors. naga 30.0.2 writes it as GLSL's
// mix(), which takes integer vectors only from GLSL ES 3.10 (fixed on
// naga's trunk after 30.0.2). Does Slang's WGSL carry such a select?
struct Params {
  int4 a;
  int4 b;
};
[[vk::binding(0, 0)]] ConstantBuffer<Params> params;

[shader("vertex")]
float4 vs(uint i : SV_VertexID) : SV_Position {
  float2 uv = float2(float((i << 1u) & 2u), float(i & 2u));
  return float4(uv * 2.0 - 1.0, 0.0, 1.0);
}

[shader("fragment")]
float4 fs(float4 frag : SV_Position) : SV_Target {
  bool2 left = frag.xy < float2(32.0, 32.0);
  int2 picked = select(left, params.a.xy, params.b.xy);
  return float4(float2(picked) / 255.0, 0.0, 1.0);
}
