#version 300 es

precision highp float;
precision highp int;

struct Sky_std140_0_ {
    vec3 position_0_;
    float exposure_0_;
    vec3 sun_0_;
    float sunCos_0_;
    vec3 forward_0_;
    float tanX_0_;
    vec3 right_0_;
    float tanY_0_;
    vec3 up_0_;
    float sunSolidAngle_0_;
    vec2 size_0_;
    float steps_0_;
    float bottomRadius_0_;
    vec4 weights_0_[8];
    float aerialStart_0_;
    float aerialEnd_0_;
    float moonLight_0_;
    vec3 moon_0_;
    float moonSize_0_;
    vec3 moonX_0_;
    float moonScale_0_;
    vec3 moonZ_0_;
    float earthshine_0_;
    vec3 moonSun_0_;
    float cityLight_0_;
    vec3 shape_0_;
    float starPixel_0_;
    float starCore_0_;
    float starWing_0_;
    float starWingShare_0_;
    float starBackgroundLevel_0_;
    vec3 faintStars_0_;
    vec2 shift_0_;
};
struct Atmosphere_std140_0_ {
    vec4 rayleighScattering_0_;
    vec4 mieScattering_0_;
    vec4 mieExtinction_0_;
    vec4 ozoneAbsorption_0_;
    vec4 solarIrradiance_0_;
    float bottomRadius_1_;
    float topRadius_0_;
    float rayleighScaleHeight_0_;
    float mieScaleHeight_0_;
    float miePhaseG_0_;
    float groundAlbedo_0_;
    float pad0_0_;
    float pad1_0_;
};
struct SkyFrame_0_ {
    vec3 up_1_;
    vec3 toward_0_;
    vec3 side_0_;
};
struct Medium_0_ {
    vec4 scattering_0_;
    vec4 extinction_0_;
    vec4 rayleigh_0_;
    vec4 mie_0_;
};
struct Scattered_0_ {
    vec4 radiance_0_;
    vec4 transmittance_0_;
    vec4 transfer_0_;
};
struct pixelOutput_0_ {
    vec4 output_0_;
};
struct pixelInput_0_ {
    uint group_2_;
};
layout(std140) uniform Sky_std140_0_block_0Fragment { Sky_std140_0_ _group_2_binding_0_fs; };

layout(std140) uniform Atmosphere_std140_0_block_1Fragment { Atmosphere_std140_0_ _group_0_binding_0_fs; };

uniform highp sampler2D _group_1_binding_1_fs;

uniform highp sampler2D _group_1_binding_3_fs;

flat in uint _vs2fs_location0;
layout(location = 0) out vec4 _fs2p_location0;

SkyFrame_0_ frameToward_0_(vec3 light_0_) {
    vec3 up_2_ = vec3(0.0);
    vec3 toward_1_ = vec3(0.0);
    vec3 toward_2_ = vec3(0.0);
    vec3 toward_3_ = vec3(0.0);
    SkyFrame_0_ f_0_ = SkyFrame_0_(vec3(0.0), vec3(0.0), vec3(0.0));
    vec3 _e3 = _group_2_binding_0_fs.position_0_;
    up_2_ = normalize(_e3);
    vec3 _e6 = up_2_;
    vec3 _e7 = up_2_;
    toward_1_ = (light_0_ - (_e6 * vec3(dot(light_0_, _e7))));
    vec3 _e14 = toward_1_;
    vec3 _e15 = toward_1_;
    if ((dot(_e14, _e15) < 1e-10)) {
        float _e20 = up_2_.x;
        if ((abs(_e20) > 0.9)) {
            toward_2_ = vec3(0.0, 1.0, 0.0);
        } else {
            toward_2_ = vec3(1.0, 0.0, 0.0);
        }
        vec3 _e32 = up_2_;
        vec3 _e33 = toward_2_;
        toward_2_ = cross(_e32, _e33);
    } else {
        vec3 _e35 = toward_1_;
        toward_2_ = _e35;
    }
    vec3 _e36 = toward_2_;
    toward_3_ = normalize(_e36);
    vec3 _e41 = up_2_;
    f_0_.up_1_ = _e41;
    vec3 _e43 = toward_3_;
    f_0_.toward_0_ = _e43;
    vec3 _e45 = up_2_;
    vec3 _e46 = toward_3_;
    f_0_.side_0_ = cross(_e45, _e46);
    SkyFrame_0_ _e48 = f_0_;
    return _e48;
}

SkyFrame_0_ skyFrame_0_() {
    vec3 _e2 = _group_2_binding_0_fs.sun_0_;
    SkyFrame_0_ _e3 = frameToward_0_(_e2);
    return _e3;
}

float texelToUnit_0_(float u_0_, float size_1_) {
    return ((u_0_ - (0.5 / size_1_)) / (1.0 - (1.0 / size_1_)));
}

