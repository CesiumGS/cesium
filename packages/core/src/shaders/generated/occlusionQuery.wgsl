// Generated from src/shaders/occlusionQuery.slang by slangc 2026.22
// (scripts/slangBuild.mjs). Do not edit: change the .slang and regenerate.
struct PyramidLens_std140_0
{
    @align(16) slopes_0 : vec4<f32>,
    @align(16) origins_0 : vec4<f32>,
    @align(16) depth_0 : vec4<f32>,
    @align(16) near_0 : vec4<f32>,
};

struct QueryParams_std140_0
{
    @align(16) count_0 : u32,
    @align(4) width_0 : u32,
    @align(8) height_0 : u32,
    @align(4) levels_0 : u32,
    @align(16) lens_0 : PyramidLens_std140_0,
};

@binding(0) @group(0) var<uniform> params_0 : QueryParams_std140_0;
@binding(2) @group(0) var<storage, read> queries_0 : array<f32>;

@binding(1) @group(0) var pyramid_0 : texture_2d<f32>;

@binding(3) @group(0) var<storage, read_write> hidden_0 : array<u32>;

var<workgroup> word_0 : atomic<u32>;

fn vec_0( at_0 : u32) -> vec3<f32>
{
    return vec3<f32>(queries_0[at_0], queries_0[at_0 + u32(1)], queries_0[at_0 + u32(2)]);
}

struct PyramidLens_0
{
     slopes_0 : vec4<f32>,
     origins_0 : vec4<f32>,
     depth_0 : vec4<f32>,
     near_0 : vec4<f32>,
};

struct PyramidCamera_0
{
     width_1 : u32,
     height_1 : u32,
     levels_1 : u32,
     lens_1 : PyramidLens_0,
};

fn boxHidden_0( pyramid_1 : texture_2d<f32>,  camera_0 : PyramidCamera_0,  center_0 : vec3<f32>,  a_0 : vec3<f32>,  b_0 : vec3<f32>,  c_0 : vec3<f32>,  window_0 : u32) -> bool
{
    var _S1 : f32 = camera_0.lens_1.near_0.x;
    var bias_0 : f32 = camera_0.lens_1.near_0.y;
    var frameWidth_0 : f32 = f32(camera_0.width_1);
    var frameHeight_0 : f32 = f32(camera_0.height_1);
    const _S2 : vec2<f32> = vec2<f32>(-3.39999995214436425e+38f, -3.39999995214436425e+38f);
    var low_0 : vec2<f32> = vec2<f32>(3.39999995214436425e+38f, 3.39999995214436425e+38f);
    var high_0 : vec2<f32> = _S2;
    var nearestZ_0 : f32 = 3.39999995214436425e+38f;
    var reach_0 : f32 = 0.0f;
    var k_0 : u32 = u32(0);
    loop
    {
        if((k_0 < u32(8)))
        {
        }
        else
        {
            break;
        }
        var _S3 : vec3<f32>;
        if(((k_0 & (u32(1)))) == u32(0))
        {
            _S3 = (vec3<f32>(0) - a_0);
        }
        else
        {
            _S3 = a_0;
        }
        var _S4 : vec3<f32> = center_0 + _S3;
        var _S5 : vec3<f32>;
        if(((k_0 & (u32(2)))) == u32(0))
        {
            _S5 = (vec3<f32>(0) - b_0);
        }
        else
        {
            _S5 = b_0;
        }
        var _S6 : vec3<f32> = _S4 + _S5;
        var _S7 : vec3<f32>;
        if(((k_0 & (u32(4)))) == u32(0))
        {
            _S7 = (vec3<f32>(0) - c_0);
        }
        else
        {
            _S7 = c_0;
        }
        var p_0 : vec3<f32> = _S6 + _S7;
        var _S8 : f32 = p_0.z;
        if(!(_S8 > _S1))
        {
            return false;
        }
        var _S9 : vec2<f32> = camera_0.lens_1.slopes_0.xy;
        var _S10 : vec2<f32> = vec2<f32>(_S8);
        var ndc_0 : vec2<f32> = (p_0.xy - camera_0.lens_1.origins_0.zw + camera_0.lens_1.slopes_0.zw * _S9 * _S10) / (camera_0.lens_1.origins_0.xy + _S9 * _S10);
        var screen_0 : vec2<f32> = vec2<f32>((ndc_0.x * 0.5f + 0.5f) * frameWidth_0, (0.5f - ndc_0.y * 0.5f) * frameHeight_0);
        var _S11 : vec2<f32> = min(low_0, screen_0);
        var _S12 : vec2<f32> = max(high_0, screen_0);
        var _S13 : f32 = min(nearestZ_0, _S8);
        var _S14 : f32 = max(reach_0, max(abs(p_0.x), max(abs(p_0.y), abs(_S8))));
        var _S15 : u32 = k_0 + u32(1);
        low_0 = _S11;
        high_0 = _S12;
        nearestZ_0 = _S13;
        reach_0 = _S14;
        k_0 = _S15;
    }
    var _S16 : bool;
    if(!((high_0.x) >= 0.0f))
    {
        _S16 = true;
    }
    else
    {
        _S16 = !((high_0.y) >= 0.0f);
    }
    if(_S16)
    {
        _S16 = true;
    }
    else
    {
        _S16 = !((low_0.x) < frameWidth_0);
    }
    if(_S16)
    {
        _S16 = true;
    }
    else
    {
        _S16 = !((low_0.y) < frameHeight_0);
    }
    if(_S16)
    {
        return false;
    }
    const _S17 : vec2<f32> = vec2<f32>(0.0f, 0.0f);
    var _S18 : vec2<f32> = vec2<f32>(frameWidth_0 - 1.0f, frameHeight_0 - 1.0f);
    var _S19 : vec2<u32> = vec2<u32>(clamp(floor(low_0), _S17, _S18));
    var _S20 : vec2<u32> = vec2<u32>(clamp(floor(high_0), _S17, _S18));
    var _S21 : u32 = max(((camera_0.width_1) >> (u32(1))), u32(1));
    var _S22 : u32 = max(((camera_0.height_1) >> (u32(1))), u32(1));
    var _S23 : u32 = _S21 - u32(1);
    var _S24 : u32 = _S22 - u32(1);
    var span_0 : vec2<u32> = vec2<u32>(min(((_S20.x) >> (u32(1))), _S23), min(((_S20.y) >> (u32(1))), _S24)) - vec2<u32>(min(((_S19.x) >> (u32(1))), _S23), min(((_S19.y) >> (u32(1))), _S24));
    var _S25 : u32 = max(span_0.x, span_0.y) + u32(1);
    var wide_0 : u32 = clamp(window_0, u32(2), u32(8));
    var l_0 : u32 = u32(0);
    var level_0 : u32 = u32(0);
    loop
    {
        if((l_0 < u32(16)))
        {
        }
        else
        {
            break;
        }
        if((((((_S25 - u32(1)) >> (level_0))) + u32(2)) <= wide_0))
        {
            _S16 = true;
        }
        else
        {
            _S16 = ((level_0 + u32(1)) >= (camera_0.levels_1));
        }
        if(_S16)
        {
            break;
        }
        var _S26 : u32 = level_0 + u32(1);
        l_0 = l_0 + u32(1);
        level_0 = _S26;
    }
    var _S27 : vec2<u32> = vec2<u32>((level_0 + u32(1)));
    var _S28 : vec2<u32> = vec2<u32>(max((_S21 >> (level_0)), u32(1)), max((_S22 >> (level_0)), u32(1))) - vec2<u32>(u32(1));
    var _S29 : vec2<u32> = min((_S19 >> (_S27)), _S28);
    var _S30 : vec2<u32> = min((_S20 >> (_S27)), _S28);
    var _S31 : u32 = _S30.x;
    var _S32 : u32 = _S29.x;
    var _S33 : u32 = wide_0 - u32(1);
    if(((_S31 - _S32) > _S33))
    {
        _S16 = true;
    }
    else
    {
        _S16 = ((_S30.y - _S29.y) > _S33);
    }
    if(_S16)
    {
        return false;
    }
    var farthest_0 : f32 = 3.39999995214436425e+38f;
    var j_0 : u32 = u32(0);
    loop
    {
        if((j_0 < u32(8)))
        {
        }
        else
        {
            break;
        }
        var y_0 : u32 = _S29.y + j_0;
        if((y_0 > (_S30.y)))
        {
            break;
        }
        var i_0 : u32 = u32(0);
        loop
        {
            if((i_0 < u32(8)))
            {
            }
            else
            {
                break;
            }
            var x_0 : u32 = _S32 + i_0;
            if((x_0 > _S31))
            {
                break;
            }
            var _S34 : vec3<i32> = vec3<i32>(i32(x_0), i32(y_0), i32(level_0));
            var _S35 : f32 = min(farthest_0, (textureLoad((pyramid_1), ((_S34)).xy, ((_S34)).z).x));
            var _S36 : u32 = i_0 + u32(1);
            farthest_0 = _S35;
            i_0 = _S36;
        }
        j_0 = j_0 + u32(1);
    }
    var w_0 : f32 = camera_0.lens_1.depth_0.w - camera_0.lens_1.depth_0.z * nearestZ_0;
    var _S37 : f32 = camera_0.lens_1.depth_0.x;
    return (farthest_0 > ((camera_0.lens_1.depth_0.y - _S37 * nearestZ_0) / w_0 * (1.0f + bias_0) + 9.5367431640625e-07f * abs(_S37) * reach_0 / w_0));
}

