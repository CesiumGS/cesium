// Generated from packages/core/src/atmosphere/sky.slang (skyViewFragment) by slangc 2026.22 (CS-32's spike). Do not edit.
struct Sky_std140_0
{
    @align(16) position_0 : vec3<f32>,
    @align(4) exposure_0 : f32,
    @align(16) sun_0 : vec3<f32>,
    @align(4) sunCos_0 : f32,
    @align(16) forward_0 : vec3<f32>,
    @align(4) tanX_0 : f32,
    @align(16) right_0 : vec3<f32>,
    @align(4) tanY_0 : f32,
    @align(16) up_0 : vec3<f32>,
    @align(4) sunSolidAngle_0 : f32,
    @align(16) size_0 : vec2<f32>,
    @align(8) steps_0 : f32,
    @align(4) bottomRadius_0 : f32,
    @align(16) weights_0 : array<vec4<f32>, i32(8)>,
    @align(16) aerialStart_0 : f32,
    @align(4) aerialEnd_0 : f32,
    @align(8) moonLight_0 : f32,
    @align(16) moon_0 : vec3<f32>,
    @align(4) moonSize_0 : f32,
    @align(16) moonX_0 : vec3<f32>,
    @align(4) moonScale_0 : f32,
    @align(16) moonZ_0 : vec3<f32>,
    @align(4) earthshine_0 : f32,
    @align(16) moonSun_0 : vec3<f32>,
    @align(4) cityLight_0 : f32,
    @align(16) shape_0 : vec3<f32>,
    @align(4) starPixel_0 : f32,
    @align(16) starCore_0 : f32,
    @align(4) starWing_0 : f32,
    @align(8) starWingShare_0 : f32,
    @align(4) starBackgroundLevel_0 : f32,
    @align(16) faintStars_0 : vec3<f32>,
    @align(16) shift_0 : vec2<f32>,
};

@binding(0) @group(2) var<uniform> sky_0 : Sky_std140_0;
struct Atmosphere_std140_0
{
    @align(16) rayleighScattering_0 : vec4<f32>,
    @align(16) mieScattering_0 : vec4<f32>,
    @align(16) mieExtinction_0 : vec4<f32>,
    @align(16) ozoneAbsorption_0 : vec4<f32>,
    @align(16) solarIrradiance_0 : vec4<f32>,
    @align(16) bottomRadius_1 : f32,
    @align(4) topRadius_0 : f32,
    @align(8) rayleighScaleHeight_0 : f32,
    @align(4) mieScaleHeight_0 : f32,
    @align(16) miePhaseG_0 : f32,
    @align(4) groundAlbedo_0 : f32,
    @align(8) pad0_0 : f32,
    @align(4) pad1_0 : f32,
};

@binding(0) @group(0) var<uniform> atmosphere_0 : Atmosphere_std140_0;
@binding(1) @group(1) var transmittanceTable_0 : texture_2d<f32>;

@binding(2) @group(1) var tableSampler_0 : sampler;

@binding(3) @group(1) var multipleScatteringTable_0 : texture_2d<f32>;

struct SkyFrame_0
{
     up_1 : vec3<f32>,
     toward_0 : vec3<f32>,
     side_0 : vec3<f32>,
};

fn frameToward_0( light_0 : vec3<f32>) -> SkyFrame_0
{
    var up_2 : vec3<f32> = normalize(sky_0.position_0);
    var toward_1 : vec3<f32> = light_0 - up_2 * vec3<f32>(dot(light_0, up_2));
    var toward_2 : vec3<f32>;
    if(((dot(toward_1, toward_1)) < 1.00000001335143196e-10f))
    {
        if(((abs(up_2.x)) > 0.89999997615814209f))
        {
            toward_2 = vec3<f32>(0.0f, 1.0f, 0.0f);
        }
        else
        {
            toward_2 = vec3<f32>(1.0f, 0.0f, 0.0f);
        }
        toward_2 = cross(up_2, toward_2);
    }
    else
    {
        toward_2 = toward_1;
    }
    var toward_3 : vec3<f32> = normalize(toward_2);
    var f_0 : SkyFrame_0;
    f_0.up_1 = up_2;
    f_0.toward_0 = toward_3;
    f_0.side_0 = cross(up_2, toward_3);
    return f_0;
}