vec2 skyViewAngles_0_(vec2 unit_0_, float r_0_, float bottom_0_) {
    float beta_0_ = 0.0;
    float horizon_0_ = 0.0;
    float _S1_ = 0.0;
    float zenith_0_ = 0.0;
    float c_0_ = 0.0;
    float c_1_ = 0.0;
    float _S2_ = 0.0;
    beta_0_ = acos((sqrt(max(0.0, ((r_0_ * r_0_) - (bottom_0_ * bottom_0_)))) / r_0_));
    float _e13 = beta_0_;
    horizon_0_ = (3.1415927 - _e13);
    _S1_ = unit_0_.y;
    float _e19 = _S1_;
    if ((_e19 < 0.5)) {
        float _e23 = _S1_;
        c_0_ = (1.0 - (_e23 * 2.0));
        float _e28 = horizon_0_;
        float _e30 = c_0_;
        float _e31 = c_0_;
        zenith_0_ = (_e28 * (1.0 - (_e30 * _e31)));
    } else {
        float _e35 = _S1_;
        c_1_ = ((_e35 * 2.0) - 1.0);
        float _e41 = horizon_0_;
        float _e42 = beta_0_;
        float _e43 = c_1_;
        float _e45 = c_1_;
        zenith_0_ = (_e41 + ((_e42 * _e43) * _e45));
    }
    _S2_ = unit_0_.x;
    float _e50 = zenith_0_;
    float _e53 = _S2_;
    float _e54 = _S2_;
    return vec2(_e50, (1.0 - (2.0 * (_e53 * _e54))));
}

vec3 tableDirection_0_(vec2 unit_1_, float r_1_, SkyFrame_0_ f_1_) {
    vec2 angles_0_ = vec2(0.0);
    float _S3_ = 0.0;
    float cosAzimuth_0_ = 0.0;
    float _e5 = _group_0_binding_0_fs.bottomRadius_1_;
    vec2 _e6 = skyViewAngles_0_(unit_1_, r_1_, _e5);
    angles_0_ = _e6;
    float _e9 = angles_0_.x;
    _S3_ = _e9;
    float _e12 = angles_0_.y;
    cosAzimuth_0_ = _e12;
    float _e15 = _S3_;
    float _e20 = cosAzimuth_0_;
    float _e26 = cosAzimuth_0_;
    float _e27 = cosAzimuth_0_;
    float _e35 = _S3_;
    return ((f_1_.up_1_ * vec3(cos(_e15))) + (((f_1_.toward_0_ * vec3(_e20)) + (f_1_.side_0_ * vec3(sqrt(max(0.0, (1.0 - (_e26 * _e27))))))) * vec3(sin(_e35))));
}

bool hitsGround_0_(float r_2_, float mu_0_) {
    float bottom_1_ = 0.0;
    bool _S4_ = false;
    float _e4 = _group_0_binding_0_fs.bottomRadius_1_;
    bottom_1_ = _e4;
    if ((mu_0_ < 0.0)) {
        float _e14 = bottom_1_;
        float _e15 = bottom_1_;
        _S4_ = ((((r_2_ * r_2_) * ((mu_0_ * mu_0_) - 1.0)) + (_e14 * _e15)) >= 0.0);
    } else {
        _S4_ = false;
    }
    bool _e21 = _S4_;
    return _e21;
}

float sphereDistance_0_(float r_3_, float mu_1_, float radius_0_, bool near_0_) {
    float disc_0_ = 0.0;
    float s_0_ = 0.0;
    float t_0_ = 0.0;
    disc_0_ = (((r_3_ * r_3_) * ((mu_1_ * mu_1_) - 1.0)) + (radius_0_ * radius_0_));
    float _e12 = disc_0_;
    if ((_e12 < 0.0)) {
        return -1.0;
    }
    float _e16 = disc_0_;
    s_0_ = sqrt(_e16);
    if (near_0_) {
        float _e22 = s_0_;
        t_0_ = ((-(r_3_) * mu_1_) - _e22);
    } else {
        float _e26 = s_0_;
        t_0_ = ((-(r_3_) * mu_1_) + _e26);
    }
    float _e28 = t_0_;
    return _e28;
}

float rayleighPhase_0_(float mu_2_) {
    return (0.059683103 * (1.0 + (mu_2_ * mu_2_)));
}

float miePhase_0_(float mu_3_) {
    float _S5_ = 0.0;
    float _e3 = _group_0_binding_0_fs.miePhaseG_0_;
    float _e6 = _group_0_binding_0_fs.miePhaseG_0_;
    _S5_ = (_e3 * _e6);
    float _e11 = _S5_;
    float _e15 = _S5_;
    float _e23 = _S5_;
    float _e28 = _group_0_binding_0_fs.miePhaseG_0_;
    return ((((0.119366206 * (1.0 - _e11)) / (2.0 + _e15)) * (1.0 + (mu_3_ * mu_3_))) / pow(((1.0 + _e23) - ((2.0 * _e28) * mu_3_)), 1.5));
}

