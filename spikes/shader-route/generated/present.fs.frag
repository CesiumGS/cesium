#version 300 es

precision highp float;
precision highp int;

struct PresentParams_std140_0_ {
    vec2 origin_0_;
    uint toneMapping_0_;
    uint encoding_0_;
    float exposure_0_;
    uint eye_0_;
    float cones_0_;
    float rods_0_;
    float compensation_0_;
    float pad0_0_;
    float pad1_0_;
    float pad2_0_;
};
struct pixelOutput_0_ {
    vec4 output_0_;
};
layout(std140) uniform PresentParams_std140_0_block_0Fragment { PresentParams_std140_0_ _group_0_binding_1_fs; };

uniform highp sampler2D _group_0_binding_2_fs;

uniform highp sampler2D _group_0_binding_0_fs;

uniform highp sampler3D _group_0_binding_3_fs;

layout(location = 0) out vec4 _fs2p_location0;

vec2 localAdaptation_0_(vec2 uv_0_, float logY_0_, vec2 global_0_) {
    vec3 g_0_ = vec3(0.0);
    vec2 _S1_ = vec2(0.30103);
    vec4 _e18 = textureLod(_group_0_binding_3_fs, vec3(vec3(uv_0_, clamp(((logY_0_ - ((global_0_.x / 0.30103) - 12.0)) / 24.0), 0.0, 1.0))), 0.0);
    g_0_ = _e18.xyz;
    vec3 _e24 = g_0_;
    vec2 _e26 = _S1_;
    float _e33 = g_0_.z;
    vec2 _e38 = _S1_;
    return (((_e24.xy + ((global_0_ / _e26) * vec2(0.05))) / vec2((_e33 + 0.05))) * _e38);
}

float coneThreshold_0_(float la_0_) {
    float l_0_ = 0.0;
    float _S2_ = 0.0;
    float t_0_ = 0.0;
    l_0_ = (log(max(la_0_, 1e-12)) * 0.4342945);
    float _e8 = l_0_;
    _S2_ = (pow(((0.249 * _e8) + 0.65), 2.7) - 0.72);
    float _e18 = l_0_;
    if ((_e18 <= -2.6)) {
        t_0_ = -0.72;
    } else {
        float _e22 = l_0_;
        if ((_e22 >= 1.9)) {
            float _e25 = l_0_;
            t_0_ = (_e25 - 1.255);
        } else {
            float _e28 = _S2_;
            t_0_ = _e28;
        }
    }
    float _e30 = t_0_;
    return pow(10.0, _e30);
}

float brightness_0_(float la_1_) {
    float gamma_0_ = 0.0;
    if ((la_1_ > 100.0)) {
        gamma_0_ = 2.655;
    } else {
        gamma_0_ = (1.855 + (0.4 * (log(max((la_1_ + 2.3e-5), 1e-12)) * 0.4342945)));
    }
    float _e17 = gamma_0_;
    return pow(10.0, ((_e17 - 2.655) / 2.534588));
}

float rodWeight_0_(float la_2_) {
    float k_0_ = 0.0;
    k_0_ = clamp((1.0 - ((la_2_ - 0.01) / 9.99)), 0.0, 1.0);
    float _e11 = k_0_;
    float _e12 = k_0_;
    return (_e11 * _e12);
}

float rodThreshold_0_(float la_3_) {
    float l_1_ = 0.0;
    float _S3_ = 0.0;
    float t_1_ = 0.0;
    l_1_ = (log(max(la_3_, 1e-12)) * 0.4342945);
    float _e8 = l_1_;
    _S3_ = (pow(((0.405 * _e8) + 1.6), 2.18) - 2.86);
    float _e18 = l_1_;
    if ((_e18 <= -3.94)) {
        t_1_ = -2.86;
    } else {
        float _e22 = l_1_;
        if ((_e22 >= -1.44)) {
            float _e25 = l_1_;
            t_1_ = (_e25 - 0.395);
        } else {
            float _e28 = _S3_;
            t_1_ = _e28;
        }
    }
    float _e30 = t_1_;
    return pow(10.0, _e30);
}