fn skyFrame_0() -> SkyFrame_0
{
    return frameToward_0(sky_0.sun_0);
}

fn texelToUnit_0( u_0 : f32,  size_1 : f32) -> f32
{
    return (u_0 - 0.5f / size_1) / (1.0f - 1.0f / size_1);
}

fn skyViewAngles_0( unit_0 : vec2<f32>,  r_0 : f32,  bottom_0 : f32) -> vec2<f32>
{
    var beta_0 : f32 = acos(sqrt(max(0.0f, r_0 * r_0 - bottom_0 * bottom_0)) / r_0);
    var horizon_0 : f32 = 3.1415927410125732f - beta_0;
    var _S1 : f32 = unit_0.y;
    var zenith_0 : f32;
    if((_S1 < 0.5f))
    {
        var c_0 : f32 = 1.0f - _S1 * 2.0f;
        zenith_0 = horizon_0 * (1.0f - c_0 * c_0);
    }
    else
    {
        var c_1 : f32 = _S1 * 2.0f - 1.0f;
        zenith_0 = horizon_0 + beta_0 * c_1 * c_1;
    }
    var _S2 : f32 = unit_0.x;
    return vec2<f32>(zenith_0, 1.0f - 2.0f * (_S2 * _S2));
}

fn tableDirection_0( unit_1 : vec2<f32>,  r_1 : f32,  f_1 : SkyFrame_0) -> vec3<f32>
{
    var angles_0 : vec2<f32> = skyViewAngles_0(unit_1, r_1, atmosphere_0.bottomRadius_1);
    var _S3 : f32 = angles_0.x;
    var cosAzimuth_0 : f32 = angles_0.y;
    return f_1.up_1 * vec3<f32>(cos(_S3)) + (f_1.toward_0 * vec3<f32>(cosAzimuth_0) + f_1.side_0 * vec3<f32>(sqrt(max(0.0f, 1.0f - cosAzimuth_0 * cosAzimuth_0)))) * vec3<f32>(sin(_S3));
}

fn hitsGround_0( r_2 : f32,  mu_0 : f32) -> bool
{
    var bottom_1 : f32 = atmosphere_0.bottomRadius_1;
    var _S4 : bool;
    if((mu_0 < 0.0f))
    {
        _S4 = ((r_2 * r_2 * (mu_0 * mu_0 - 1.0f) + bottom_1 * bottom_1) >= 0.0f);
    }
    else
    {
        _S4 = false;
    }
    return _S4;
}

fn sphereDistance_0( r_3 : f32,  mu_1 : f32,  radius_0 : f32,  near_0 : bool) -> f32
{
    var disc_0 : f32 = r_3 * r_3 * (mu_1 * mu_1 - 1.0f) + radius_0 * radius_0;
    if((disc_0 < 0.0f))
    {
        return -1.0f;
    }
    var s_0 : f32 = sqrt(disc_0);
    var t_0 : f32;
    if(near_0)
    {
        t_0 = - r_3 * mu_1 - s_0;
    }
    else
    {
        t_0 = - r_3 * mu_1 + s_0;
    }
    return t_0;
}

fn rayleighPhase_0( mu_2 : f32) -> f32
{
    return 0.059683103114366531f * (1.0f + mu_2 * mu_2);
}

fn miePhase_0( mu_3 : f32) -> f32
{
    var _S5 : f32 = atmosphere_0.miePhaseG_0 * atmosphere_0.miePhaseG_0;
    return 0.11936620622873306f * (1.0f - _S5) / (2.0f + _S5) * (1.0f + mu_3 * mu_3) / pow(1.0f + _S5 - 2.0f * atmosphere_0.miePhaseG_0 * mu_3, 1.5f);
}

struct Medium_0
{
     scattering_0 : vec4<f32>,
     extinction_0 : vec4<f32>,
     rayleigh_0 : vec4<f32>,
     mie_0 : vec4<f32>,
};

