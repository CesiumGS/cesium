// Generated from spikes/shader-route/slang/surface.slang (surfaceFragment) by slangc 2026.22 (CS-32's spike). Do not edit.
struct _MatrixStorage_float4x4_ColMajorstd140_0
{
    @align(16) data_0 : array<vec4<f32>, i32(4)>,
};

struct _MatrixStorage_float3x3_ColMajorstd140_0
{
    @align(16) data_1 : array<vec4<f32>, i32(3)>,
};

struct _MatrixStorage_float3x2_ColMajorstd140_0
{
    @align(16) data_2 : array<vec4<f32>, i32(2)>,
};

struct Frame_std140_0
{
    @align(16) viewProjection_0 : _MatrixStorage_float4x4_ColMajorstd140_0,
    @align(16) model_0 : _MatrixStorage_float4x4_ColMajorstd140_0,
    @align(16) normalMatrix_0 : _MatrixStorage_float3x3_ColMajorstd140_0,
    @align(16) uvTransform_0 : _MatrixStorage_float3x2_ColMajorstd140_0,
    @align(16) lightDirection_0 : vec3<f32>,
    @align(4) exposure_0 : f32,
    @align(16) recordsWidth_0 : u32,
    @align(4) featureCount_0 : u32,
    @align(8) pad_0 : vec2<f32>,
};

@binding(0) @group(0) var<uniform> frame_0 : Frame_std140_0;
@binding(1) @group(0) var records_0 : texture_2d<u32>;

@binding(2) @group(0) var baseColor_0 : texture_2d<f32>;

@binding(3) @group(0) var baseSampler_0 : sampler;

fn record_0( feature_0 : u32) -> vec4<u32>
{
    var _S1 : u32 = min(feature_0, max(frame_0.featureCount_0, u32(1)) - u32(1));
    var _S2 : u32 = max(frame_0.recordsWidth_0, u32(1));
    var _S3 : u32 = _S1 % _S2;
    var _S4 : i32 = i32(_S3);
    var _S5 : u32 = _S1 / _S2;
    var _S6 : vec3<i32> = vec3<i32>(_S4, i32(_S5), i32(0));
    return (textureLoad((records_0), ((_S6)).xy, ((_S6)).z));
}

fn unpackColor_0( c_0 : u32) -> vec4<f32>
{
    return vec4<f32>(f32((c_0 & (u32(255)))), f32((((c_0 >> (u32(8)))) & (u32(255)))), f32((((c_0 >> (u32(16)))) & (u32(255)))), f32((c_0 >> (u32(24))))) / vec4<f32>(255.0f);
}

struct pixelOutput_0
{
    @location(0) output_0 : vec4<f32>,
};

struct pixelInput_0
{
    @location(0) normal_0 : vec3<f32>,
    @location(1) uv_0 : vec2<f32>,
    @interpolate(flat) @location(2) feature_1 : u32,
};

@fragment
fn surfaceFragment( _S7 : pixelInput_0, @builtin(front_facing) front_0 : bool, @builtin(position) position_0 : vec4<f32>) -> pixelOutput_0
{
    var r_0 : vec4<u32> = record_0(_S7.feature_1);
    if((((r_0.y) & (u32(1)))) != u32(0))
    {
        discard;
    }
    var color_0 : vec4<f32> = (textureSample((baseColor_0), (baseSampler_0), (_S7.uv_0))) * unpackColor_0(r_0.x);
    var _S8 : vec3<f32> = normalize(_S7.normal_0);
    var _S9 : f32;
    if(front_0)
    {
        _S9 = 1.0f;
    }
    else
    {
        _S9 = -1.0f;
    }
    var lambert_0 : f32 = max(dot(_S8 * vec3<f32>(_S9), frame_0.lightDirection_0), 0.0f) * 0.80000001192092896f + 0.20000000298023224f;
    var tint_0 : vec3<f32>;
    if(front_0)
    {
        tint_0 = vec3<f32>(1.0f);
    }
    else
    {
        tint_0 = vec3<f32>(1.0f, 0.25f, 0.25f);
    }
    var _S10 : pixelOutput_0 = pixelOutput_0( vec4<f32>(color_0.xyz * vec3<f32>(lambert_0) * tint_0 * vec3<f32>(frame_0.exposure_0), color_0.w) );
    return _S10;
}

