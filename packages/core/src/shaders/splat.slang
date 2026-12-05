// Point splats into the opaque pass (World.drawSplats): the tiny symbols
// pointCull.slang rasterized in the view's cull pass, drawn as a triangle
// over the view, after its other opaque draws: each pixel a splat covers
// takes its color (display-referred, as unlit symbols' is), its feature
// (picking) and its depth, depth-tested against what is drawn (a hill
// still hides the points behind it).

import common;

[[vk::binding(0, 0)]] ConstantBuffer<View> view;
[[vk::binding(0, 1)]] StructuredBuffer<uint> splatDepth;
[[vk::binding(1, 1)]] StructuredBuffer<uint> splatColor;
[[vk::binding(2, 1)]] StructuredBuffer<uint> splatFeature;

[shader("vertex")]
float4 vs(uint v : SV_VertexID) : SV_Position {
  float2 uv = float2(float((v << 1u) & 2u), float(v & 2u));
  return float4(uv * 2.0 - 1.0, 0.0, 1.0);
}

// As the opaque pass's outputs, with the splat's depth.
struct SplatOut {
  float4 color : SV_Target0;
  uint2 featureId : SV_Target1;
  float4 display : SV_Target2;
  float depth : SV_Depth;
};

[shader("fragment")]
SplatOut fs(float4 frag : SV_Position) {
  uint2 px = uint2(frag.xy);
  uint at = px.y * uint(view.viewport.x) + px.x;
  uint bits = splatDepth[at];
  if (bits == 0u) {
    discard;
  }
  float4 srgb = unpackUnorm4x8ToFloat(splatColor[at]);
  uint feature = splatFeature[at];
  SplatOut out;
  // Unlit: no scene light (the scene target isn't written). Over what is
  // drawn by its coverage of the pixel, premultiplied (antialiased edges).
  out.color = float4(0.0);
  out.display = float4(pow(srgb.rgb, float3(2.2)) * srgb.a, srgb.a);
  out.featureId = uint2(feature & 0xffffu, feature >> 16u);
  out.depth = asfloat(bits);
  return out;
}

// The pick window's (scene/pickWindow.ts; render/view/pickDomain.ts): the
// splats under the window, a triangle over it, each of its pixels reading
// the view's pixel it stands for (the window's view block holds the window
// in `iblFrame[0]`: its center in the view's NDC, xy, and half size, zw).
// The window's targets (render/layout.ts `PICK_FORMATS`): no draw (a splat
// keeps only its feature), the feature, no triangle; the splat's depth.
static const uint PICK_SIZE = 3u; // render/layout.ts `PICK_SIZE`
static const uint NO_ID = 0xffffffffu;

struct SplatPickOut {
  uint4 ids : SV_Target0;
  float4 domain : SV_Target1;
  float depth : SV_Depth;
};

[shader("fragment")]
SplatPickOut fsPick(float4 frag : SV_Position) {
  float4 window = view.iblFrame[0];
  float2 ndc = frag.xy / float(PICK_SIZE) * float2(2.0, -2.0) + float2(-1.0, 1.0);
  float2 pixel = ((window.xy + ndc * window.zw) * float2(0.5, -0.5) + 0.5) * view.viewport.xy;
  // A window pixel past the view's edge stands for none of its pixels.
  if (any(pixel < float2(0.0)) || any(pixel >= view.viewport.xy)) {
    discard;
  }
  uint2 px = uint2(pixel);
  uint count;
  uint stride;
  splatDepth.GetDimensions(count, stride);
  uint at = min(px.y * uint(view.viewport.x) + px.x, max(count, 1u) - 1u);
  uint bits = splatDepth[at];
  if (bits == 0u) {
    discard;
  }
  SplatPickOut out;
  out.ids = uint4(NO_ID, splatFeature[at], NO_ID, 0u);
  out.domain = float4(0.0);
  out.depth = asfloat(bits);
  return out;
}
