// Generated from src/vector/strokeCull.slang by slangc 2026.22
// (scripts/slangBuild.mjs). Do not edit: change the .slang and regenerate.
struct StrokeCull_std140_0
{
    @align(16) anchors_0 : u32,
    @align(4) list_0 : u32,
    @align(8) capacity_0 : u32,
    @align(4) record_0 : u32,
    @align(16) counter_0 : u32,
    @align(4) batch_0 : u32,
    @align(8) splat_0 : u32,
    @align(4) margin_0 : f32,
    @align(16) tiny_0 : f32,
    @align(4) streams_0 : u32,
    @align(8) stride_0 : u32,
    @align(4) pad_0 : u32,
};

@binding(0) @group(2) var<uniform> strokeCull_0 : StrokeCull_std140_0;
@binding(1) @group(2) var<storage, read_write> arena_0 : array<u32>;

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
    @align(8) batch_1 : u32,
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

struct _MatrixStorage_float3x3_ColMajorstd430_0
{
    @align(16) data_0 : array<vec3<f32>, i32(3)>,
};

struct Transform_std430_0
{
    @align(16) originHi_0 : vec3<f32>,
    @align(4) scale_0 : f32,
    @align(16) originLo_0 : vec3<f32>,
    @align(4) flags_1 : u32,
    @align(16) linear_0 : _MatrixStorage_float3x3_ColMajorstd430_0,
};

@binding(1) @group(1) var<storage, read> transforms_0 : array<Transform_std430_0>;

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
@binding(2) @group(2) var<storage, read_write> strokeCounts_0 : array<atomic<u32>>;

@binding(9) @group(1) var<storage, read_write> args_0 : array<atomic<u32>>;

var<workgroup> entriesKept_0 : atomic<u32>;

var<private> _S1 : vec3<u32>;

fn WorkgroupCount_0() -> vec3<u32>
{
    return _S1;
}

fn arenaWord_0( at_0 : u32) -> u32
{
    var _S2 : vec2<u32> = vec2<u32>(arrayLength(&arena_0), 4);
    return arena_0[min(at_0, _S2.x - u32(1))];
}

fn flagsOf_0( i_0 : u32) -> u32
{
    if((i_0 >= (strokeCull_0.capacity_0)))
    {
        return u32(1);
    }
    var _S3 : u32 = arenaWord_0(strokeCull_0.streams_0 + i_0 * strokeCull_0.stride_0 + u32(1));
    return _S3;
}

fn isPlaced_0( i_1 : u32) -> bool
{
    if((i_1 >= (strokeCull_0.capacity_0)))
    {
        return false;
    }
    var _S4 : u32 = arenaWord_0(strokeCull_0.anchors_0 + i_1 * u32(4));
    return ((abs((bitcast<f32>((_S4))))) < 9.99999993381581251e+36f);
}

struct AnchorEye_0
{
     eyeHi_0 : vec4<f32>,
     eyeLo_0 : vec4<f32>,
     axes_0 : array<vec4<f32>, i32(3)>,
};

fn anchorEye_0( t_0 : ptr<function, Transform_std430_0>) -> AnchorEye_0
{
    var _S5 : AnchorEye_0 = AnchorEye_0( view_0.anchors_1.data_2[min((((((*t_0).flags_1) >> (u32(8)))) & (u32(255))), u32(31))].eyeHi_0, view_0.anchors_1.data_2[min((((((*t_0).flags_1) >> (u32(8)))) & (u32(255))), u32(31))].eyeLo_0, view_0.anchors_1.data_2[min((((((*t_0).flags_1) >> (u32(8)))) & (u32(255))), u32(31))].axes_0 );
    return _S5;
}

struct SplitPosition_0
{
     hi_0 : vec3<f32>,
     lo_0 : vec3<f32>,
};

