// Generated from packages/core/src/atmosphere/sky.slang (skyVertex) by slangc 2026.22 (CS-32's spike). Do not edit.
struct SkyVarying_0
{
    @builtin(position) position_0 : vec4<f32>,
    @interpolate(flat) @location(0) group_0 : u32,
};

@vertex
fn skyVertex(@builtin(vertex_index) i_0 : u32, @builtin(instance_index) group_1 : u32) -> SkyVarying_0
{
    var out_0 : SkyVarying_0;
    out_0.position_0 = vec4<f32>(vec2<f32>(f32((((i_0 << (u32(1)))) & (u32(2)))), f32((i_0 & (u32(2))))) * vec2<f32>(2.0f) - vec2<f32>(1.0f), 0.0f, 1.0f);
    out_0.group_0 = group_1;
    return out_0;
}