fn medium_0( h_0 : f32) -> Medium_0
{
    var a_0 : Atmosphere_std140_0 = atmosphere_0;
    var _S6 : f32 = - h_0;
    var rayleighDensity_0 : f32 = exp(_S6 / atmosphere_0.rayleighScaleHeight_0);
    var mieDensity_0 : f32 = exp(_S6 / atmosphere_0.mieScaleHeight_0);
    var ozoneDensity_0 : f32;
    if((h_0 < 25.0f))
    {
        ozoneDensity_0 = clamp(h_0 / 15.0f - 0.66666668653488159f, 0.0f, 1.0f);
    }
    else
    {
        ozoneDensity_0 = clamp(_S6 / 15.0f + 2.6666667461395264f, 0.0f, 1.0f);
    }
    var m_0 : Medium_0;
    var _S7 : vec4<f32> = a_0.rayleighScattering_0 * vec4<f32>(rayleighDensity_0);
    m_0.rayleigh_0 = _S7;
    var _S8 : vec4<f32> = vec4<f32>(mieDensity_0);
    var _S9 : vec4<f32> = a_0.mieScattering_0 * _S8;
    m_0.mie_0 = _S9;
    m_0.scattering_0 = _S7 + _S9;
    m_0.extinction_0 = _S7 + a_0.mieExtinction_0 * _S8 + a_0.ozoneAbsorption_0 * vec4<f32>(ozoneDensity_0);
    return m_0;
}

fn unitToTexel_0( x_0 : f32,  size_2 : f32) -> f32
{
    return 0.5f / size_2 + x_0 * (1.0f - 1.0f / size_2);
}

fn transmittanceUv_0( r_4 : f32,  mu_4 : f32) -> vec2<f32>
{
    var _S10 : f32 = atmosphere_0.topRadius_0;
    var _S11 : f32 = atmosphere_0.bottomRadius_1;
    var _S12 : f32 = _S11 * _S11;
    var h_1 : f32 = sqrt(_S10 * _S10 - _S12);
    var rho_0 : f32 = sqrt(max(0.0f, r_4 * r_4 - _S12));
    var dMin_0 : f32 = atmosphere_0.topRadius_0 - r_4;
    return vec2<f32>(unitToTexel_0((max(0.0f, sphereDistance_0(r_4, mu_4, atmosphere_0.topRadius_0, false)) - dMin_0) / (rho_0 + h_1 - dMin_0), 256.0f), unitToTexel_0(rho_0 / h_1, 64.0f));
}

fn transmittanceToTop_0( r_5 : f32,  mu_5 : f32) -> vec4<f32>
{
    return (textureSampleLevel((transmittanceTable_0), (tableSampler_0), (transmittanceUv_0(r_5, mu_5)), (0.0f)));
}

fn sunTransmittance_0( r_6 : f32,  muSun_0 : f32) -> vec4<f32>
{
    if(hitsGround_0(r_6, muSun_0))
    {
        return vec4<f32>(0.0f);
    }
    return transmittanceToTop_0(r_6, muSun_0);
}

fn multipleScattering_0( r_7 : f32,  muSun_1 : f32) -> vec4<f32>
{
    return (textureSampleLevel((multipleScatteringTable_0), (tableSampler_0), (vec2<f32>(unitToTexel_0(muSun_1 * 0.5f + 0.5f, 32.0f), unitToTexel_0(clamp((r_7 - atmosphere_0.bottomRadius_1) / (atmosphere_0.topRadius_0 - atmosphere_0.bottomRadius_1), 0.0f, 1.0f), 32.0f))), (0.0f)));
}

struct Scattered_0
{
     radiance_0 : vec4<f32>,
     transmittance_0 : vec4<f32>,
     transfer_0 : vec4<f32>,
};