fn SplitPosition_x24init_0( hi_1 : vec3<f32>,  lo_1 : vec3<f32>) -> SplitPosition_0
{
    var _S6 : SplitPosition_0;
    _S6.hi_0 = hi_1;
    _S6.lo_0 = lo_1;
    return _S6;
}

fn SplitPosition_difference_0( this_0 : SplitPosition_0,  b_0 : SplitPosition_0) -> vec3<f32>
{
    return vec3<f32>(vec3<i32>(this_0.hi_0) - vec3<i32>(b_0.hi_0)) + (this_0.lo_0 - b_0.lo_0);
}

fn relativeMatrix_0( t_1 : ptr<function, Transform_std430_0>) -> mat4x4<f32>
{
    var _S7 : AnchorEye_0 = anchorEye_0(&((*t_1)));
    var axes_1 : mat3x3<f32> = mat3x3<f32>(_S7.axes_0[i32(0)].xyz, _S7.axes_0[i32(1)].xyz, _S7.axes_0[i32(2)].xyz);
    var linear_1 : mat3x3<f32> = (((mat3x3<f32>((*t_1).linear_0.data_0[i32(0)][i32(0)], (*t_1).linear_0.data_0[i32(1)][i32(0)], (*t_1).linear_0.data_0[i32(2)][i32(0)], (*t_1).linear_0.data_0[i32(0)][i32(1)], (*t_1).linear_0.data_0[i32(1)][i32(1)], (*t_1).linear_0.data_0[i32(2)][i32(1)], (*t_1).linear_0.data_0[i32(0)][i32(2)], (*t_1).linear_0.data_0[i32(1)][i32(2)], (*t_1).linear_0.data_0[i32(2)][i32(2)])) * (axes_1)));
    var rel_0 : vec3<f32> = (((SplitPosition_difference_0(SplitPosition_x24init_0((*t_1).originHi_0, (*t_1).originLo_0), SplitPosition_x24init_0(_S7.eyeHi_0.xyz, _S7.eyeLo_0.xyz))) * (axes_1)));
    return mat4x4<f32>(vec4<f32>(linear_1[i32(0)], rel_0.x), vec4<f32>(linear_1[i32(1)], rel_0.y), vec4<f32>(linear_1[i32(2)], rel_0.z), vec4<f32>(0.0f, 0.0f, 0.0f, 1.0f));
}

fn placeVertex_0( i_2 : u32) -> vec4<f32>
{
    var _S8 : bool = isPlaced_0(i_2);
    if(!_S8)
    {
        return vec4<f32>(0.0f);
    }
    var a_0 : u32 = strokeCull_0.anchors_0 + i_2 * u32(4);
    var _S9 : Transform_std430_0 = transforms_0[records_0[strokeCull_0.record_0].transform_0];
    var _S10 : AnchorEye_0 = anchorEye_0(&(_S9));
    if(((_S10.eyeHi_0.w) > 0.5f))
    {
        return vec4<f32>(0.0f);
    }
    var _S11 : mat4x4<f32> = relativeMatrix_0(&(_S9));
    var _S12 : u32 = arenaWord_0(a_0);
    var _S13 : f32 = (bitcast<f32>((_S12)));
    var _S14 : u32 = arenaWord_0(a_0 + u32(1));
    var _S15 : f32 = (bitcast<f32>((_S14)));
    var _S16 : u32 = arenaWord_0(a_0 + u32(2));
    return vec4<f32>((((vec4<f32>(_S13, _S15, (bitcast<f32>((_S16))), 1.0f)) * (_S11))).xyz, 1.0f);
}

var<workgroup> entriesBase_0 : u32;