vec3 eyeSees_0_(vec3 image_0_, vec2 uv_1_) {
    vec3 light_0_ = vec3(0.0);
    float y_0_ = 0.0;
    vec2 global_1_ = vec2(0.0);
    vec2 _S4_ = vec2(2.0);
    vec2 adapted_0_ = vec2(0.0);
    float cones_1_ = 0.0;
    float _S5_ = 0.0;
    float scale_0_ = 0.0;
    float _e4 = _group_0_binding_1_fs.exposure_0_;
    light_0_ = (image_0_ / vec3(_e4));
    vec3 _e8 = light_0_;
    y_0_ = dot(_e8, vec3(0.2126, 0.7152, 0.0722));
    float _e17 = _group_0_binding_1_fs.cones_0_;
    float _e20 = _group_0_binding_1_fs.rods_0_;
    global_1_ = vec2(_e17, _e20);
    vec2 _e26 = global_1_;
    float _e27 = y_0_;
    vec2 _e31 = global_1_;
    vec2 _e32 = localAdaptation_0_(uv_1_, log2(max(_e27, 1e-7)), _e31);
    vec2 _e36 = global_1_;
    vec2 _e37 = _S4_;
    vec2 _e39 = global_1_;
    vec2 _e40 = _S4_;
    adapted_0_ = clamp(mix(_e26, _e32, vec2(0.5)), (_e36 - _e37), (_e39 + _e40));
    float _e46 = adapted_0_.x;
    cones_1_ = pow(10.0, _e46);
    float _e50 = coneThreshold_0_(50.0);
    _S5_ = _e50;
    float _e53 = _S5_;
    float _e59 = cones_1_;
    float _e60 = brightness_0_(_e59);
    float _e64 = _group_0_binding_1_fs.compensation_0_;
    scale_0_ = ((((0.18 / ((_e53 * 17.988708) / 100.0)) * _e60) * exp2(_e64)) / 100.0);
    vec3 _e70 = light_0_;
    float _e71 = scale_0_;
    float _e72 = _S5_;
    float _e74 = cones_1_;
    float _e75 = coneThreshold_0_(_e74);
    float _e79 = y_0_;
    float _e82 = y_0_;
    vec3 _e83 = light_0_;
    vec3 _e90 = light_0_;
    float _e106 = scale_0_;
    float _e107 = cones_1_;
    float _e108 = rodWeight_0_(_e107);
    float _e111 = rodThreshold_0_(50.0);
    float _e115 = adapted_0_.y;
    float _e117 = rodThreshold_0_(pow(10.0, _e115));
    return ((_e70 * vec3(((_e71 * _e72) / _e75))) + (vec3((max((_e79 * ((1.33 * (1.0 + ((_e82 + dot(_e83, vec3(0.0193, 0.1192, 0.9505))) / max(dot(_e90, vec3(0.4124, 0.3576, 0.1805)), 1e-12)))) - 1.68)), 0.0) * (((_e106 * _e108) * _e111) / _e117))) * vec3(1.041, 0.962, 1.259)));
}

