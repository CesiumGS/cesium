// Generated from src/vector/strokes.slang by slangc 2026.22
// (scripts/slangBuild.mjs). Do not edit: change the .slang and regenerate.
struct _MatrixStorage_float4x4_ColMajorstd430_0
{
    @align(16) data_0 : array<vec4<f32>, i32(4)>,
};

struct DrawItem_std430_0
{
    @align(16) relModel_0 : _MatrixStorage_float4x4_ColMajorstd430_0,
    @align(16) drawn_0 : vec4<f32>,
    @align(16) record_0 : u32,
    @align(4) feature_0 : u32,
    @align(8) instance_0 : u32,
    @align(4) tint_0 : u32,
};

@binding(1) @group(1) var<storage, read> drawItems_0 : array<DrawItem_std430_0>;

struct DrawRecord_std430_0
{
    @align(16) center_0 : vec3<f32>,
    @align(4) radius_0 : f32,
    @align(16) color_0 : vec4<f32>,
    @align(16) transform_0 : u32,
    @align(4) flags_0 : u32,
    @align(8) materialIndex_0 : u32,
    @align(4) indexCount_0 : u32,
    @align(16) firstIndex_0 : u32,
    @align(4) featureId_0 : u32,
    @align(8) batch_0 : u32,
    @align(4) positionOffset_0 : u32,
    @align(16) normalOffset_0 : u32,
    @align(4) uvOffset_0 : u32,
    @align(8) colorOffset_0 : u32,
    @align(4) tangentOffset_0 : u32,
    @align(16) textureSet_0 : u32,
    @align(4) imagerySlice_0 : u32,
    @align(8) featureIdOffset_0 : u32,
    @align(4) viewMask_0 : u32,
    @align(16) clipBlock_0 : u32,
    @align(4) placeholderMask_0 : u32,
    @align(8) terrainClip_0 : u32,
    @align(4) instanceFirst_0 : u32,
    @align(16) instanceCount_0 : u32,
    @align(4) instanceStreams_0 : u32,
    @align(8) instanceStride_0 : u32,
    @align(4) lightsSlice_0 : u32,
    @align(16) attributes_0 : u32,
    @align(4) instanceDirectory_0 : u32,
    @align(8) billboardSize_0 : f32,
    @align(4) billboardDepthTest_0 : f32,
    @align(16) placement_0 : u32,
    @align(4) skirtStart_0 : u32,
    @align(8) casterMask_0 : u32,
    @align(4) debug_0 : u32,
    @align(16) transition_0 : f32,
    @align(4) imageryFrom_0 : u32,
    @align(8) imageryFade_0 : f32,
    @align(4) skirtDepth_0 : f32,
};

@binding(0) @group(1) var<storage, read> records_0 : array<DrawRecord_std430_0>;

@binding(2) @group(1) var<storage, read> vertices_0 : array<f32>;

struct StrokeCull_std140_0
{
    @align(16) anchors_0 : u32,
    @align(4) list_0 : u32,
    @align(8) capacity_0 : u32,
    @align(4) record_1 : u32,
    @align(16) counter_0 : u32,
    @align(4) batch_1 : u32,
    @align(8) splat_0 : u32,
    @align(4) margin_0 : f32,
    @align(16) tiny_0 : f32,
    @align(4) streams_0 : u32,
    @align(8) stride_0 : u32,
    @align(4) pad_0 : u32,
};

@binding(0) @group(2) var<uniform> strokeCull_0 : StrokeCull_std140_0;
struct _MatrixStorage_float4x4_ColMajorstd140_0
{
    @align(16) data_1 : array<vec4<f32>, i32(4)>,
};

struct AnchorEye_std140_0
{
    @align(16) eyeHi_0 : vec4<f32>,
    @align(16) eyeLo_0 : vec4<f32>,
    @align(16) axes_0 : array<vec4<f32>, i32(3)>,
};

struct _Array_std140_AnchorEye32_0
{
    @align(16) data_2 : array<AnchorEye_std140_0, i32(32)>,
};

struct View_std140_0
{
    @align(16) viewProj_0 : _MatrixStorage_float4x4_ColMajorstd140_0,
    @align(16) viewRotation_0 : _MatrixStorage_float4x4_ColMajorstd140_0,
    @align(16) cameraHi_0 : vec3<f32>,
    @align(4) near_0 : f32,
    @align(16) cameraLo_0 : vec3<f32>,
    @align(4) aspect_0 : f32,
    @align(16) planes_0 : array<vec4<f32>, i32(5)>,
    @align(16) sunDirection_0 : vec4<f32>,
    @align(16) viewport_0 : vec4<f32>,
    @align(16) iblFrame_0 : array<vec4<f32>, i32(3)>,
    @align(16) sunIlluminance_0 : f32,
    @align(4) diffuseIbl_0 : f32,
    @align(8) specularIbl_0 : f32,
    @align(4) specularMaxLod_0 : f32,
    @align(16) viewBit_0 : u32,
    @align(4) exposure_0 : f32,
    @align(8) aerialStart_0 : f32,
    @align(4) aerialEnd_0 : f32,
    @align(16) sunLight_0 : vec4<f32>,
    @align(16) bodyRadii_0 : vec4<f32>,
    @align(16) moonLight_0 : vec4<f32>,
    @align(16) time_0 : vec4<f32>,
    @align(16) transition_1 : vec4<f32>,
    @align(16) lensRays_0 : vec4<f32>,
    @align(16) lensOrigins_0 : vec4<f32>,
    @align(16) depthMap_0 : vec4<f32>,
    @align(16) anchors_1 : _Array_std140_AnchorEye32_0,
};

@binding(0) @group(0) var<uniform> view_0 : View_std140_0;
struct StrokeStyle_std140_0
{
    @align(16) color_1 : vec4<f32>,
    @align(16) width_0 : f32,
    @align(4) miterLimit_0 : f32,
    @align(8) join_0 : u32,
    @align(4) cap_0 : u32,
    @align(16) unit_0 : u32,
    @align(4) pad0_0 : f32,
    @align(8) pad1_0 : f32,
    @align(4) pad2_0 : f32,
};