@compute
@workgroup_size(64, 1, 1)
fn cullStrokes(@builtin(global_invocation_id) gid_0 : vec3<u32>, @builtin(local_invocation_index) lane_0 : u32, @builtin(num_workgroups) _builtinWorkgroupCount_0 : vec3<u32>)
{
    _S1 = _builtinWorkgroupCount_0;
    var _S17 : bool = lane_0 == u32(0);
    if(_S17)
    {
        atomicStore(&(entriesKept_0), u32(0));
    }
    workgroupBarrier();
    var i_3 : u32 = gid_0.x + gid_0.y * WorkgroupCount_0().x * u32(64);
    var here_0 : u32 = flagsOf_0(i_3);
    var _S18 : u32 = i_3 + u32(1);
    var after_0 : u32 = flagsOf_0(_S18);
    var segment_0 : bool;
    if((_S18 < (strokeCull_0.capacity_0)))
    {
        segment_0 = ((here_0 & (u32(5)))) == u32(0);
    }
    else
    {
        segment_0 = false;
    }
    if(segment_0)
    {
        segment_0 = ((after_0 & (u32(4)))) == u32(0);
    }
    else
    {
        segment_0 = false;
    }
    var capStart_0 : bool;
    var local_0 : u32;
    var entries_0 : u32;
    if(segment_0)
    {
        var a_1 : vec4<f32> = placeVertex_0(i_3);
        var b_1 : vec4<f32> = placeVertex_0(_S18);
        if(((a_1.w) > 0.0f))
        {
            segment_0 = ((b_1.w) > 0.0f);
        }
        else
        {
            segment_0 = false;
        }
        if(segment_0)
        {
            var _S19 : vec3<f32> = a_1.xyz;
            var _S20 : vec3<f32> = b_1.xyz;
            var mid_0 : vec3<f32> = (_S19 + _S20) * vec3<f32>(0.5f);
            var radius_1 : f32 = length(_S20 - _S19) * 0.5f;
            var _S21 : f32 = strokeCull_0.margin_0;
            var meters_0 : f32;
            if((style_0.unit_0) == u32(0))
            {
                meters_0 = style_0.width_0;
            }
            else
            {
                meters_0 = 0.0f;
            }
            var pixels_0 : f32 = _S21 + meters_0;
            if((style_0.unit_0) == u32(0))
            {
                meters_0 = 0.0f;
            }
            else
            {
                meters_0 = style_0.width_0 * 0.5f;
            }
            var _S22 : f32 = radius_1 + meters_0 + (length(mid_0) + abs(view_0.lensOrigins_0.y)) * pixels_0 * 2.0f * view_0.viewport_0.w;
            var inView_0 : bool = true;
            local_0 = u32(0);
            loop
            {
                if((local_0 < u32(5)))
                {
                }
                else
                {
                    break;
                }
                if(((dot(view_0.planes_0[local_0].xyz, mid_0) + view_0.planes_0[local_0].w) < (- _S22)))
                {
                    inView_0 = false;
                }
                local_0 = local_0 + u32(1);
            }
            if(inView_0)
            {
                if((style_0.cap_0) == u32(2))
                {
                    if(i_3 == u32(0))
                    {
                        segment_0 = true;
                    }
                    else
                    {
                        var _S23 : u32 = flagsOf_0(i_3 - u32(1));
                        segment_0 = ((_S23 & (u32(1)))) != u32(0);
                    }
                    var startsLine_0 : bool;
                    if(segment_0)
                    {
                        startsLine_0 = true;
                    }
                    else
                    {
                        var _S24 : bool = isPlaced_0(i_3 - u32(1));
                        startsLine_0 = !_S24;
                    }
                    if(startsLine_0)
                    {
                        capStart_0 = ((here_0 & (u32(2)))) == u32(0);
                    }
                    else
                    {
                        capStart_0 = false;
                    }
                    var endsLine_0 : bool;
                    if(((after_0 & (u32(1)))) != u32(0))
                    {
                        endsLine_0 = true;
                    }
                    else
                    {
                        var _S25 : bool = isPlaced_0(i_3 + u32(2));
                        endsLine_0 = !_S25;
                    }
                    var capEnd_0 : bool;
                    if(endsLine_0)
                    {
                        capEnd_0 = ((after_0 & (u32(2)))) == u32(0);
                    }
                    else
                    {
                        capEnd_0 = false;
                    }
                    if(capStart_0)
                    {
                        local_0 = u32(1);
                    }
                    else
                    {
                        local_0 = u32(0);
                    }
                    if(capEnd_0)
                    {
                        entries_0 = u32(1);
                    }
                    else
                    {
                        entries_0 = u32(0);
                    }
                    entries_0 = u32(1) + (local_0 + entries_0);
                }
                else
                {
                    capStart_0 = false;
                    entries_0 = u32(1);
                }
            }
            else
            {
                capStart_0 = false;
                entries_0 = u32(0);
            }
        }
        else
        {
            capStart_0 = false;
            entries_0 = u32(0);
        }
    }
    else
    {
        capStart_0 = false;
        entries_0 = u32(0);
    }
    var _S26 : bool = (entries_0 > u32(0));
    if(_S26)
    {
        var _S27 : u32 = atomicAdd(&(entriesKept_0), entries_0);
        local_0 = _S27;
    }
    else
    {
        local_0 = u32(0);
    }
    workgroupBarrier();
    if(_S17)
    {
        var _S28 : u32 = strokeCull_0.counter_0;
        var _S29 : u32 = atomicLoad(&(entriesKept_0));
        var _S30 : u32 = atomicAdd(&(strokeCounts_0[_S28]), _S29);
        entriesBase_0 = _S30;
    }
    workgroupBarrier();
    if(_S26)
    {
        var _S31 : u32 = strokeCull_0.capacity_0 * u32(3);
        var _S32 : u32 = entriesBase_0 + local_0;
        var words_0 : array<u32, i32(3)>;
        words_0[i32(0)] = i_3;
        if(capStart_0)
        {
            local_0 = (i_3 | (u32(1073741824)));
        }
        else
        {
            local_0 = (i_3 | (u32(2147483648)));
        }
        words_0[i32(1)] = local_0;
        words_0[i32(2)] = (i_3 | (u32(2147483648)));
        var _S33 : u32 = min(entries_0, u32(3));
        var _S34 : vec2<u32> = vec2<u32>(arrayLength(&arena_0), 4);
        var _S35 : u32 = _S34.x;
        var e_0 : u32 = u32(0);
        loop
        {
            if((e_0 < u32(3)))
            {
            }
            else
            {
                break;
            }
            if((e_0 >= _S33))
            {
                segment_0 = true;
            }
            else
            {
                segment_0 = ((_S32 + e_0) >= _S31);
            }
            if(segment_0)
            {
                break;
            }
            arena_0[min(strokeCull_0.list_0 + _S32 + e_0, _S35 - u32(1))] = words_0[e_0];
            e_0 = e_0 + u32(1);
        }
    }
    return;
}

@compute
@workgroup_size(1, 1, 1)
fn writeStrokeArgs()
{
    var a_2 : u32 = strokeCull_0.batch_0 * u32(5);
    var _S36 : u32 = a_2 + u32(1);
    var _S37 : u32 = atomicLoad(&(args_0[_S36]));
    var shown_0 : bool = (_S37 > u32(0));
    var _S38 : u32 = atomicLoad(&(strokeCounts_0[strokeCull_0.counter_0]));
    var _S39 : u32 = min(_S38, strokeCull_0.capacity_0 * u32(3));
    var _S40 : u32;
    if(shown_0)
    {
        _S40 = _S39 * u32(30);
    }
    else
    {
        _S40 = u32(0);
    }
    atomicStore(&(args_0[a_2]), _S40);
    if(shown_0)
    {
        _S40 = u32(1);
    }
    else
    {
        _S40 = u32(0);
    }
    atomicStore(&(args_0[_S36]), _S40);
    atomicStore(&(args_0[a_2 + u32(2)]), u32(0));
    atomicStore(&(args_0[a_2 + u32(3)]), u32(0));
    return;
}