vec3 agx_0_(vec3 input_0_) {
    vec3 _S6_ = vec3(0.0);
    vec3 _S7_ = vec3(1.0);
    vec3 c_0_ = vec3(0.0);
    vec3 x2_0_ = vec3(0.0);
    vec3 x4_0_ = vec3(0.0);
    vec3 _e45 = _S6_;
    vec3 _e46 = _S7_;
    c_0_ = clamp(((log2(max((mat3x3(vec3(0.85662717, 0.13731897, 0.11189821), vec3(0.09512124, 0.761242, 0.076799415), vec3(0.048251607, 0.10143904, 0.81130236)) * (mat3x3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.088), vec3(0.0433, 0.0113, 0.8956)) * input_0_)), vec3(1e-10))) - vec3(-12.47393)) / vec3(16.5)), _e45, _e46);
    vec3 _e49 = c_0_;
    vec3 _e50 = c_0_;
    x2_0_ = (_e49 * _e50);
    vec3 _e53 = x2_0_;
    vec3 _e54 = x2_0_;
    x4_0_ = (_e53 * _e54);
    vec3 _e85 = x4_0_;
    vec3 _e87 = x2_0_;
    vec3 _e91 = x4_0_;
    vec3 _e93 = c_0_;
    vec3 _e98 = x4_0_;
    vec3 _e103 = x2_0_;
    vec3 _e105 = c_0_;
    vec3 _e110 = x2_0_;
    vec3 _e115 = c_0_;
    vec3 _e122 = _S6_;
    vec3 _e128 = _S6_;
    vec3 _e129 = _S7_;
    return clamp((mat3x3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187)) * pow(max((mat3x3(vec3(1.1271006, -0.14132977, -0.14132977), vec3(-0.11060664, 1.1578237, -0.11060664), vec3(-0.016493939, -0.016493939, 1.2519364)) * ((((((((vec3(15.5) * _e85) * _e87) - ((vec3(40.14) * _e91) * _e93)) + (vec3(31.96) * _e98)) - ((vec3(6.868) * _e103) * _e105)) + (vec3(0.4298) * _e110)) + (vec3(0.1191) * _e115)) - vec3(0.00232))), _e122), vec3(2.2))), _e128, _e129);
}

vec3 aces_0_(vec3 c_1_) {
    return clamp((((c_1_ * (c_1_ + vec3(0.065))) - vec3(0.0001)) / ((c_1_ * ((vec3(0.985) * c_1_) + vec3(0.433))) + vec3(0.238))), vec3(0.0), vec3(1.0));
}

vec3 pbrNeutral_0_(vec3 input_1_) {
    float _S8_ = 0.0;
    float offset_0_ = 0.0;
    vec3 color_0_ = vec3(0.0);
    float _S9_ = 0.0;
    float newPeak_0_ = 0.0;
    _S8_ = min(input_1_.x, min(input_1_.y, input_1_.z));
    float _e8 = _S8_;
    if ((_e8 < 0.08)) {
        float _e11 = _S8_;
        float _e13 = _S8_;
        float _e15 = _S8_;
        offset_0_ = (_e11 - ((6.25 * _e13) * _e15));
    } else {
        offset_0_ = 0.04;
    }
    float _e19 = offset_0_;
    color_0_ = (input_1_ - vec3(_e19));
    float _e24 = color_0_.x;
    float _e26 = color_0_.y;
    float _e28 = color_0_.z;
    _S9_ = max(_e24, max(_e26, _e28));
    float _e32 = _S9_;
    if ((_e32 < 0.76)) {
        vec3 _e35 = color_0_;
        return _e35;
    }
    float _e38 = _S9_;
    newPeak_0_ = (1.0 - (0.057600003 / ((_e38 + 0.24000001) - 0.76)));
    vec3 _e46 = color_0_;
    float _e47 = newPeak_0_;
    float _e48 = _S9_;
    float _e52 = newPeak_0_;
    float _e57 = _S9_;
    float _e58 = newPeak_0_;
    return mix((_e46 * vec3((_e47 / _e48))), vec3(_e52), vec3((1.0 - (1.0 / ((0.15 * (_e57 - _e58)) + 1.0)))));
}

vec3 toneMap_0_(vec3 c_2_) {
    uint _e3 = _group_0_binding_1_fs.toneMapping_0_;
    switch(_e3) {
        case 1u: {
            vec3 _e4 = agx_0_(c_2_);
            return _e4;
        }
        case 2u: {
            vec3 _e5 = aces_0_(c_2_);
            return _e5;
        }
        default: {
            vec3 _e6 = pbrNeutral_0_(c_2_);
            return _e6;
        }
    }
}

vec3 linearToSrgb_0_(vec3 c_3_) {
    return mix(((vec3(1.055) * pow(c_3_, vec3(0.41666666))) - vec3(0.055)), (c_3_ * vec3(12.92)), lessThanEqual(c_3_, vec3(0.0031308)));
}