fn march_0( position_1 : vec3<f32>,  direction_0 : vec3<f32>,  sun_1 : vec3<f32>,  maxLength_0 : f32,  steps_1 : i32,  uniformPhase_0 : bool) -> Scattered_0
{
    var a_1 : Atmosphere_std140_0 = atmosphere_0;
    var out_0 : Scattered_0;
    var _S13 : vec4<f32> = vec4<f32>(0.0f);
    out_0.radiance_0 = _S13;
    out_0.transfer_0 = _S13;
    out_0.transmittance_0 = vec4<f32>(1.0f);
    var r_8 : f32 = length(position_1);
    var mu_6 : f32 = dot(position_1, direction_0) / r_8;
    var ground_0 : bool = hitsGround_0(r_8, mu_6);
    var end_0 : f32;
    if(ground_0)
    {
        end_0 = sphereDistance_0(r_8, mu_6, a_1.bottomRadius_1, true);
    }
    else
    {
        end_0 = sphereDistance_0(r_8, mu_6, a_1.topRadius_0, false);
    }
    var start_0 : f32;
    var _S14 : bool;
    if((r_8 > (a_1.topRadius_0)))
    {
        var enter_0 : f32 = sphereDistance_0(r_8, mu_6, a_1.topRadius_0, true);
        if((enter_0 < 0.0f))
        {
            _S14 = true;
        }
        else
        {
            _S14 = (end_0 < 0.0f);
        }
        if(_S14)
        {
            return out_0;
        }
        start_0 = enter_0;
    }
    else
    {
        start_0 = 0.0f;
    }
    var _S15 : f32 = min(end_0, maxLength_0);
    if((_S15 <= start_0))
    {
        return out_0;
    }
    var nu_0 : f32 = dot(direction_0, sun_1);
    if(uniformPhase_0)
    {
        end_0 = 0.07957746833562851f;
    }
    else
    {
        end_0 = rayleighPhase_0(nu_0);
    }
    var _S16 : f32;
    if(uniformPhase_0)
    {
        _S16 = 0.07957746833562851f;
    }
    else
    {
        _S16 = miePhase_0(nu_0);
    }
    var _S17 : i32 = min(max(steps_1, i32(0)), i32(1024));
    var _S18 : f32 = (_S15 - start_0) / f32(_S17);
    var i_0 : i32 = i32(0);
    loop
    {
        if((i_0 < i32(1024)))
        {
        }
        else
        {
            break;
        }
        if((i_0 >= _S17))
        {
            break;
        }
        var p_0 : vec3<f32> = position_1 + direction_0 * vec3<f32>((start_0 + (f32(i_0) + 0.5f) * _S18));
        var rp_0 : f32 = length(p_0);
        var muSun_2 : f32 = dot(p_0, sun_1) / rp_0;
        var m_1 : Medium_0 = medium_0(rp_0 - a_1.bottomRadius_1);
        var scattered_0 : vec4<f32> = (m_1.rayleigh_0 * vec4<f32>(end_0) + m_1.mie_0 * vec4<f32>(_S16)) * sunTransmittance_0(rp_0, muSun_2);
        var scattered_1 : vec4<f32>;
        if(!uniformPhase_0)
        {
            scattered_1 = scattered_0 + m_1.scattering_0 * multipleScattering_0(rp_0, muSun_2);
        }
        else
        {
            scattered_1 = scattered_0;
        }
        var segment_0 : vec4<f32> = exp((vec4<f32>(0) - m_1.extinction_0) * vec4<f32>(_S18));
        var integral_0 : vec4<f32> = (vec4<f32>(1.0f) - segment_0) / max(m_1.extinction_0, vec4<f32>(9.99999971718068537e-10f));
        out_0.radiance_0 = out_0.radiance_0 + out_0.transmittance_0 * scattered_1 * integral_0;
        out_0.transfer_0 = out_0.transfer_0 + out_0.transmittance_0 * m_1.scattering_0 * integral_0;
        out_0.transmittance_0 = out_0.transmittance_0 * segment_0;
        i_0 = i_0 + i32(1);
    }
    if(ground_0)
    {
        _S14 = (_S15 < maxLength_0);
    }
    else
    {
        _S14 = false;
    }
    if(_S14)
    {
        var p_1 : vec3<f32> = position_1 + direction_0 * vec3<f32>(_S15);
        var muSun_3 : f32 = dot(normalize(p_1), sun_1);
        out_0.radiance_0 = out_0.radiance_0 + out_0.transmittance_0 * vec4<f32>(a_1.groundAlbedo_0) / vec4<f32>(3.1415927410125732f) * vec4<f32>(max(muSun_3, 0.0f)) * sunTransmittance_0(length(p_1), muSun_3);
    }
    return out_0;
}

fn toRgb_0( spectral_0 : vec4<f32>,  group_0 : u32) -> vec3<f32>
{
    var base_0 : u32 = group_0 * u32(4);
    return vec3<f32>(spectral_0.x) * sky_0.weights_0[base_0].xyz + vec3<f32>(spectral_0.y) * sky_0.weights_0[base_0 + u32(1)].xyz + vec3<f32>(spectral_0.z) * sky_0.weights_0[base_0 + u32(2)].xyz + vec3<f32>(spectral_0.w) * sky_0.weights_0[base_0 + u32(3)].xyz;
}