@binding(0) @group(3) var<uniform> style_0 : StrokeStyle_std140_0;
@binding(1) @group(2) var sceneDepth_0 : texture_multisampled_2d<f32>;

@binding(1) @group(0) var layer_0 : texture_multisampled_2d<f32>;

fn vertexWords_0() -> u32
{
    var _S1 : vec2<u32> = vec2<u32>(arrayLength(&vertices_0), 4);
    return _S1.x;
}

fn vertexWord_0( at_0 : u32) -> f32
{
    return vertices_0[min(at_0, vertexWords_0() - u32(1))];
}

struct StrokeVertex_0
{
    @builtin(position) position_0 : vec4<f32>,
    @location(0) edge_0 : vec2<f32>,
    @interpolate(flat) @location(1) fade_0 : f32,
    @interpolate(flat) @location(2) feature_1 : u32,
};

fn hidden_0() -> StrokeVertex_0
{
    var o_0 : StrokeVertex_0;
    o_0.position_0 = vec4<f32>(2.0f, 2.0f, 2.0f, 1.0f);
    o_0.edge_0 = vec2<f32>(0.0f);
    o_0.fade_0 = 0.0f;
    o_0.feature_1 = u32(0);
    return o_0;
}

fn nearW_0() -> f32
{
    return max(view_0.near_0, 0.0010000000474974513f);
}

fn clipToNear_0( v_0 : vec3<f32>,  other_0 : vec3<f32>) -> vec3<f32>
{
    var wv_0 : f32 = (((vec4<f32>(v_0, 1.0f)) * (mat4x4<f32>(view_0.viewProj_0.data_1[i32(0)][i32(0)], view_0.viewProj_0.data_1[i32(1)][i32(0)], view_0.viewProj_0.data_1[i32(2)][i32(0)], view_0.viewProj_0.data_1[i32(3)][i32(0)], view_0.viewProj_0.data_1[i32(0)][i32(1)], view_0.viewProj_0.data_1[i32(1)][i32(1)], view_0.viewProj_0.data_1[i32(2)][i32(1)], view_0.viewProj_0.data_1[i32(3)][i32(1)], view_0.viewProj_0.data_1[i32(0)][i32(2)], view_0.viewProj_0.data_1[i32(1)][i32(2)], view_0.viewProj_0.data_1[i32(2)][i32(2)], view_0.viewProj_0.data_1[i32(3)][i32(2)], view_0.viewProj_0.data_1[i32(0)][i32(3)], view_0.viewProj_0.data_1[i32(1)][i32(3)], view_0.viewProj_0.data_1[i32(2)][i32(3)], view_0.viewProj_0.data_1[i32(3)][i32(3)])))).w;
    var wo_0 : f32 = (((vec4<f32>(other_0, 1.0f)) * (mat4x4<f32>(view_0.viewProj_0.data_1[i32(0)][i32(0)], view_0.viewProj_0.data_1[i32(1)][i32(0)], view_0.viewProj_0.data_1[i32(2)][i32(0)], view_0.viewProj_0.data_1[i32(3)][i32(0)], view_0.viewProj_0.data_1[i32(0)][i32(1)], view_0.viewProj_0.data_1[i32(1)][i32(1)], view_0.viewProj_0.data_1[i32(2)][i32(1)], view_0.viewProj_0.data_1[i32(3)][i32(1)], view_0.viewProj_0.data_1[i32(0)][i32(2)], view_0.viewProj_0.data_1[i32(1)][i32(2)], view_0.viewProj_0.data_1[i32(2)][i32(2)], view_0.viewProj_0.data_1[i32(3)][i32(2)], view_0.viewProj_0.data_1[i32(0)][i32(3)], view_0.viewProj_0.data_1[i32(1)][i32(3)], view_0.viewProj_0.data_1[i32(2)][i32(3)], view_0.viewProj_0.data_1[i32(3)][i32(3)])))).w;
    var lim_0 : f32 = nearW_0();
    var _S2 : bool;
    if((wv_0 > lim_0))
    {
        _S2 = true;
    }
    else
    {
        _S2 = (wo_0 <= lim_0);
    }
    if(_S2)
    {
        return v_0;
    }
    return mix(v_0, other_0, vec3<f32>(clamp((lim_0 - wv_0) / (wo_0 - wv_0), 0.0f, 1.0f)));
}

struct Screen_0
{
     pixel_0 : vec2<f32>,
     hw_0 : f32,
     fade_1 : f32,
     depth_0 : f32,
     w_0 : f32,
     ok_0 : bool,
};

fn project_0( c_0 : vec3<f32>) -> Screen_0
{
    var clip_0 : vec4<f32> = (((vec4<f32>(c_0, 1.0f)) * (mat4x4<f32>(view_0.viewProj_0.data_1[i32(0)][i32(0)], view_0.viewProj_0.data_1[i32(1)][i32(0)], view_0.viewProj_0.data_1[i32(2)][i32(0)], view_0.viewProj_0.data_1[i32(3)][i32(0)], view_0.viewProj_0.data_1[i32(0)][i32(1)], view_0.viewProj_0.data_1[i32(1)][i32(1)], view_0.viewProj_0.data_1[i32(2)][i32(1)], view_0.viewProj_0.data_1[i32(3)][i32(1)], view_0.viewProj_0.data_1[i32(0)][i32(2)], view_0.viewProj_0.data_1[i32(1)][i32(2)], view_0.viewProj_0.data_1[i32(2)][i32(2)], view_0.viewProj_0.data_1[i32(3)][i32(2)], view_0.viewProj_0.data_1[i32(0)][i32(3)], view_0.viewProj_0.data_1[i32(1)][i32(3)], view_0.viewProj_0.data_1[i32(2)][i32(3)], view_0.viewProj_0.data_1[i32(3)][i32(3)]))));
    var s_0 : Screen_0;
    var _S3 : f32 = clip_0.w;
    var _S4 : f32 = nearW_0();
    s_0.ok_0 = (_S3 > _S4);
    var _S5 : f32 = max(_S3, _S4);
    s_0.pixel_0 = clip_0.xy / vec2<f32>(_S5) * (view_0.viewport_0.xy * vec2<f32>(0.5f));
    s_0.depth_0 = clip_0.z / _S5;
    s_0.w_0 = _S5;
    var _S6 : f32 = style_0.width_0;
    var px_0 : f32;
    if((style_0.unit_0) == u32(1))
    {
        px_0 = style_0.width_0 * 0.5f * view_0.viewport_0.y / max(view_0.lensRays_0.y * _S5, 9.99999997475242708e-07f);
    }
    else
    {
        px_0 = _S6;
    }
    s_0.hw_0 = max(px_0, 1.0f) * 0.5f;
    s_0.fade_1 = min(px_0, 1.0f);
    return s_0;
}