fn isHidden_0( q_0 : u32) -> bool
{
    var at_1 : u32 = q_0 * u32(12);
    var camera_1 : PyramidCamera_0;
    camera_1.width_1 = params_0.width_0;
    camera_1.height_1 = params_0.height_0;
    camera_1.levels_1 = params_0.levels_0;
    camera_1.lens_1.slopes_0 = params_0.lens_0.slopes_0;
    camera_1.lens_1.origins_0 = params_0.lens_0.origins_0;
    camera_1.lens_1.depth_0 = params_0.lens_0.depth_0;
    camera_1.lens_1.near_0 = params_0.lens_0.near_0;
    return boxHidden_0(pyramid_0, camera_1, vec_0(at_1), vec_0(at_1 + u32(3)), vec_0(at_1 + u32(6)), vec_0(at_1 + u32(9)), u32(2));
}

@compute
@workgroup_size(32, 1, 1)
fn main(@builtin(global_invocation_id) id_0 : vec3<u32>, @builtin(local_invocation_index) local_0 : u32, @builtin(workgroup_id) group_0 : vec3<u32>)
{
    var _S38 : bool = local_0 == u32(0);
    if(_S38)
    {
        atomicStore(&(word_0), u32(0));
    }
    workgroupBarrier();
    var _S39 : u32 = id_0.x;
    var _S40 : bool;
    if((_S39 < (min(params_0.count_0, u32(8192)))))
    {
        _S40 = isHidden_0(_S39);
    }
    else
    {
        _S40 = false;
    }
    if(_S40)
    {
        var _S41 : u32 = atomicOr(&(word_0), (u32(1) << (local_0)));
    }
    workgroupBarrier();
    if(_S38)
    {
        var _S42 : u32 = min(group_0.x, u32(255));
        var _S43 : u32 = atomicLoad(&(word_0));
        hidden_0[_S42] = _S43;
    }
    return;
}