fn luminanceShare_0( t_1 : vec4<f32>,  group_1 : u32) -> f32
{
    const y_0 : vec3<f32> = vec3<f32>(0.2125999927520752f, 0.71520000696182251f, 0.072200000286102295f);
    var b_0 : u32 = u32(0);
    var total_0 : f32 = 0.0f;
    loop
    {
        if((b_0 < u32(8)))
        {
        }
        else
        {
            break;
        }
        var total_1 : f32 = total_0 + dot(sky_0.weights_0[b_0].xyz, y_0);
        b_0 = b_0 + u32(1);
        total_0 = total_1;
    }
    var base_1 : u32 = group_1 * u32(4);
    return (t_1.x * dot(sky_0.weights_0[base_1].xyz, y_0) + t_1.y * dot(sky_0.weights_0[base_1 + u32(1)].xyz, y_0) + t_1.z * dot(sky_0.weights_0[base_1 + u32(2)].xyz, y_0) + t_1.w * dot(sky_0.weights_0[base_1 + u32(3)].xyz, y_0)) / total_0;
}

fn sphereSpan_0( r_9 : f32,  mu_7 : f32,  radius_1 : f32,  a_2 : f32,  b_1 : f32) -> f32
{
    var disc_1 : f32 = r_9 * r_9 * (mu_7 * mu_7 - 1.0f) + radius_1 * radius_1;
    var _S19 : bool;
    if((disc_1 <= 0.0f))
    {
        _S19 = true;
    }
    else
    {
        _S19 = (b_1 <= a_2);
    }
    if(_S19)
    {
        return 0.0f;
    }
    var s_1 : f32 = sqrt(disc_1);
    var _S20 : f32 = - r_9 * mu_7;
    return max(min(_S20 + s_1, b_1) - max(_S20 - s_1, a_2), 0.0f);
}

fn cityGlow_0( height_0 : f32,  mu_8 : f32,  ground_1 : bool) -> vec3<f32>
{
    if(((sky_0.cityLight_0) <= 0.0f))
    {
        return vec3<f32>(0.0f);
    }
    if(ground_1)
    {
        return vec3<f32>(1.25f, 0.94999998807907104f, 0.62000000476837158f) * vec3<f32>((sky_0.cityLight_0 * 0.5f));
    }
    var _S21 : f32 = - max(height_0, 0.0f);
    return vec3<f32>(1.25f, 0.94999998807907104f, 0.62000000476837158f) * vec3<f32>((sky_0.cityLight_0 * 0.10000000149011612f * (1.0f + 2.0f * pow(1.0f - clamp(mu_8, 0.0f, 1.0f), 3.0f)) * (0.60000002384185791f * exp(_S21 / 1.5f) + 0.40000000596046448f * exp(_S21 / 8.0f)) * 0.5f));
}

fn nightGlow_0( r_10 : f32,  mu_9 : f32,  ground_2 : bool,  toSpace_0 : f32) -> vec3<f32>
{
    var bottom_2 : f32 = atmosphere_0.bottomRadius_1;
    var end_1 : f32;
    if(ground_2)
    {
        end_1 = sphereDistance_0(r_10, mu_9, bottom_2, true);
    }
    else
    {
        end_1 = 1.0e+09f;
    }
    var lowest_0 : f32 = clamp(- r_10 * mu_9, 0.0f, end_1);
    var r1_0 : f32 = bottom_2 + 87.0f;
    var r2_0 : f32 = bottom_2 + 97.0f;
    var far_0 : f32 = sphereSpan_0(r_10, mu_9, r2_0, lowest_0, end_1) - sphereSpan_0(r_10, mu_9, r1_0, lowest_0, end_1);
    var _S22 : f32 = (sphereSpan_0(r_10, mu_9, r2_0, 0.0f, lowest_0) - sphereSpan_0(r_10, mu_9, r1_0, 0.0f, lowest_0)) * 0.5f;
    if(ground_2)
    {
        end_1 = 0.5f;
    }
    else
    {
        end_1 = toSpace_0;
    }
    return vec3<f32>(0.85500001907348633f, 1.0690000057220459f, 0.74800002574920654f) * vec3<f32>(1.4000000192027073e-05f) * vec3<f32>((_S22 + far_0 * end_1)) + sky_0.faintStars_0 * vec3<f32>(toSpace_0) + cityGlow_0(r_10 - bottom_2, mu_9, ground_2);
}