fn norm2_0( d_0 : vec2<f32>) -> vec2<f32>
{
    var l_0 : f32 = length(d_0);
    var _S7 : vec2<f32>;
    if((l_0 > 0.0f))
    {
        _S7 = d_0 / vec2<f32>(l_0);
    }
    else
    {
        _S7 = vec2<f32>(1.0f, 0.0f);
    }
    return _S7;
}

fn cross2_0( a_0 : vec2<f32>,  b_0 : vec2<f32>) -> f32
{
    return a_0.x * b_0.y - a_0.y * b_0.x;
}

fn turnBetween_0( d0_0 : vec2<f32>,  d1_0 : vec2<f32>) -> f32
{
    return atan2(abs(cross2_0(d0_0, d1_0)), dot(d0_0, d1_0));
}

fn innerReach_0( hw_1 : f32,  turn_0 : f32) -> f32
{
    return hw_1 * tan(min(abs(turn_0), 3.1414928436279297f) * 0.5f);
}

fn leftOf_0( d_1 : vec2<f32>) -> vec2<f32>
{
    return vec2<f32>(- d_1.y, d_1.x);
}

struct BodyEnd_0
{
     left_0 : vec2<f32>,
     right_0 : vec2<f32>,
     joined_0 : bool,
     leftInner_0 : bool,
};

fn bodyEnd_0( v_1 : vec2<f32>,  hw_2 : f32,  d_2 : vec2<f32>,  hasOther_0 : bool,  other_1 : vec2<f32>,  reach_0 : f32,  atStart_0 : bool,  squareCap_0 : bool) -> BodyEnd_0
{
    var n_0 : vec2<f32> = leftOf_0(d_2);
    var wide_0 : f32 = hw_2 + 1.0f;
    var e_0 : BodyEnd_0;
    e_0.joined_0 = hasOther_0;
    e_0.leftInner_0 = false;
    var outward_0 : vec2<f32>;
    if(!hasOther_0)
    {
        var shift_0 : f32;
        if(squareCap_0)
        {
            shift_0 = wide_0;
        }
        else
        {
            shift_0 = 0.0f;
        }
        if(atStart_0)
        {
            outward_0 = d_2 * vec2<f32>(- shift_0);
        }
        else
        {
            outward_0 = d_2 * vec2<f32>(shift_0);
        }
        var _S8 : vec2<f32> = n_0 * vec2<f32>(wide_0);
        e_0.left_0 = v_1 + _S8 + outward_0;
        e_0.right_0 = v_1 - _S8 + outward_0;
        return e_0;
    }
    if(atStart_0)
    {
        outward_0 = norm2_0(v_1 - other_1);
    }
    else
    {
        outward_0 = norm2_0(other_1 - v_1);
    }
    var _S9 : i32;
    if(atStart_0)
    {
        _S9 = (i32(sign((cross2_0(outward_0, d_2)))));
    }
    else
    {
        _S9 = (i32(sign((cross2_0(d_2, outward_0)))));
    }
    var s_1 : f32 = f32(_S9);
    var cutAlong_0 : vec2<f32>;
    if(atStart_0)
    {
        cutAlong_0 = d_2 * vec2<f32>(reach_0);
    }
    else
    {
        cutAlong_0 = d_2 * vec2<f32>(- reach_0);
    }
    var _S10 : bool = (s_1 >= 0.0f);
    e_0.leftInner_0 = _S10;
    var _S11 : vec2<f32> = n_0 * vec2<f32>(wide_0);
    var _S12 : vec2<f32> = v_1 + _S11;
    var innerLeft_0 : vec2<f32> = _S12 + cutAlong_0;
    var _S13 : vec2<f32> = v_1 - _S11;
    var innerRight_0 : vec2<f32> = _S13 + cutAlong_0;
    if(_S10)
    {
        outward_0 = innerLeft_0;
    }
    else
    {
        outward_0 = _S12;
    }
    e_0.left_0 = outward_0;
    if(e_0.leftInner_0)
    {
        outward_0 = _S13;
    }
    else
    {
        outward_0 = innerRight_0;
    }
    e_0.right_0 = outward_0;
    return e_0;
}

struct Corner_0
{
     at_1 : vec2<f32>,
     edge_1 : vec2<f32>,
};

fn corner_0( at_2 : vec2<f32>,  dl_0 : f32,  dr_0 : f32) -> Corner_0
{
    var c_1 : Corner_0;
    c_1.at_1 = at_2;
    c_1.edge_1 = vec2<f32>(dl_0, dr_0);
    return c_1;
}

fn capPoint_0( v_2 : vec2<f32>,  hw_3 : f32,  outward_1 : vec2<f32>,  k_0 : u32) -> vec2<f32>
{
    var a_1 : f32 = 3.1415927410125732f * f32(k_0) / 6.0f;
    return v_2 + leftOf_0(outward_1) * vec2<f32>((hw_3 * cos(a_1))) + outward_1 * vec2<f32>((hw_3 * sin(a_1)));
}

