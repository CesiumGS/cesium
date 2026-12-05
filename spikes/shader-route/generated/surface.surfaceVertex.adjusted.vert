#version 300 es

precision highp float;
precision highp int;

struct _MatrixStorage_float4x4_ColMajorstd140_0_ {
    vec4 data_0_[4];
};
struct _MatrixStorage_float3x3_ColMajorstd140_0_ {
    vec4 data_1_[3];
};
struct _MatrixStorage_float3x2_ColMajorstd140_0_ {
    vec4 data_2_[2];
};
struct Frame_std140_0_ {
    _MatrixStorage_float4x4_ColMajorstd140_0_ viewProjection_0_;
    _MatrixStorage_float4x4_ColMajorstd140_0_ model_0_;
    _MatrixStorage_float3x3_ColMajorstd140_0_ normalMatrix_0_;
    _MatrixStorage_float3x2_ColMajorstd140_0_ uvTransform_0_;
    vec3 lightDirection_0_;
    float exposure_0_;
    uint recordsWidth_0_;
    uint featureCount_0_;
    vec2 pad_0_;
};
struct Varying_0_ {
    vec4 position_0_;
    vec3 normal_0_;
    vec2 uv_0_;
    uint feature_0_;
};
struct vertexInput_0_ {
    vec3 position_1_;
    vec3 normal_1_;
    vec2 uv_1_;
    uint feature_1_;
};
layout(std140) uniform Frame_std140_0_block_0Vertex { Frame_std140_0_ _group_0_binding_0_vs; };

layout(location = 0) in vec3 _p2vs_location0;
layout(location = 1) in vec3 _p2vs_location1;
layout(location = 2) in vec2 _p2vs_location2;
layout(location = 3) in uint _p2vs_location3;
smooth out vec3 _vs2fs_location0;
smooth out vec2 _vs2fs_location1;
flat out uint _vs2fs_location2;

