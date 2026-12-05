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
struct pixelOutput_0_ {
    vec4 output_0_;
};
struct pixelInput_0_ {
    vec3 normal_0_;
    vec2 uv_0_;
    uint feature_1_;
};
layout(std140) uniform Frame_std140_0_block_0Fragment { Frame_std140_0_ _group_0_binding_0_fs; };

uniform highp usampler2D _group_0_binding_1_fs;

uniform highp sampler2D _group_0_binding_2_fs;

smooth in vec3 _vs2fs_location0;
smooth in vec2 _vs2fs_location1;
flat in uint _vs2fs_location2;
layout(location = 0) out vec4 _fs2p_location0;

uvec4 record_0_(uint feature_0_) {
    uint _S1_ = 0u;
    uint _S2_ = 0u;
    uint _S3_ = 0u;
    int _S4_ = 0;
    uint _S5_ = 0u;
    ivec3 _S6_ = ivec3(0);
    uint _e3 = _group_0_binding_0_fs.featureCount_0_;
    _S1_ = min(feature_0_, (max(_e3, 1u) - 1u));
    uint _e12 = _group_0_binding_0_fs.recordsWidth_0_;
    _S2_ = max(_e12, 1u);
    uint _e16 = _S1_;
    uint _e17 = _S2_;
    _S3_ = (_e16 % _e17);
    uint _e20 = _S3_;
    _S4_ = int(_e20);
    uint _e23 = _S1_;
    uint _e24 = _S2_;
    _S5_ = (_e23 / _e24);
    int _e27 = _S4_;
    uint _e28 = _S5_;
    _S6_ = ivec3(_e27, int(_e28), 0);
    ivec3 _e34 = _S6_;
    int _e37 = _S6_.z;
    uvec4 _e38 = texelFetch(_group_0_binding_1_fs, _e34.xy, _e37);
    return _e38;
}

vec4 unpackColor_0_(uint c_0_) {
    return (vec4(float((c_0_ & 255u)), float(((c_0_ >> 8u) & 255u)), float(((c_0_ >> 16u) & 255u)), float((c_0_ >> 24u))) / vec4(255.0));
}

void main() {
    pixelInput_0_ _S7_ = pixelInput_0_(_vs2fs_location0, _vs2fs_location1, _vs2fs_location2);
    bool front_0_ = gl_FrontFacing;
    vec4 position_0_ = gl_FragCoord;
    uvec4 r_0_ = uvec4(0u);
    vec4 color_0_ = vec4(0.0);
    vec3 _S8_ = vec3(0.0);
    float _S9_ = 0.0;
    float lambert_0_ = 0.0;
    vec3 tint_0_ = vec3(0.0);
    pixelOutput_0_ _S10_ = pixelOutput_0_(vec4(0.0));
    uvec4 _e4 = record_0_(_S7_.feature_1_);
    r_0_ = _e4;
    uint _e7 = r_0_.y;
    if (((_e7 & 1u) != 0u)) {
        discard;
    }
    vec4 _e15 = texture(_group_0_binding_2_fs, vec2(_S7_.uv_0_));
    uint _e17 = r_0_.x;
    vec4 _e18 = unpackColor_0_(_e17);
    color_0_ = (_e15 * _e18);
    _S8_ = normalize(_S7_.normal_0_);
    if (front_0_) {
        _S9_ = 1.0;
    } else {
        _S9_ = -1.0;
    }
    vec3 _e27 = _S8_;
    float _e28 = _S9_;
    vec3 _e33 = _group_0_binding_0_fs.lightDirection_0_;
    lambert_0_ = ((max(dot((_e27 * vec3(_e28)), _e33), 0.0) * 0.8) + 0.2);
    if (front_0_) {
        tint_0_ = vec3(1.0);
    } else {
        tint_0_ = vec3(1.0, 0.25, 0.25);
    }
    vec4 _e49 = color_0_;
    float _e51 = lambert_0_;
    vec3 _e54 = tint_0_;
    float _e58 = _group_0_binding_0_fs.exposure_0_;
    float _e62 = color_0_.w;
    _S10_ = pixelOutput_0_(vec4((((_e49.xyz * vec3(_e51)) * _e54) * vec3(_e58)), _e62));
    pixelOutput_0_ _e66 = _S10_;
    _fs2p_location0 = _e66.output_0_;
    return;
}