fn joinPoint_0( v_3 : vec2<f32>,  hw_4 : f32,  d0_1 : vec2<f32>,  d1_1 : vec2<f32>,  kind_0 : u32,  k_1 : u32) -> vec2<f32>
{
    var s_2 : f32;
    if(((cross2_0(d0_1, d1_1)) >= 0.0f))
    {
        s_2 = 1.0f;
    }
    else
    {
        s_2 = -1.0f;
    }
    var _S14 : vec2<f32> = vec2<f32>(- s_2);
    var o0_0 : vec2<f32> = leftOf_0(d0_1) * _S14;
    var o1_0 : vec2<f32> = leftOf_0(d1_1) * _S14;
    var _S15 : vec2<f32> = vec2<f32>(hw_4);
    var c0_0 : vec2<f32> = v_3 + o0_0 * _S15;
    var c1_0 : vec2<f32> = v_3 + o1_0 * _S15;
    var t_0 : f32 = f32(k_1) / 6.0f;
    if(kind_0 == u32(2))
    {
        var a0_0 : f32 = atan2(o0_0.y, o0_0.x);
        var a1_0 : f32 = atan2(o1_0.y, o1_0.x);
        var a1_1 : f32;
        if(((a1_0 - a0_0) > 3.1415927410125732f))
        {
            a1_1 = a1_0 - 6.2831854820251465f;
        }
        else
        {
            a1_1 = a1_0;
        }
        if(((a1_1 - a0_0) < -3.1415927410125732f))
        {
            a1_1 = a1_1 + 6.2831854820251465f;
        }
        var a_2 : f32 = a0_0 + (a1_1 - a0_0) * t_0;
        return v_3 + vec2<f32>(cos(a_2), sin(a_2)) * _S15;
    }
    if(kind_0 == u32(0))
    {
        var m_0 : vec2<f32> = norm2_0(o0_0 + o1_0);
        var tip_0 : vec2<f32> = v_3 + m_0 * vec2<f32>((hw_4 / max(dot(m_0, o0_0), 9.9999997473787516e-05f)));
        var _S16 : vec2<f32>;
        if((t_0 <= 0.5f))
        {
            _S16 = mix(c0_0, tip_0, vec2<f32>((t_0 * 2.0f)));
        }
        else
        {
            _S16 = mix(tip_0, c1_0, vec2<f32>((t_0 * 2.0f - 1.0f)));
        }
        return _S16;
    }
    return mix(c0_0, c1_0, vec2<f32>(t_0));
}

struct PathSpec_0
{
     apex_0 : vec2<f32>,
     hw_5 : f32,
     d0_2 : vec2<f32>,
     d1_2 : vec2<f32>,
     outward_2 : vec2<f32>,
     kind_1 : u32,
     radial_0 : f32,
};

fn pathPoint_0( p_0 : PathSpec_0,  k_2 : u32) -> vec2<f32>
{
    var _S17 : u32 = min(k_2, u32(6));
    if((p_0.kind_1) == u32(3))
    {
        return capPoint_0(p_0.apex_0, p_0.hw_5, p_0.outward_2, _S17);
    }
    return joinPoint_0(p_0.apex_0, p_0.hw_5, p_0.d0_2, p_0.d1_2, p_0.kind_1, _S17);
}

fn chordNormal_0( p_1 : PathSpec_0,  k_3 : i32) -> vec2<f32>
{
    var _S18 : bool;
    if((k_3 < i32(0)))
    {
        _S18 = true;
    }
    else
    {
        _S18 = (k_3 >= i32(6));
    }
    if(_S18)
    {
        return vec2<f32>(0.0f);
    }
    var _S19 : u32 = u32(k_3);
    var q0_0 : vec2<f32> = pathPoint_0(p_1, _S19);
    var chord_0 : vec2<f32> = pathPoint_0(p_1, _S19 + u32(1)) - q0_0;
    if(((length(chord_0)) < 9.99999997475242708e-07f))
    {
        return vec2<f32>(0.0f);
    }
    var n_1 : vec2<f32> = leftOf_0(norm2_0(chord_0));
    var n_2 : vec2<f32>;
    if(((dot(n_1, p_1.apex_0 - q0_0)) > 0.0f))
    {
        n_2 = (vec2<f32>(0) - n_1);
    }
    else
    {
        n_2 = n_1;
    }
    return n_2;
}

fn pushedPoint_0( p_2 : PathSpec_0,  k_4 : u32,  chordOf_0 : u32) -> vec2<f32>
{
    var q_0 : vec2<f32> = pathPoint_0(p_2, k_4);
    var own_0 : vec2<f32> = chordNormal_0(p_2, i32(chordOf_0));
    var _S20 : bool = k_4 == chordOf_0;
    var otherChord_0 : i32;
    if(_S20)
    {
        otherChord_0 = i32(k_4) - i32(1);
    }
    else
    {
        otherChord_0 = i32(k_4);
    }
    var other_2 : vec2<f32> = chordNormal_0(p_2, otherChord_0);
    if((dot(own_0, own_0)) == 0.0f)
    {
        return q_0;
    }
    var n0_0 : vec2<f32>;
    if(_S20)
    {
        n0_0 = other_2;
    }
    else
    {
        n0_0 = own_0;
    }
    var n1_0 : vec2<f32>;
    if(_S20)
    {
        n1_0 = own_0;
    }
    else
    {
        n1_0 = other_2;
    }
    var _S21 : bool;
    if((dot(n0_0, n0_0)) == 0.0f)
    {
        _S21 = true;
    }
    else
    {
        _S21 = (dot(n1_0, n1_0)) == 0.0f;
    }
    if(_S21)
    {
        return q_0 + own_0;
    }
    return q_0 + (n0_0 + n1_0) * vec2<f32>((1.0f / (1.0f + dot(n0_0, n1_0))));
}

fn fanCorner_0( p_3 : PathSpec_0,  k_5 : u32,  c_2 : u32) -> Corner_0
{
    if(c_2 == u32(0))
    {
        if(((p_3.radial_0) > 0.0f))
        {
            return corner_0(p_3.apex_0, p_3.radial_0, 10000.0f);
        }
        var n_3 : vec2<f32> = chordNormal_0(p_3, i32(k_5));
        if((dot(n_3, n_3)) == 0.0f)
        {
            return corner_0(p_3.apex_0, 0.0f, 10000.0f);
        }
        return corner_0(p_3.apex_0, - dot(n_3, p_3.apex_0 - pathPoint_0(p_3, k_5)), 10000.0f);
    }
    var at_3 : u32 = k_5 + (c_2 - u32(1));
    if(((p_3.radial_0) > 0.0f))
    {
        var grow_0 : f32 = (p_3.radial_0 + 1.0f) / cos(acos(clamp(dot(norm2_0(pathPoint_0(p_3, k_5) - p_3.apex_0), norm2_0(pathPoint_0(p_3, k_5 + u32(1)) - p_3.apex_0)), -1.0f, 1.0f)) * 0.5f);
        return corner_0(p_3.apex_0 + norm2_0(pathPoint_0(p_3, at_3) - p_3.apex_0) * vec2<f32>(grow_0), p_3.radial_0 - grow_0, 10000.0f);
    }
    var n_4 : vec2<f32> = chordNormal_0(p_3, i32(k_5));
    if((dot(n_4, n_4)) == 0.0f)
    {
        return corner_0(p_3.apex_0, 0.0f, 10000.0f);
    }
    return corner_0(pushedPoint_0(p_3, at_3, k_5), -1.0f, 10000.0f);
}

