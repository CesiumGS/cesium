// Generated from spikes/shader-route/slang/probes/pack.slang (fs) by slangc 2026.22 (CS-32's spike). Do not edit.
struct Params_std140_0
{
    @align(16) color_0 : vec4<f32>,
};

@binding(0) @group(0) var<uniform> params_0 : Params_std140_0;
struct pixelOutput_0
{
    @location(0) output_0 : vec4<f32>,
};

@fragment
fn fs(@builtin(position) frag_0 : vec4<f32>) -> pixelOutput_0
{
    var _S1 : pixelOutput_0 = pixelOutput_0( unpack4x8unorm(pack4x8unorm(params_0.color_0)) );
    return _S1;
}