void main() {
    vec4 frag_0_ = gl_FragCoord;
    ivec2 _S10_ = ivec2(0);
    ivec3 _S11_ = ivec3(0);
    vec4 shown_0_ = vec4(0.0);
    float sceneCoverage_0_ = 0.0;
    vec3 scene_0_ = vec3(0.0);
    vec3 scene_1_ = vec3(0.0);
    uvec2 size_0_ = uvec2(0u);
    uint _S12_ = 0u;
    uint _S13_ = 0u;
    uvec2 dim = uvec2(0u);
    vec3 _S14_ = vec3(0.0);
    vec3 color_1_ = vec3(0.0);
    vec3 color_2_ = vec3(0.0);
    pixelOutput_0_ _S15_ = pixelOutput_0_(vec4(0.0));
    vec2 _e4 = _group_0_binding_1_fs.origin_0_;
    _S10_ = ivec2((frag_0_.xy - _e4));
    ivec2 _e8 = _S10_;
    _S11_ = ivec3(_e8, 0);
    ivec3 _e13 = _S11_;
    int _e16 = _S11_.z;
    vec4 _e17 = texelFetch(_group_0_binding_2_fs, _e13.xy, _e16);
    shown_0_ = _e17;
    float _e21 = shown_0_.w;
    sceneCoverage_0_ = (1.0 - _e21);
    ivec3 _e25 = _S11_;
    int _e28 = _S11_.z;
    vec4 _e29 = texelFetch(_group_0_binding_0_fs, _e25.xy, _e28);
    float _e31 = sceneCoverage_0_;
    scene_0_ = (_e29.xyz / vec3(max(_e31, 0.0001)));
    uint _e40 = _group_0_binding_1_fs.eye_0_;
    if ((_e40 == 1u)) {
        uint _e45 = size_0_.x;
        _S12_ = _e45;
        uint _e48 = size_0_.y;
        _S13_ = _e48;
        {
            dim = uvec2(textureSize(_group_0_binding_0_fs, 0).xy);
            uint _e54 = dim.x;
            _S12_ = _e54;
            uint _e56 = dim.y;
            _S13_ = _e56;
        }
        uint _e58 = _S12_;
        size_0_.x = _e58;
        uint _e60 = _S13_;
        size_0_.y = _e60;
        vec3 _e61 = scene_0_;
        ivec2 _e65 = _S10_;
        uvec2 _e70 = size_0_;
        vec3 _e73 = eyeSees_0_(max(_e61, vec3(0.0)), ((vec2(_e65) + vec2(0.5)) / vec2(_e70)));
        scene_1_ = _e73;
    } else {
        vec3 _e74 = scene_0_;
        scene_1_ = _e74;
    }
    vec3 _e78 = scene_1_;
    vec3 _e79 = _S14_;
    vec3 _e81 = toneMap_0_(max(_e78, _e79));
    float _e82 = sceneCoverage_0_;
    vec4 _e85 = shown_0_;
    vec3 _e88 = _S14_;
    color_1_ = clamp(((_e81 * vec3(_e82)) + _e85.xyz), _e88, vec3(1.0));
    uint _e96 = _group_0_binding_1_fs.encoding_0_;
    if ((_e96 == 1u)) {
        vec3 _e99 = color_1_;
        vec3 _e100 = linearToSrgb_0_(_e99);
        color_2_ = _e100;
    } else {
        uint _e103 = _group_0_binding_1_fs.encoding_0_;
        if ((_e103 == 2u)) {
            vec3 _e106 = color_1_;
            color_2_ = pow(_e106, vec3(0.45454544));
        } else {
            vec3 _e110 = color_1_;
            color_2_ = _e110;
        }
    }
    vec3 _e111 = color_2_;
    _S15_ = pixelOutput_0_(vec4(_e111, 1.0));
    pixelOutput_0_ _e116 = _S15_;
    _fs2p_location0 = _e116.output_0_;
    return;
}