Medium_0_ medium_0_(float h_0_) {
    Atmosphere_std140_0_ a_0_ = Atmosphere_std140_0_(vec4(0.0), vec4(0.0), vec4(0.0), vec4(0.0), vec4(0.0), 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    float _S6_ = 0.0;
    float rayleighDensity_0_ = 0.0;
    float mieDensity_0_ = 0.0;
    float ozoneDensity_0_ = 0.0;
    Medium_0_ m_0_ = Medium_0_(vec4(0.0), vec4(0.0), vec4(0.0), vec4(0.0));
    vec4 _S7_ = vec4(0.0);
    vec4 _S8_ = vec4(0.0);
    vec4 _S9_ = vec4(0.0);
    Atmosphere_std140_0_ _e2 = _group_0_binding_0_fs;
    a_0_ = _e2;
    _S6_ = -(h_0_);
    float _e6 = _S6_;
    float _e9 = _group_0_binding_0_fs.rayleighScaleHeight_0_;
    rayleighDensity_0_ = exp((_e6 / _e9));
    float _e13 = _S6_;
    float _e16 = _group_0_binding_0_fs.mieScaleHeight_0_;
    mieDensity_0_ = exp((_e13 / _e16));
    if ((h_0_ < 25.0)) {
        ozoneDensity_0_ = clamp(((h_0_ / 15.0) - 0.6666667), 0.0, 1.0);
    } else {
        float _e30 = _S6_;
        ozoneDensity_0_ = clamp(((_e30 / 15.0) + 2.6666667), 0.0, 1.0);
    }
    vec4 _e40 = a_0_.rayleighScattering_0_;
    float _e41 = rayleighDensity_0_;
    _S7_ = (_e40 * vec4(_e41));
    vec4 _e46 = _S7_;
    m_0_.rayleigh_0_ = _e46;
    float _e47 = mieDensity_0_;
    _S8_ = vec4(_e47);
    vec4 _e51 = a_0_.mieScattering_0_;
    vec4 _e52 = _S8_;
    _S9_ = (_e51 * _e52);
    vec4 _e56 = _S9_;
    m_0_.mie_0_ = _e56;
    vec4 _e58 = _S7_;
    vec4 _e59 = _S9_;
    m_0_.scattering_0_ = (_e58 + _e59);
    vec4 _e62 = _S7_;
    vec4 _e64 = a_0_.mieExtinction_0_;
    vec4 _e65 = _S8_;
    vec4 _e69 = a_0_.ozoneAbsorption_0_;
    float _e70 = ozoneDensity_0_;
    m_0_.extinction_0_ = ((_e62 + (_e64 * _e65)) + (_e69 * vec4(_e70)));
    Medium_0_ _e74 = m_0_;
    return _e74;
}

float unitToTexel_0_(float x_0_, float size_2_) {
    return ((0.5 / size_2_) + (x_0_ * (1.0 - (1.0 / size_2_))));
}

vec2 transmittanceUv_0_(float r_4_, float mu_4_) {
    float _S10_ = 0.0;
    float _S11_ = 0.0;
    float _S12_ = 0.0;
    float h_1_ = 0.0;
    float rho_0_ = 0.0;
    float dMin_0_ = 0.0;
    float _e4 = _group_0_binding_0_fs.topRadius_0_;
    _S10_ = _e4;
    float _e8 = _group_0_binding_0_fs.bottomRadius_1_;
    _S11_ = _e8;
    float _e10 = _S11_;
    float _e11 = _S11_;
    _S12_ = (_e10 * _e11);
    float _e14 = _S10_;
    float _e15 = _S10_;
    float _e17 = _S12_;
    h_1_ = sqrt(((_e14 * _e15) - _e17));
    float _e23 = _S12_;
    rho_0_ = sqrt(max(0.0, ((r_4_ * r_4_) - _e23)));
    float _e30 = _group_0_binding_0_fs.topRadius_0_;
    dMin_0_ = (_e30 - r_4_);
    float _e36 = _group_0_binding_0_fs.topRadius_0_;
    float _e38 = sphereDistance_0_(r_4_, mu_4_, _e36, false);
    float _e40 = dMin_0_;
    float _e42 = rho_0_;
    float _e43 = h_1_;
    float _e45 = dMin_0_;
    float _e49 = unitToTexel_0_(((max(0.0, _e38) - _e40) / ((_e42 + _e43) - _e45)), 256.0);
    float _e50 = rho_0_;
    float _e51 = h_1_;
    float _e54 = unitToTexel_0_((_e50 / _e51), 64.0);
    return vec2(_e49, _e54);
}

vec4 transmittanceToTop_0_(float r_5_, float mu_5_) {
    vec2 _e4 = transmittanceUv_0_(r_5_, mu_5_);
    vec4 _e6 = textureLod(_group_1_binding_1_fs, vec2(_e4), 0.0);
    return _e6;
}

vec4 sunTransmittance_0_(float r_6_, float muSun_0_) {
    bool _e2 = hitsGround_0_(r_6_, muSun_0_);
    if (_e2) {
        return vec4(0.0);
    }
    vec4 _e5 = transmittanceToTop_0_(r_6_, muSun_0_);
    return _e5;
}

vec4 multipleScattering_0_(float r_7_, float muSun_1_) {
    float _e9 = unitToTexel_0_(((muSun_1_ * 0.5) + 0.5), 32.0);
    float _e12 = _group_0_binding_0_fs.bottomRadius_1_;
    float _e16 = _group_0_binding_0_fs.topRadius_0_;
    float _e19 = _group_0_binding_0_fs.bottomRadius_1_;
    float _e26 = unitToTexel_0_(clamp(((r_7_ - _e12) / (_e16 - _e19)), 0.0, 1.0), 32.0);
    vec4 _e29 = textureLod(_group_1_binding_3_fs, vec2(vec2(_e9, _e26)), 0.0);
    return _e29;
}

Scattered_0_ march_0_(vec3 position_1_, vec3 direction_0_, vec3 sun_1_, float maxLength_0_, int steps_1_, bool uniformPhase_0_) {
    Atmosphere_std140_0_ a_1_ = Atmosphere_std140_0_(vec4(0.0), vec4(0.0), vec4(0.0), vec4(0.0), vec4(0.0), 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    Scattered_0_ out_0_ = Scattered_0_(vec4(0.0), vec4(0.0), vec4(0.0));
    vec4 _S13_ = vec4(0.0);
    float r_8_ = 0.0;
    float mu_6_ = 0.0;
    bool ground_0_ = false;
    float end_0_ = 0.0;
    float start_0_ = 0.0;
    bool _S14_ = false;
    float enter_0_ = 0.0;
    float _S15_ = 0.0;
    float nu_0_ = 0.0;
    float _S16_ = 0.0;
    int _S17_ = 0;
    float _S18_ = 0.0;
    int i_0_ = 0;
    vec3 p_0_ = vec3(0.0);
    float rp_0_ = 0.0;
    float muSun_2_ = 0.0;
    Medium_0_ m_1_ = Medium_0_(vec4(0.0), vec4(0.0), vec4(0.0), vec4(0.0));
    vec4 scattered_0_ = vec4(0.0);
    vec4 scattered_1_ = vec4(0.0);
    vec4 segment_0_ = vec4(0.0);
    vec4 integral_0_ = vec4(0.0);
    vec3 p_1_ = vec3(0.0);
    float muSun_3_ = 0.0;
    Atmosphere_std140_0_ _e7 = _group_0_binding_0_fs;
    a_1_ = _e7;
    vec4 _e14 = _S13_;
    out_0_.radiance_0_ = _e14;
    vec4 _e16 = _S13_;
    out_0_.transfer_0_ = _e16;
    out_0_.transmittance_0_ = vec4(1.0);
    r_8_ = length(position_1_);
    float _e23 = r_8_;
    mu_6_ = (dot(position_1_, direction_0_) / _e23);
    float _e26 = r_8_;
    float _e27 = mu_6_;
    bool _e28 = hitsGround_0_(_e26, _e27);
    ground_0_ = _e28;
    bool _e31 = ground_0_;
    if (_e31) {
        float _e32 = r_8_;
        float _e33 = mu_6_;
        float _e35 = a_1_.bottomRadius_1_;
        float _e37 = sphereDistance_0_(_e32, _e33, _e35, true);
        end_0_ = _e37;
    } else {
        float _e38 = r_8_;
        float _e39 = mu_6_;
        float _e41 = a_1_.topRadius_0_;
        float _e43 = sphereDistance_0_(_e38, _e39, _e41, false);
        end_0_ = _e43;
    }
    float _e46 = r_8_;
    float _e48 = a_1_.topRadius_0_;
    if ((_e46 > _e48)) {
        float _e50 = r_8_;
        float _e51 = mu_6_;
        float _e53 = a_1_.topRadius_0_;
        float _e55 = sphereDistance_0_(_e50, _e51, _e53, true);
        enter_0_ = _e55;
        float _e57 = enter_0_;
        if ((_e57 < 0.0)) {
            _S14_ = true;
        } else {
            float _e61 = end_0_;
            _S14_ = (_e61 < 0.0);
        }
        bool _e64 = _S14_;
        if (_e64) {
            Scattered_0_ _e65 = out_0_;
            return _e65;
        }
        float _e66 = enter_0_;
        start_0_ = _e66;
    } else {
        start_0_ = 0.0;
    }
    float _e68 = end_0_;
    _S15_ = min(_e68, maxLength_0_);
    float _e71 = _S15_;
    float _e72 = start_0_;
    if ((_e71 <= _e72)) {
        Scattered_0_ _e74 = out_0_;
        return _e74;
    }
    nu_0_ = dot(direction_0_, sun_1_);
    if (uniformPhase_0_) {
        end_0_ = 0.07957747;
    } else {
        float _e78 = nu_0_;
        float _e79 = rayleighPhase_0_(_e78);
        end_0_ = _e79;
    }
    if (uniformPhase_0_) {
        _S16_ = 0.07957747;
    } else {
        float _e82 = nu_0_;
        float _e83 = miePhase_0_(_e82);
        _S16_ = _e83;
    }
    _S17_ = min(max(steps_1_, 0), 1024);
    float _e89 = _S15_;
    float _e90 = start_0_;
    int _e92 = _S17_;
    _S18_ = ((_e89 - _e90) / float(_e92));
    while(true) {
        int _e98 = i_0_;
        if ((_e98 < 1024)) {
        } else {
            break;
        }
        int _e101 = i_0_;
        int _e102 = _S17_;
        if ((_e101 >= _e102)) {
            break;
        }
        float _e104 = start_0_;
        int _e105 = i_0_;
        float _e109 = _S18_;
        p_0_ = (position_1_ + (direction_0_ * vec3((_e104 + ((float(_e105) + 0.5) * _e109)))));
        vec3 _e116 = p_0_;
        rp_0_ = length(_e116);
        vec3 _e119 = p_0_;
        float _e121 = rp_0_;
        muSun_2_ = (dot(_e119, sun_1_) / _e121);
        float _e124 = rp_0_;
        float _e126 = a_1_.bottomRadius_1_;
        Medium_0_ _e128 = medium_0_((_e124 - _e126));
        m_1_ = _e128;
        vec4 _e131 = m_1_.rayleigh_0_;
        float _e132 = end_0_;
        vec4 _e136 = m_1_.mie_0_;
        float _e137 = _S16_;
        float _e141 = rp_0_;
        float _e142 = muSun_2_;
        vec4 _e143 = sunTransmittance_0_(_e141, _e142);
        scattered_0_ = (((_e131 * vec4(_e132)) + (_e136 * vec4(_e137))) * _e143);
        scattered_1_ = vec4(0.0);
        if (!(uniformPhase_0_)) {
            vec4 _e149 = scattered_0_;
            vec4 _e151 = m_1_.scattering_0_;
            float _e152 = rp_0_;
            float _e153 = muSun_2_;
            vec4 _e154 = multipleScattering_0_(_e152, _e153);
            scattered_1_ = (_e149 + (_e151 * _e154));
        } else {
            vec4 _e157 = scattered_0_;
            scattered_1_ = _e157;
        }
        vec4 _e161 = m_1_.extinction_0_;
        float _e163 = _S18_;
        segment_0_ = exp(((vec4(0.0) - _e161) * vec4(_e163)));
        vec4 _e170 = segment_0_;
        vec4 _e173 = m_1_.extinction_0_;
        integral_0_ = ((vec4(1.0) - _e170) / max(_e173, vec4(1e-9)));
        vec4 _e181 = out_0_.radiance_0_;
        vec4 _e183 = out_0_.transmittance_0_;
        vec4 _e184 = scattered_1_;
        vec4 _e186 = integral_0_;
        out_0_.radiance_0_ = (_e181 + ((_e183 * _e184) * _e186));
        vec4 _e191 = out_0_.transfer_0_;
        vec4 _e193 = out_0_.transmittance_0_;
        vec4 _e195 = m_1_.scattering_0_;
        vec4 _e197 = integral_0_;
        out_0_.transfer_0_ = (_e191 + ((_e193 * _e195) * _e197));
        vec4 _e202 = out_0_.transmittance_0_;
        vec4 _e203 = segment_0_;
        out_0_.transmittance_0_ = (_e202 * _e203);
        int _e205 = i_0_;
        i_0_ = (_e205 + 1);
    }
    bool _e208 = ground_0_;
    if (_e208) {
        float _e209 = _S15_;
        _S14_ = (_e209 < maxLength_0_);
    } else {
        _S14_ = false;
    }
    bool _e212 = _S14_;
    if (_e212) {
        float _e213 = _S15_;
        p_1_ = (position_1_ + (direction_0_ * vec3(_e213)));
        vec3 _e218 = p_1_;
        muSun_3_ = dot(normalize(_e218), sun_1_);
        vec4 _e224 = out_0_.radiance_0_;
        vec4 _e226 = out_0_.transmittance_0_;
        float _e228 = a_1_.groundAlbedo_0_;
        float _e234 = muSun_3_;
        vec3 _e239 = p_1_;
        float _e241 = muSun_3_;
        vec4 _e242 = sunTransmittance_0_(length(_e239), _e241);
        out_0_.radiance_0_ = (_e224 + ((((_e226 * vec4(_e228)) / vec4(3.1415927)) * vec4(max(_e234, 0.0))) * _e242));
    }
    Scattered_0_ _e245 = out_0_;
    return _e245;
}

vec3 toRgb_0_(vec4 spectral_0_, uint group_0_) {
    uint base_0_ = 0u;
    base_0_ = (group_0_ * 4u);
    uint _e9 = base_0_;
    vec4 _e11 = _group_2_binding_0_fs.weights_0_[_e9];
    uint _e18 = base_0_;
    vec4 _e22 = _group_2_binding_0_fs.weights_0_[(_e18 + 1u)];
    uint _e30 = base_0_;
    vec4 _e34 = _group_2_binding_0_fs.weights_0_[(_e30 + 2u)];
    uint _e42 = base_0_;
    vec4 _e46 = _group_2_binding_0_fs.weights_0_[(_e42 + 3u)];
    return ((((vec3(spectral_0_.x) * _e11.xyz) + (vec3(spectral_0_.y) * _e22.xyz)) + (vec3(spectral_0_.z) * _e34.xyz)) + (vec3(spectral_0_.w) * _e46.xyz));
}

float luminanceShare_0_(vec4 t_1_, uint group_1_) {
    uint b_0_ = 0u;
    float total_0_ = 0.0;
    float total_1_ = 0.0;
    uint base_1_ = 0u;
    vec3 _e5 = vec3(0.2126, 0.7152, 0.0722);
    while(true) {
        uint _e10 = b_0_;
        if ((_e10 < 8u)) {
        } else {
            break;
        }
        float _e13 = total_0_;
        uint _e16 = b_0_;
        vec4 _e18 = _group_2_binding_0_fs.weights_0_[_e16];
        total_1_ = (_e13 + dot(_e18.xyz, _e5));
        uint _e23 = b_0_;
        b_0_ = (_e23 + 1u);
        float _e26 = total_1_;
        total_0_ = _e26;
    }
    base_1_ = (group_1_ * 4u);
    uint _e33 = base_1_;
    vec4 _e35 = _group_2_binding_0_fs.weights_0_[_e33];
    uint _e42 = base_1_;
    vec4 _e46 = _group_2_binding_0_fs.weights_0_[(_e42 + 1u)];
    uint _e54 = base_1_;
    vec4 _e58 = _group_2_binding_0_fs.weights_0_[(_e54 + 2u)];
    uint _e66 = base_1_;
    vec4 _e70 = _group_2_binding_0_fs.weights_0_[(_e66 + 3u)];
    float _e75 = total_0_;
    return (((((t_1_.x * dot(_e35.xyz, _e5)) + (t_1_.y * dot(_e46.xyz, _e5))) + (t_1_.z * dot(_e58.xyz, _e5))) + (t_1_.w * dot(_e70.xyz, _e5))) / _e75);
}

float sphereSpan_0_(float r_9_, float mu_7_, float radius_1_, float a_2_, float b_1_) {
    float disc_1_ = 0.0;
    bool _S19_ = false;
    float s_1_ = 0.0;
    float _S20_ = 0.0;
    disc_1_ = (((r_9_ * r_9_) * ((mu_7_ * mu_7_) - 1.0)) + (radius_1_ * radius_1_));
    float _e14 = disc_1_;
    if ((_e14 <= 0.0)) {
        _S19_ = true;
    } else {
        _S19_ = (b_1_ <= a_2_);
    }
    bool _e19 = _S19_;
    if (_e19) {
        return 0.0;
    }
    float _e21 = disc_1_;
    s_1_ = sqrt(_e21);
    _S20_ = (-(r_9_) * mu_7_);
    float _e27 = _S20_;
    float _e28 = s_1_;
    float _e31 = _S20_;
    float _e32 = s_1_;
    return max((min((_e27 + _e28), b_1_) - max((_e31 - _e32), a_2_)), 0.0);
}

vec3 cityGlow_0_(float height_0_, float mu_8_, bool ground_1_) {
    float _S21_ = 0.0;
    float _e5 = _group_2_binding_0_fs.cityLight_0_;
    if ((_e5 <= 0.0)) {
        return vec3(0.0);
    }
    if (ground_1_) {
        float _e16 = _group_2_binding_0_fs.cityLight_0_;
        return (vec3(1.25, 0.95, 0.62) * vec3((_e16 * 0.5)));
    }
    _S21_ = -(max(height_0_, 0.0));
    float _e31 = _group_2_binding_0_fs.cityLight_0_;
    float _e47 = _S21_;
    float _e53 = _S21_;
    return (vec3(1.25, 0.95, 0.62) * vec3(((((_e31 * 0.1) * (1.0 + (2.0 * pow((1.0 - clamp(mu_8_, 0.0, 1.0)), 3.0)))) * ((0.6 * exp((_e47 / 1.5))) + (0.4 * exp((_e53 / 8.0))))) * 0.5)));
}

vec3 nightGlow_0_(float r_10_, float mu_9_, bool ground_2_, float toSpace_0_) {
    float bottom_2_ = 0.0;
    float end_1_ = 0.0;
    float lowest_0_ = 0.0;
    float r1_0_ = 0.0;
    float r2_0_ = 0.0;
    float far_0_ = 0.0;
    float _S22_ = 0.0;
    float _e6 = _group_0_binding_0_fs.bottomRadius_1_;
    bottom_2_ = _e6;
    if (ground_2_) {
        float _e9 = bottom_2_;
        float _e11 = sphereDistance_0_(r_10_, mu_9_, _e9, true);
        end_1_ = _e11;
    } else {
        end_1_ = 1000000000.0;
    }
    float _e16 = end_1_;
    lowest_0_ = clamp((-(r_10_) * mu_9_), 0.0, _e16);
    float _e19 = bottom_2_;
    r1_0_ = (_e19 + 87.0);
    float _e23 = bottom_2_;
    r2_0_ = (_e23 + 97.0);
    float _e27 = r2_0_;
    float _e28 = lowest_0_;
    float _e29 = end_1_;
    float _e30 = sphereSpan_0_(r_10_, mu_9_, _e27, _e28, _e29);
    float _e31 = r1_0_;
    float _e32 = lowest_0_;
    float _e33 = end_1_;
    float _e34 = sphereSpan_0_(r_10_, mu_9_, _e31, _e32, _e33);
    far_0_ = (_e30 - _e34);
    float _e37 = r2_0_;
    float _e39 = lowest_0_;
    float _e40 = sphereSpan_0_(r_10_, mu_9_, _e37, 0.0, _e39);
    float _e41 = r1_0_;
    float _e43 = lowest_0_;
    float _e44 = sphereSpan_0_(r_10_, mu_9_, _e41, 0.0, _e43);
    _S22_ = ((_e40 - _e44) * 0.5);
    if (ground_2_) {
        end_1_ = 0.5;
    } else {
        end_1_ = toSpace_0_;
    }
    float _e54 = _S22_;
    float _e55 = far_0_;
    float _e56 = end_1_;
    vec3 _e63 = _group_2_binding_0_fs.faintStars_0_;
    float _e67 = bottom_2_;
    vec3 _e69 = cityGlow_0_((r_10_ - _e67), mu_9_, ground_2_);
    return (((vec3(1.1970001e-5, 1.4966e-5, 1.0472e-5) * vec3((_e54 + (_e55 * _e56)))) + (_e63 * vec3(toSpace_0_))) + _e69);
}

void main() {
    pixelInput_0_ _S23_ = pixelInput_0_(_vs2fs_location0);
    vec4 position_2_ = gl_FragCoord;
    float r_11_ = 0.0;
    SkyFrame_0_ f_2_ = SkyFrame_0_(vec3(0.0), vec3(0.0), vec3(0.0));
    vec4 _S24_ = vec4(0.0);
    float _S25_ = 0.0;
    vec4 spectral_1_ = vec4(0.0);
    pixelOutput_0_ _S26_ = pixelOutput_0_(vec4(0.0));
    float _S27_ = 0.0;
    bool _S28_ = false;
    pixelOutput_0_ _S29_ = pixelOutput_0_(vec4(0.0));
    pixelOutput_0_ _S30_ = pixelOutput_0_(vec4(0.0));
    vec3 direction_1_ = vec3(0.0);
    Scattered_0_ s_2_ = Scattered_0_(vec4(0.0), vec4(0.0), vec4(0.0));
    vec4 spectral_2_ = vec4(0.0);
    float mu_10_ = 0.0;
    bool ground_3_ = false;
    float toSpace_1_ = 0.0;
    pixelOutput_0_ _S31_ = pixelOutput_0_(vec4(0.0));
    pixelOutput_0_ _S32_ = pixelOutput_0_(vec4(0.0));
    vec3 _e4 = _group_2_binding_0_fs.position_0_;
    r_11_ = length(_e4);
    SkyFrame_0_ _e7 = skyFrame_0_();
    f_2_ = _e7;
    _S25_ = position_2_.y;
    float _e15 = _S25_;
    if ((_e15 >= 109.0)) {
        float _e20 = _group_2_binding_0_fs.moonLight_0_;
        if ((_e20 <= 0.0)) {
            vec4 _e23 = _S24_;
            _S26_ = pixelOutput_0_(_e23);
            pixelOutput_0_ _e26 = _S26_;
            _fs2p_location0 = _e26.output_0_;
            return;
        }
        vec3 _e29 = _group_2_binding_0_fs.position_0_;
        float _e34 = texelToUnit_0_((position_2_.x / 192.0), 192.0);
        float _e35 = _S25_;
        float _e41 = texelToUnit_0_(((_e35 - 109.0) / 108.0), 108.0);
        float _e43 = r_11_;
        vec3 _e46 = _group_2_binding_0_fs.moon_0_;
        SkyFrame_0_ _e47 = frameToward_0_(_e46);
        vec3 _e48 = tableDirection_0_(vec2(_e34, _e41), _e43, _e47);
        vec3 _e51 = _group_2_binding_0_fs.moon_0_;
        Scattered_0_ _e55 = march_0_(_e29, _e48, _e51, 1000000000.0, 30, false);
        vec4 _e59 = _group_0_binding_0_fs.solarIrradiance_0_;
        float _e63 = _group_2_binding_0_fs.moonLight_0_;
        spectral_1_ = ((_e55.radiance_0_ * _e59) * vec4(_e63));
    } else {
        float _e66 = _S25_;
        if ((_e66 >= 108.0)) {
            _S27_ = position_2_.x;
            float _e71 = _S27_;
            if ((_e71 >= 1.0)) {
                float _e75 = _S27_;
                if ((_e75 < 2.0)) {
                    float _e80 = _group_2_binding_0_fs.moonSize_0_;
                    _S28_ = (_e80 > 0.0);
                } else {
                    _S28_ = false;
                }
                bool _e84 = _S28_;
                if (_e84) {
                    vec4 _e87 = _group_0_binding_0_fs.solarIrradiance_0_;
                    float _e88 = r_11_;
                    vec3 _e90 = f_2_.up_1_;
                    vec3 _e93 = _group_2_binding_0_fs.moon_0_;
                    vec4 _e95 = sunTransmittance_0_(_e88, dot(_e90, _e93));
                    vec3 _e98 = toRgb_0_((_e87 * _e95), _S23_.group_2_);
                    _S29_ = pixelOutput_0_(vec4((_e98 * vec3(1e-5)), 0.0));
                    pixelOutput_0_ _e106 = _S29_;
                    _fs2p_location0 = _e106.output_0_;
                    return;
                }
                vec4 _e107 = _S24_;
                _S30_ = pixelOutput_0_(_e107);
                pixelOutput_0_ _e110 = _S30_;
                _fs2p_location0 = _e110.output_0_;
                return;
            }
            float _e113 = _group_2_binding_0_fs.sunCos_0_;
            if ((_e113 <= 1.0)) {
                vec4 _e118 = _group_0_binding_0_fs.solarIrradiance_0_;
                float _e121 = _group_2_binding_0_fs.sunSolidAngle_0_;
                float _e124 = r_11_;
                vec3 _e126 = f_2_.up_1_;
                vec3 _e129 = _group_2_binding_0_fs.sun_0_;
                vec4 _e131 = sunTransmittance_0_(_e124, dot(_e126, _e129));
                spectral_1_ = ((_e118 / vec4(_e121)) * _e131);
            } else {
                vec4 _e133 = _S24_;
                spectral_1_ = _e133;
            }
        } else {
            float _e138 = texelToUnit_0_((position_2_.x / 192.0), 192.0);
            float _e139 = _S25_;
            float _e143 = texelToUnit_0_((_e139 / 108.0), 108.0);
            float _e145 = r_11_;
            SkyFrame_0_ _e146 = f_2_;
            vec3 _e147 = tableDirection_0_(vec2(_e138, _e143), _e145, _e146);
            direction_1_ = _e147;
            vec3 _e151 = _group_2_binding_0_fs.position_0_;
            vec3 _e152 = direction_1_;
            vec3 _e155 = _group_2_binding_0_fs.sun_0_;
            Scattered_0_ _e159 = march_0_(_e151, _e152, _e155, 1000000000.0, 30, false);
            s_2_ = _e159;
            vec4 _e162 = s_2_.radiance_0_;
            vec4 _e165 = _group_0_binding_0_fs.solarIrradiance_0_;
            spectral_2_ = (_e162 * _e165);
            vec3 _e170 = _group_2_binding_0_fs.position_0_;
            vec3 _e171 = direction_1_;
            float _e173 = r_11_;
            mu_10_ = (dot(_e170, _e171) / _e173);
            float _e176 = r_11_;
            float _e177 = mu_10_;
            bool _e178 = hitsGround_0_(_e176, _e177);
            ground_3_ = _e178;
            bool _e181 = ground_3_;
            if (!(_e181)) {
                vec4 _e184 = s_2_.transmittance_0_;
                float _e186 = luminanceShare_0_(_e184, _S23_.group_2_);
                toSpace_1_ = _e186;
            } else {
                toSpace_1_ = 0.0;
            }
            vec4 _e188 = spectral_2_;
            vec3 _e190 = toRgb_0_(_e188, _S23_.group_2_);
            float _e191 = r_11_;
            float _e192 = mu_10_;
            bool _e193 = ground_3_;
            float _e194 = toSpace_1_;
            vec3 _e195 = nightGlow_0_(_e191, _e192, _e193, _e194);
            float _e199 = _group_2_binding_0_fs.exposure_0_;
            float _e205 = toSpace_1_;
            _S31_ = pixelOutput_0_(vec4(min(((_e190 + _e195) * vec3(_e199)), vec3(30000.0)), _e205));
            pixelOutput_0_ _e209 = _S31_;
            _fs2p_location0 = _e209.output_0_;
            return;
        }
    }
    vec4 _e210 = spectral_1_;
    vec3 _e212 = toRgb_0_(_e210, _S23_.group_2_);
    float _e215 = _group_2_binding_0_fs.exposure_0_;
    _S32_ = pixelOutput_0_(vec4(min((_e212 * vec3(_e215)), vec3(30000.0)), 0.0));
    pixelOutput_0_ _e225 = _S32_;
    _fs2p_location0 = _e225.output_0_;
    return;
}