void main() {
    vertexInput_0_ _S1_ = vertexInput_0_(_p2vs_location0, _p2vs_location1, _p2vs_location2, _p2vs_location3);
    Varying_0_ v_0_ = Varying_0_(vec4(0.0), vec3(0.0), vec2(0.0), 0u);
    float _e11 = _group_0_binding_0_vs.model_0_.data_0_[0].x;
    float _e17 = _group_0_binding_0_vs.model_0_.data_0_[1].x;
    float _e23 = _group_0_binding_0_vs.model_0_.data_0_[2].x;
    float _e29 = _group_0_binding_0_vs.model_0_.data_0_[3].x;
    float _e35 = _group_0_binding_0_vs.model_0_.data_0_[0].y;
    float _e41 = _group_0_binding_0_vs.model_0_.data_0_[1].y;
    float _e47 = _group_0_binding_0_vs.model_0_.data_0_[2].y;
    float _e53 = _group_0_binding_0_vs.model_0_.data_0_[3].y;
    float _e59 = _group_0_binding_0_vs.model_0_.data_0_[0].z;
    float _e65 = _group_0_binding_0_vs.model_0_.data_0_[1].z;
    float _e71 = _group_0_binding_0_vs.model_0_.data_0_[2].z;
    float _e77 = _group_0_binding_0_vs.model_0_.data_0_[3].z;
    float _e83 = _group_0_binding_0_vs.model_0_.data_0_[0].w;
    float _e89 = _group_0_binding_0_vs.model_0_.data_0_[1].w;
    float _e95 = _group_0_binding_0_vs.model_0_.data_0_[2].w;
    float _e101 = _group_0_binding_0_vs.model_0_.data_0_[3].w;
    float _e113 = _group_0_binding_0_vs.viewProjection_0_.data_0_[0].x;
    float _e119 = _group_0_binding_0_vs.viewProjection_0_.data_0_[1].x;
    float _e125 = _group_0_binding_0_vs.viewProjection_0_.data_0_[2].x;
    float _e131 = _group_0_binding_0_vs.viewProjection_0_.data_0_[3].x;
    float _e137 = _group_0_binding_0_vs.viewProjection_0_.data_0_[0].y;
    float _e143 = _group_0_binding_0_vs.viewProjection_0_.data_0_[1].y;
    float _e149 = _group_0_binding_0_vs.viewProjection_0_.data_0_[2].y;
    float _e155 = _group_0_binding_0_vs.viewProjection_0_.data_0_[3].y;
    float _e161 = _group_0_binding_0_vs.viewProjection_0_.data_0_[0].z;
    float _e167 = _group_0_binding_0_vs.viewProjection_0_.data_0_[1].z;
    float _e173 = _group_0_binding_0_vs.viewProjection_0_.data_0_[2].z;
    float _e179 = _group_0_binding_0_vs.viewProjection_0_.data_0_[3].z;
    float _e185 = _group_0_binding_0_vs.viewProjection_0_.data_0_[0].w;
    float _e191 = _group_0_binding_0_vs.viewProjection_0_.data_0_[1].w;
    float _e197 = _group_0_binding_0_vs.viewProjection_0_.data_0_[2].w;
    float _e203 = _group_0_binding_0_vs.viewProjection_0_.data_0_[3].w;
    v_0_.position_0_ = ((vec4(_S1_.position_1_, 1.0) * mat4x4(vec4(_e11, _e17, _e23, _e29), vec4(_e35, _e41, _e47, _e53), vec4(_e59, _e65, _e71, _e77), vec4(_e83, _e89, _e95, _e101))) * mat4x4(vec4(_e113, _e119, _e125, _e131), vec4(_e137, _e143, _e149, _e155), vec4(_e161, _e167, _e173, _e179), vec4(_e185, _e191, _e197, _e203)));
    float _e217 = _group_0_binding_0_vs.normalMatrix_0_.data_1_[0].x;
    float _e223 = _group_0_binding_0_vs.normalMatrix_0_.data_1_[1].x;
    float _e229 = _group_0_binding_0_vs.normalMatrix_0_.data_1_[2].x;
    float _e235 = _group_0_binding_0_vs.normalMatrix_0_.data_1_[0].y;
    float _e241 = _group_0_binding_0_vs.normalMatrix_0_.data_1_[1].y;
    float _e247 = _group_0_binding_0_vs.normalMatrix_0_.data_1_[2].y;
    float _e253 = _group_0_binding_0_vs.normalMatrix_0_.data_1_[0].z;
    float _e259 = _group_0_binding_0_vs.normalMatrix_0_.data_1_[1].z;
    float _e265 = _group_0_binding_0_vs.normalMatrix_0_.data_1_[2].z;
    v_0_.normal_0_ = (_S1_.normal_1_ * mat3x3(vec3(_e217, _e223, _e229), vec3(_e235, _e241, _e247), vec3(_e253, _e259, _e265)));
    float _e277 = _group_0_binding_0_vs.uvTransform_0_.data_2_[0].x;
    float _e283 = _group_0_binding_0_vs.uvTransform_0_.data_2_[1].x;
    float _e289 = _group_0_binding_0_vs.uvTransform_0_.data_2_[0].y;
    float _e295 = _group_0_binding_0_vs.uvTransform_0_.data_2_[1].y;
    float _e301 = _group_0_binding_0_vs.uvTransform_0_.data_2_[0].z;
    float _e307 = _group_0_binding_0_vs.uvTransform_0_.data_2_[1].z;
    v_0_.uv_0_ = (mat3x2(vec2(_e277, _e283), vec2(_e289, _e295), vec2(_e301, _e307)) * vec3(_S1_.uv_1_, 1.0));
    v_0_.feature_0_ = _S1_.feature_1_;
    Varying_0_ _e318 = v_0_;
    gl_Position = _e318.position_0_;
    _vs2fs_location0 = _e318.normal_0_;
    _vs2fs_location1 = _e318.uv_0_;
    _vs2fs_location2 = _e318.feature_0_;
    gl_Position.yz = vec2(-gl_Position.y, gl_Position.z * 2.0 - gl_Position.w);
    return;
}