struct Vertex_0
{
     position_1 : vec3<f32>,
     placed_0 : bool,
     row_0 : u32,
     flags_1 : u32,
};

fn loadVertex_0( _S22 : u32,  _S23 : ptr<function, DrawItem_std430_0>,  _S24 : u32) -> Vertex_0
{
    var v_4 : Vertex_0;
    v_4.position_1 = vec3<f32>(0.0f);
    v_4.placed_0 = false;
    v_4.row_0 = u32(0);
    v_4.flags_1 = u32(1);
    if((_S24 >= (strokeCull_0.capacity_0)))
    {
        return v_4;
    }
    var a_3 : u32 = records_0[_S22].positionOffset_0 + _S24 * u32(4);
    var x_0 : f32 = vertexWord_0(a_3);
    if(!((abs(x_0)) < 9.99999993381581251e+36f))
    {
        return v_4;
    }
    v_4.position_1 = (((vec4<f32>(x_0, vertexWord_0(a_3 + u32(1)), vertexWord_0(a_3 + u32(2)), 1.0f)) * (mat4x4<f32>((*_S23).relModel_0.data_0[i32(0)][i32(0)], (*_S23).relModel_0.data_0[i32(1)][i32(0)], (*_S23).relModel_0.data_0[i32(2)][i32(0)], (*_S23).relModel_0.data_0[i32(3)][i32(0)], (*_S23).relModel_0.data_0[i32(0)][i32(1)], (*_S23).relModel_0.data_0[i32(1)][i32(1)], (*_S23).relModel_0.data_0[i32(2)][i32(1)], (*_S23).relModel_0.data_0[i32(3)][i32(1)], (*_S23).relModel_0.data_0[i32(0)][i32(2)], (*_S23).relModel_0.data_0[i32(1)][i32(2)], (*_S23).relModel_0.data_0[i32(2)][i32(2)], (*_S23).relModel_0.data_0[i32(3)][i32(2)], (*_S23).relModel_0.data_0[i32(0)][i32(3)], (*_S23).relModel_0.data_0[i32(1)][i32(3)], (*_S23).relModel_0.data_0[i32(2)][i32(3)], (*_S23).relModel_0.data_0[i32(3)][i32(3)])))).xyz;
    v_4.placed_0 = true;
    var s_3 : u32 = records_0[_S22].instanceStreams_0 + _S24 * records_0[_S22].instanceStride_0;
    v_4.row_0 = (bitcast<u32>((vertexWord_0(s_3))));
    v_4.flags_1 = (bitcast<u32>((vertexWord_0(s_3 + u32(1)))));
    return v_4;
}