struct pixelOutput_0
{
    @location(0) output_0 : vec4<f32>,
};

struct pixelInput_0
{
    @interpolate(flat) @location(0) group_2 : u32,
};

@fragment
fn skyViewFragment( _S23 : pixelInput_0, @builtin(position) position_2 : vec4<f32>) -> pixelOutput_0
{
    var r_11 : f32 = length(sky_0.position_0);
    var f_2 : SkyFrame_0 = skyFrame_0();
    var _S24 : vec4<f32> = vec4<f32>(0.0f);
    var _S25 : f32 = position_2.y;
    var spectral_1 : vec4<f32>;
    if((_S25 >= 109.0f))
    {
        if(((sky_0.moonLight_0) <= 0.0f))
        {
            var _S26 : pixelOutput_0 = pixelOutput_0( _S24 );
            return _S26;
        }
        spectral_1 = march_0(sky_0.position_0, tableDirection_0(vec2<f32>(texelToUnit_0(position_2.x / 192.0f, 192.0f), texelToUnit_0((_S25 - 109.0f) / 108.0f, 108.0f)), r_11, frameToward_0(sky_0.moon_0)), sky_0.moon_0, 1.0e+09f, i32(30), false).radiance_0 * atmosphere_0.solarIrradiance_0 * vec4<f32>(sky_0.moonLight_0);
    }
    else
    {
        if((_S25 >= 108.0f))
        {
            var _S27 : f32 = position_2.x;
            if((_S27 >= 1.0f))
            {
                var _S28 : bool;
                if((_S27 < 2.0f))
                {
                    _S28 = ((sky_0.moonSize_0) > 0.0f);
                }
                else
                {
                    _S28 = false;
                }
                if(_S28)
                {
                    var _S29 : pixelOutput_0 = pixelOutput_0( vec4<f32>(toRgb_0(atmosphere_0.solarIrradiance_0 * sunTransmittance_0(r_11, dot(f_2.up_1, sky_0.moon_0)), _S23.group_2) * vec3<f32>(9.9999997473787516e-06f), 0.0f) );
                    return _S29;
                }
                var _S30 : pixelOutput_0 = pixelOutput_0( _S24 );
                return _S30;
            }
            if(((sky_0.sunCos_0) <= 1.0f))
            {
                spectral_1 = atmosphere_0.solarIrradiance_0 / vec4<f32>(sky_0.sunSolidAngle_0) * sunTransmittance_0(r_11, dot(f_2.up_1, sky_0.sun_0));
            }
            else
            {
                spectral_1 = _S24;
            }
        }
        else
        {
            var direction_1 : vec3<f32> = tableDirection_0(vec2<f32>(texelToUnit_0(position_2.x / 192.0f, 192.0f), texelToUnit_0(_S25 / 108.0f, 108.0f)), r_11, f_2);
            var s_2 : Scattered_0 = march_0(sky_0.position_0, direction_1, sky_0.sun_0, 1.0e+09f, i32(30), false);
            var spectral_2 : vec4<f32> = s_2.radiance_0 * atmosphere_0.solarIrradiance_0;
            var mu_10 : f32 = dot(sky_0.position_0, direction_1) / r_11;
            var ground_3 : bool = hitsGround_0(r_11, mu_10);
            var toSpace_1 : f32;
            if(!ground_3)
            {
                toSpace_1 = luminanceShare_0(s_2.transmittance_0, _S23.group_2);
            }
            else
            {
                toSpace_1 = 0.0f;
            }
            var _S31 : pixelOutput_0 = pixelOutput_0( vec4<f32>(min((toRgb_0(spectral_2, _S23.group_2) + nightGlow_0(r_11, mu_10, ground_3, toSpace_1)) * vec3<f32>(sky_0.exposure_0), vec3<f32>(30000.0f)), toSpace_1) );
            return _S31;
        }
    }
    var _S32 : pixelOutput_0 = pixelOutput_0( vec4<f32>(min(toRgb_0(spectral_1, _S23.group_2) * vec3<f32>(sky_0.exposure_0), vec3<f32>(30000.0f)), 0.0f) );
    return _S32;
}

