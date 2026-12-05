// Generated from spikes/shader-route/slang/probes/selectInt.slang (fs) by slangc 2026.22 (CS-32's spike). Do not edit.
struct Params_std140_0
{
    @align(16) a_0 : vec4<i32>,
    @align(16) b_0 : vec4<i32>,
};

@binding(0) @group(0) var<uniform> params_0 : Params_std140_0;
struct pixelOutput_0
{
    @location(0) output_0 : vec4<f32>,
};

@fragment
fn fs(@builtin(position) frag_0 : vec4<f32>) -> pixelOutput_0
{
    var _S1 : pixelOutput_0 = pixelOutput_0( vec4<f32>(vec2<f32>(select(params_0.b_0.xy, params_0.a_0.xy, ((frag_0.xy) < vec2<f32>(32.0f, 32.0f)))) / vec2<f32>(255.0f), 0.0f, 1.0f) );
    return _S1;
}