fn strokeVertex_0( vertexIndex_0 : u32,  itemIndex_0 : u32) -> StrokeVertex_0
{
    var entry_0 : u32 = vertexIndex_0 / u32(30);
    var v_5 : u32 = vertexIndex_0 % u32(30);
    var _S25 : DrawItem_std430_0 = drawItems_0[itemIndex_0];
    var _S26 : u32 = _S25.record_0;
    var _S27 : u32 = _S25.record_0;
    var word_0 : u32 = (bitcast<u32>((vertexWord_0(records_0[_S27].uvOffset_0 + entry_0))));
    var seg_0 : u32 = (word_0 & (u32(1073741823)));
    var kind_2 : u32 = (word_0 >> (u32(30)));
    var capEntry_0 : bool = kind_2 != u32(0);
    var _S28 : Vertex_0 = loadVertex_0(_S25.record_0, &(_S25), seg_0);
    var _S29 : Vertex_0 = loadVertex_0(_S26, &(_S25), seg_0 + u32(1));
    var startsLine_0 : bool;
    if(!_S28.placed_0)
    {
        startsLine_0 = true;
    }
    else
    {
        startsLine_0 = !_S29.placed_0;
    }
    if(startsLine_0)
    {
        return hidden_0();
    }
    var a_4 : Screen_0 = project_0(clipToNear_0(_S28.position_1, _S29.position_1));
    var b_1 : Screen_0 = project_0(clipToNear_0(_S29.position_1, _S28.position_1));
    if(!a_4.ok_0)
    {
        startsLine_0 = true;
    }
    else
    {
        startsLine_0 = !b_1.ok_0;
    }
    if(startsLine_0)
    {
        return hidden_0();
    }
    var ab_0 : vec2<f32> = b_1.pixel_0 - a_4.pixel_0;
    var segLength_0 : f32 = length(ab_0);
    var d_3 : vec2<f32> = norm2_0(ab_0);
    var _S30 : bool = seg_0 == u32(0);
    var joinKind_0 : u32;
    if(_S30)
    {
        joinKind_0 = u32(0);
    }
    else
    {
        joinKind_0 = seg_0 - u32(1);
    }
    var _S31 : Vertex_0 = loadVertex_0(_S26, &(_S25), joinKind_0);
    if((seg_0 > u32(0)))
    {
        if((((_S31.flags_1) & (u32(1)))) != u32(0))
        {
            startsLine_0 = true;
        }
        else
        {
            startsLine_0 = !_S31.placed_0;
        }
    }
    else
    {
        startsLine_0 = _S30;
    }
    var _S32 : Vertex_0 = loadVertex_0(_S26, &(_S25), seg_0 + u32(2));
    var nextExists_0 : bool;
    if((((_S29.flags_1) & (u32(1)))) == u32(0))
    {
        nextExists_0 = _S32.placed_0;
    }
    else
    {
        nextExists_0 = false;
    }
    var cutStart_0 : bool = (((_S28.flags_1) & (u32(2)))) != u32(0);
    var cutEnd_0 : bool = (((_S29.flags_1) & (u32(2)))) != u32(0);
    var joinedStart_0 : bool;
    if(!startsLine_0)
    {
        joinedStart_0 = !cutStart_0;
    }
    else
    {
        joinedStart_0 = false;
    }
    var joinedEnd_0 : bool;
    if(nextExists_0)
    {
        joinedEnd_0 = !cutEnd_0;
    }
    else
    {
        joinedEnd_0 = false;
    }
    var p_4 : Screen_0 = project_0(_S31.position_1);
    var n_5 : Screen_0 = project_0(_S32.position_1);
    if(joinedStart_0)
    {
        joinedStart_0 = p_4.ok_0;
    }
    else
    {
        joinedStart_0 = false;
    }
    if(joinedEnd_0)
    {
        joinedEnd_0 = n_5.ok_0;
    }
    else
    {
        joinedEnd_0 = false;
    }
    var capStart_0 : bool;
    if(startsLine_0)
    {
        capStart_0 = !cutStart_0;
    }
    else
    {
        capStart_0 = false;
    }
    var capEnd_0 : bool;
    if(!nextExists_0)
    {
        capEnd_0 = !cutEnd_0;
    }
    else
    {
        capEnd_0 = false;
    }
    var cap_1 : u32 = style_0.cap_0;
    var reachA_0 : f32;
    if(joinedStart_0)
    {
        reachA_0 = innerReach_0(a_4.hw_0, turnBetween_0(norm2_0(a_4.pixel_0 - p_4.pixel_0), d_3));
    }
    else
    {
        reachA_0 = 0.0f;
    }
    var reachB_0 : f32;
    if(joinedEnd_0)
    {
        reachB_0 = innerReach_0(b_1.hw_0, turnBetween_0(d_3, norm2_0(n_5.pixel_0 - b_1.pixel_0)));
    }
    else
    {
        reachB_0 = 0.0f;
    }
    if(((reachA_0 + reachB_0) > segLength_0))
    {
        reachA_0 = 0.0f;
        reachB_0 = 0.0f;
    }
    var _S33 : bool = cap_1 == u32(1);
    if(_S33)
    {
        startsLine_0 = capStart_0;
    }
    else
    {
        startsLine_0 = false;
    }
    var ea_0 : BodyEnd_0 = bodyEnd_0(a_4.pixel_0, a_4.hw_0, d_3, joinedStart_0, p_4.pixel_0, reachA_0, true, startsLine_0);
    if(_S33)
    {
        startsLine_0 = capEnd_0;
    }
    else
    {
        startsLine_0 = false;
    }
    var eb_0 : BodyEnd_0 = bodyEnd_0(b_1.pixel_0, b_1.hw_0, d_3, joinedEnd_0, n_5.pixel_0, reachB_0, false, startsLine_0);
    var drawn_1 : bool;
    var wClip_0 : f32;
    var depth_1 : f32;
    var result_0 : Corner_0;
    if((v_5 < u32(6)))
    {
        var corners_0 : array<u32, i32(6)> = array<u32, i32(6)>( u32(0), u32(1), u32(2), u32(2), u32(1), u32(3) );
        var _S34 : bool = !capEntry_0;
        if((corners_0[v_5]) == u32(0))
        {
            result_0 = corner_0(ea_0.left_0, -1.0f, 2.0f * a_4.hw_0 + 1.0f);
            wClip_0 = a_4.w_0;
            depth_1 = a_4.depth_0;
        }
        else
        {
            if((corners_0[v_5]) == u32(1))
            {
                result_0 = corner_0(ea_0.right_0, 2.0f * a_4.hw_0 + 1.0f, -1.0f);
                wClip_0 = a_4.w_0;
                depth_1 = a_4.depth_0;
            }
            else
            {
                if((corners_0[v_5]) == u32(2))
                {
                    result_0 = corner_0(eb_0.left_0, -1.0f, 2.0f * b_1.hw_0 + 1.0f);
                    wClip_0 = b_1.w_0;
                    depth_1 = b_1.depth_0;
                }
                else
                {
                    result_0 = corner_0(eb_0.right_0, 2.0f * b_1.hw_0 + 1.0f, -1.0f);
                    wClip_0 = b_1.w_0;
                    depth_1 = b_1.depth_0;
                }
            }
        }
        drawn_1 = _S34;
    }
    else
    {
        var at_4 : vec2<f32>;
        if((v_5 < u32(12)))
        {
            var atB_0 : bool = (v_5 >= u32(9));
            var c_3 : u32 = (v_5 - u32(6)) % u32(3);
            var e_1 : BodyEnd_0;
            if(atB_0)
            {
                e_1 = eb_0;
            }
            else
            {
                e_1 = ea_0;
            }
            if(atB_0)
            {
                at_4 = b_1.pixel_0;
            }
            else
            {
                at_4 = a_4.pixel_0;
            }
            if(atB_0)
            {
                wClip_0 = b_1.hw_0;
            }
            else
            {
                wClip_0 = a_4.hw_0;
            }
            var depth_2 : f32;
            if(atB_0)
            {
                depth_1 = b_1.w_0;
                depth_2 = b_1.depth_0;
            }
            else
            {
                depth_1 = a_4.w_0;
                depth_2 = a_4.depth_0;
            }
            if(capEntry_0)
            {
                startsLine_0 = true;
            }
            else
            {
                startsLine_0 = !e_1.joined_0;
            }
            var _S35 : bool = !startsLine_0;
            var _S36 : f32 = 2.0f * wClip_0 + 1.0f;
            var leftC_0 : Corner_0 = corner_0(e_1.left_0, -1.0f, _S36);
            var rightC_0 : Corner_0 = corner_0(e_1.right_0, _S36, -1.0f);
            var point_0 : Corner_0 = corner_0(at_4, wClip_0, wClip_0);
            var _S37 : BodyEnd_0 = e_1;
            if(e_1.leftInner_0)
            {
                result_0 = rightC_0;
            }
            else
            {
                result_0 = leftC_0;
            }
            var innerC_0 : Corner_0;
            if(_S37.leftInner_0)
            {
                innerC_0 = leftC_0;
            }
            else
            {
                innerC_0 = rightC_0;
            }
            if(c_3 == u32(0))
            {
            }
            else
            {
                if(c_3 == u32(1))
                {
                    result_0 = point_0;
                }
                else
                {
                    result_0 = innerC_0;
                }
            }
            drawn_1 = _S35;
            wClip_0 = depth_1;
            depth_1 = depth_2;
        }
        else
        {
            var _S38 : u32 = v_5 - u32(12);
            var k_6 : u32 = _S38 / u32(3);
            var c_4 : u32 = _S38 % u32(3);
            var spec_0 : PathSpec_0;
            spec_0.radial_0 = 0.0f;
            spec_0.d0_2 = d_3;
            spec_0.d1_2 = d_3;
            spec_0.outward_2 = d_3;
            if(capEntry_0)
            {
                var atEnd_0 : bool = kind_2 == u32(2);
                if(atEnd_0)
                {
                    at_4 = b_1.pixel_0;
                }
                else
                {
                    at_4 = a_4.pixel_0;
                }
                spec_0.apex_0 = at_4;
                if(atEnd_0)
                {
                    reachA_0 = b_1.hw_0;
                }
                else
                {
                    reachA_0 = a_4.hw_0;
                }
                spec_0.hw_5 = reachA_0;
                if(atEnd_0)
                {
                    at_4 = d_3;
                }
                else
                {
                    at_4 = (vec2<f32>(0) - d_3);
                }
                spec_0.outward_2 = at_4;
                spec_0.kind_1 = u32(3);
                spec_0.radial_0 = spec_0.hw_5;
                if(atEnd_0)
                {
                    wClip_0 = b_1.w_0;
                    depth_1 = b_1.depth_0;
                }
                else
                {
                    wClip_0 = a_4.w_0;
                    depth_1 = a_4.depth_0;
                }
                var _S39 : bool = cap_1 != u32(2);
                drawn_1 = !_S39;
            }
            else
            {
                spec_0.apex_0 = b_1.pixel_0;
                spec_0.hw_5 = b_1.hw_0;
                if(joinedEnd_0)
                {
                    at_4 = norm2_0(n_5.pixel_0 - b_1.pixel_0);
                }
                else
                {
                    at_4 = d_3;
                }
                spec_0.d1_2 = at_4;
                var turn_1 : f32 = turnBetween_0(d_3, at_4);
                var joinKind_1 : u32 = style_0.join_0;
                if((style_0.join_0) == u32(0))
                {
                    startsLine_0 = ((1.0f / cos(min(turn_1, 3.1414928436279297f) * 0.5f)) > (style_0.miterLimit_0));
                }
                else
                {
                    startsLine_0 = false;
                }
                if(startsLine_0)
                {
                    joinKind_0 = u32(1);
                }
                else
                {
                    joinKind_0 = joinKind_1;
                }
                spec_0.kind_1 = joinKind_0;
                if(joinKind_0 == u32(2))
                {
                    reachA_0 = b_1.hw_0;
                }
                else
                {
                    reachA_0 = 0.0f;
                }
                spec_0.radial_0 = reachA_0;
                if(!joinedEnd_0)
                {
                    startsLine_0 = true;
                }
                else
                {
                    startsLine_0 = (turn_1 <= 9.99999997475242708e-07f);
                }
                drawn_1 = !startsLine_0;
                wClip_0 = b_1.w_0;
                depth_1 = b_1.depth_0;
            }
            result_0 = fanCorner_0(spec_0, k_6, c_4);
        }
    }
    if(!drawn_1)
    {
        return hidden_0();
    }
    var o_1 : StrokeVertex_0;
    o_1.position_0 = vec4<f32>(result_0.at_1 / (view_0.viewport_0.xy * vec2<f32>(0.5f)) * vec2<f32>(wClip_0), depth_1 * wClip_0, wClip_0);
    o_1.edge_0 = result_0.edge_1;
    o_1.fade_0 = a_4.fade_1;
    var first_0 : u32 = records_0[_S27].featureId_0;
    if((records_0[_S27].featureId_0) == u32(0))
    {
        joinKind_0 = u32(0);
    }
    else
    {
        joinKind_0 = first_0 + _S28.row_0;
    }
    o_1.feature_1 = joinKind_0;
    return o_1;
}

