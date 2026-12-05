// Generated from spikes/shader-route/slang/surface.slang (surfaceVertex) by slangc 2026.22 (CS-32's spike). Do not edit.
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
struct Varying_0
{
    @builtin(position) position_0 : vec4<f32>,
    @location(0) normal_0 : vec3<f32>,
    @location(1) uv_0 : vec2<f32>,
    @interpolate(flat) @location(2) feature_0 : u32,
};

struct vertexInput_0
{
    @location(0) position_1 : vec3<f32>,
    @location(1) normal_1 : vec3<f32>,
    @location(2) uv_1 : vec2<f32>,
    @interpolate(flat) @location(3) feature_1 : u32,
};

@vertex
fn surfaceVertex( _S1 : vertexInput_0) -> Varying_0
{
    var v_0 : Varying_0;
    v_0.position_0 = ((((((vec4<f32>(_S1.position_1, 1.0f)) * (mat4x4<f32>(frame_0.model_0.data_0[i32(0)][i32(0)], frame_0.model_0.data_0[i32(1)][i32(0)], frame_0.model_0.data_0[i32(2)][i32(0)], frame_0.model_0.data_0[i32(3)][i32(0)], frame_0.model_0.data_0[i32(0)][i32(1)], frame_0.model_0.data_0[i32(1)][i32(1)], frame_0.model_0.data_0[i32(2)][i32(1)], frame_0.model_0.data_0[i32(3)][i32(1)], frame_0.model_0.data_0[i32(0)][i32(2)], frame_0.model_0.data_0[i32(1)][i32(2)], frame_0.model_0.data_0[i32(2)][i32(2)], frame_0.model_0.data_0[i32(3)][i32(2)], frame_0.model_0.data_0[i32(0)][i32(3)], frame_0.model_0.data_0[i32(1)][i32(3)], frame_0.model_0.data_0[i32(2)][i32(3)], frame_0.model_0.data_0[i32(3)][i32(3)]))))) * (mat4x4<f32>(frame_0.viewProjection_0.data_0[i32(0)][i32(0)], frame_0.viewProjection_0.data_0[i32(1)][i32(0)], frame_0.viewProjection_0.data_0[i32(2)][i32(0)], frame_0.viewProjection_0.data_0[i32(3)][i32(0)], frame_0.viewProjection_0.data_0[i32(0)][i32(1)], frame_0.viewProjection_0.data_0[i32(1)][i32(1)], frame_0.viewProjection_0.data_0[i32(2)][i32(1)], frame_0.viewProjection_0.data_0[i32(3)][i32(1)], frame_0.viewProjection_0.data_0[i32(0)][i32(2)], frame_0.viewProjection_0.data_0[i32(1)][i32(2)], frame_0.viewProjection_0.data_0[i32(2)][i32(2)], frame_0.viewProjection_0.data_0[i32(3)][i32(2)], frame_0.viewProjection_0.data_0[i32(0)][i32(3)], frame_0.viewProjection_0.data_0[i32(1)][i32(3)], frame_0.viewProjection_0.data_0[i32(2)][i32(3)], frame_0.viewProjection_0.data_0[i32(3)][i32(3)]))));
    v_0.normal_0 = (((_S1.normal_1) * (mat3x3<f32>(frame_0.normalMatrix_0.data_1[i32(0)][i32(0)], frame_0.normalMatrix_0.data_1[i32(1)][i32(0)], frame_0.normalMatrix_0.data_1[i32(2)][i32(0)], frame_0.normalMatrix_0.data_1[i32(0)][i32(1)], frame_0.normalMatrix_0.data_1[i32(1)][i32(1)], frame_0.normalMatrix_0.data_1[i32(2)][i32(1)], frame_0.normalMatrix_0.data_1[i32(0)][i32(2)], frame_0.normalMatrix_0.data_1[i32(1)][i32(2)], frame_0.normalMatrix_0.data_1[i32(2)][i32(2)]))));
    v_0.uv_0 = (((mat3x2<f32>(frame_0.uvTransform_0.data_2[i32(0)][i32(0)], frame_0.uvTransform_0.data_2[i32(1)][i32(0)], frame_0.uvTransform_0.data_2[i32(0)][i32(1)], frame_0.uvTransform_0.data_2[i32(1)][i32(1)], frame_0.uvTransform_0.data_2[i32(0)][i32(2)], frame_0.uvTransform_0.data_2[i32(1)][i32(2)])) * (vec3<f32>(_S1.uv_1, 1.0f))));
    v_0.feature_0 = _S1.feature_1;
    return v_0;
}