struct vertexInput_0
{
    @interpolate(flat) @location(0) itemIndex_1 : u32,
};

@vertex
fn vsStrokes( _S40 : vertexInput_0, @builtin(vertex_index) vertexIndex_1 : u32) -> StrokeVertex_0
{
    return strokeVertex_0(vertexIndex_1, _S40.itemIndex_1);
}

struct vertexInput_1
{
    @interpolate(flat) @location(0) itemIndex_2 : u32,
};

@vertex
fn vsStrokesPick( _S41 : vertexInput_1, @builtin(vertex_index) vertexIndex_2 : u32) -> StrokeVertex_0
{
    var o_2 : StrokeVertex_0 = strokeVertex_0(vertexIndex_2, _S41.itemIndex_2);
    var _S42 : vec2<f32> = (o_2.position_0.xy - view_0.iblFrame_0[i32(0)].xy * vec2<f32>(o_2.position_0.w)) / view_0.iblFrame_0[i32(0)].zw;
    o_2.position_0.x = _S42.x;
    o_2.position_0.y = _S42.y;
    return o_2;
}

fn coverageOf_0( edge_2 : vec2<f32>,  fade_2 : f32) -> f32
{
    return clamp(min(edge_2.x, edge_2.y) + 0.5f, 0.0f, 1.0f) * fade_2;
}

struct FsStrokesOut_0
{
    @location(0) color_2 : vec4<f32>,
    @interpolate(flat) @location(1) featureId_1 : vec2<u32>,
    @location(2) display_0 : vec4<f32>,
    @builtin(sample_mask) mask_0 : u32,
};

struct pixelInput_0
{
    @location(0) edge_3 : vec2<f32>,
    @interpolate(flat) @location(1) fade_3 : f32,
    @interpolate(flat) @location(2) feature_2 : u32,
};

@fragment
fn fsStrokes( _S43 : pixelInput_0, @builtin(position) position_2 : vec4<f32>) -> FsStrokesOut_0
{
    var samples_0 : u32 = u32(round(clamp(coverageOf_0(_S43.edge_3, _S43.fade_3) * style_0.color_1.w, 0.0f, 1.0f) * 4.0f));
    if(samples_0 == u32(0))
    {
        discard;
    }
    var turn_2 : u32 = (u32(position_2.x) + u32(2) * u32(position_2.y)) % u32(4);
    var covered_0 : u32 = ((u32(1) << (samples_0))) - u32(1);
    var out_0 : FsStrokesOut_0;
    out_0.mask_0 = (((((covered_0 << (turn_2))) | (((covered_0 >> ((u32(4) - turn_2))))))) & (u32(15)));
    out_0.featureId_1 = vec2<u32>(((_S43.feature_2) & (u32(65535))), ((_S43.feature_2) >> (u32(16))));
    out_0.color_2 = vec4<f32>(0.0f);
    out_0.display_0 = vec4<f32>(style_0.color_1.xyz, 1.0f);
    return out_0;
}

struct StrokePickOut_0
{
    @interpolate(flat) @location(0) ids_0 : vec4<u32>,
    @location(1) domain_0 : vec4<f32>,
};

struct pixelInput_1
{
    @location(0) edge_4 : vec2<f32>,
    @interpolate(flat) @location(1) fade_4 : f32,
    @interpolate(flat) @location(2) feature_3 : u32,
};

@fragment
fn fsStrokesPick( _S44 : pixelInput_1, @builtin(position) position_3 : vec4<f32>) -> StrokePickOut_0
{
    var samples_1 : u32 = u32(round(clamp(coverageOf_0(_S44.edge_4, _S44.fade_4), 0.0f, 1.0f) * 4.0f));
    var pixel_1 : vec2<f32> = ((view_0.iblFrame_0[i32(0)].xy + (position_3.xy / vec2<f32>(3.0f) * vec2<f32>(2.0f, -2.0f) + vec2<f32>(-1.0f, 1.0f)) * view_0.iblFrame_0[i32(0)].zw) * vec2<f32>(0.5f, -0.5f) + vec2<f32>(0.5f)) * view_0.viewport_0.xy;
    var turn_3 : u32 = (u32(pixel_1.x) + u32(2) * u32(pixel_1.y)) % u32(4);
    var sample0_0 : bool;
    if((samples_1 > u32(0)))
    {
        if(turn_3 == u32(0))
        {
            sample0_0 = true;
        }
        else
        {
            sample0_0 = (samples_1 > (u32(4) - turn_3));
        }
    }
    else
    {
        sample0_0 = false;
    }
    if(!sample0_0)
    {
        sample0_0 = true;
    }
    else
    {
        if(((style_0.color_1.w) < 1.0f))
        {
            sample0_0 = (_S44.feature_3) == u32(0);
        }
        else
        {
            sample0_0 = false;
        }
    }
    if(sample0_0)
    {
        discard;
    }
    var out_1 : StrokePickOut_0;
    out_1.ids_0 = vec4<u32>(u32(4294967295), _S44.feature_3, u32(4294967295), u32(0));
    out_1.domain_0 = vec4<f32>(0.0f);
    return out_1;
}

struct pixelOutput_0
{
    @location(0) output_0 : vec4<f32>,
};

struct pixelInput_2
{
    @location(0) edge_5 : vec2<f32>,
    @interpolate(flat) @location(1) fade_5 : f32,
    @interpolate(flat) @location(2) feature_4 : u32,
};

@fragment
fn fsStrokeLayer( _S45 : pixelInput_2, @builtin(sample_index) sampleIndex_0 : u32, @builtin(position) position_4 : vec4<f32>) -> pixelOutput_0
{
    if(((position_4.z) < (textureLoad((sceneDepth_0), (vec2<i32>(position_4.xy)), (i32((sampleIndex_0 & (u32(3)))))).x)))
    {
        discard;
    }
    var alpha_0 : f32 = coverageOf_0(_S45.edge_5, _S45.fade_5) * style_0.color_1.w;
    if((alpha_0 <= 0.0f))
    {
        discard;
    }
    var _S46 : pixelOutput_0 = pixelOutput_0( vec4<f32>(style_0.color_1.xyz * vec3<f32>(alpha_0), alpha_0) );
    return _S46;
}

struct vertexOutput_0
{
    @builtin(position) output_1 : vec4<f32>,
};

@vertex
fn vsComposite(@builtin(vertex_index) i_0 : u32) -> vertexOutput_0
{
    var _S47 : vertexOutput_0 = vertexOutput_0( vec4<f32>(vec2<f32>(f32((((i_0 << (u32(1)))) & (u32(2)))), f32((i_0 & (u32(2))))) * vec2<f32>(2.0f) - vec2<f32>(1.0f), 0.0f, 1.0f) );
    return _S47;
}

struct CompositeOut_0
{
    @location(0) scene_0 : vec4<f32>,
    @location(1) display_1 : vec4<f32>,
};

@fragment
fn fsStrokeComposite(@builtin(position) frag_0 : vec4<f32>) -> CompositeOut_0
{
    var _S48 : vec2<i32> = vec2<i32>(frag_0.xy);
    var _S49 : vec4<f32> = vec4<f32>(0.0f);
    var s_4 : i32 = i32(0);
    var sum_0 : vec4<f32> = _S49;
    loop
    {
        if((s_4 < i32(4)))
        {
        }
        else
        {
            break;
        }
        var sum_1 : vec4<f32> = sum_0 + (textureLoad((layer_0), (_S48), (s_4)));
        s_4 = s_4 + i32(1);
        sum_0 = sum_1;
    }
    var mean_0 : vec4<f32> = sum_0 * vec4<f32>(0.25f);
    var _S50 : f32 = mean_0.w;
    if(!(_S50 > 0.0f))
    {
        discard;
    }
    var out_2 : CompositeOut_0;
    out_2.scene_0 = vec4<f32>(0.0f, 0.0f, 0.0f, _S50);
    out_2.display_1 = vec4<f32>(mean_0.xyz, _S50);
    return out_2;
}

