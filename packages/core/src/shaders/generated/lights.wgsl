// Generated from src/shaders/lights.slang by slangc 2026.22
// (scripts/slangBuild.mjs). Do not edit: change the .slang and regenerate.
@binding(0) @group(0) var<storage, read_write> lightTable_0 : array<u32>;

var<workgroup> tileCount_0 : atomic<u32>;

struct Light_0
{
     position_0 : vec4<f32>,
     color_0 : vec4<f32>,
     direction_0 : vec4<f32>,
     cone_0 : vec4<f32>,
};

fn lightAt_0( l_0 : u32) -> Light_0
{
    var _S1 : u32 = u32(112) + l_0 * u32(64);
    var _S2 : Light_0 = Light_0( vec4<f32>(bitcast<f32>(lightTable_0[(_S1)/4]), bitcast<f32>(lightTable_0[(_S1 + u32(4))/4]), bitcast<f32>(lightTable_0[(_S1 + u32(8))/4]), bitcast<f32>(lightTable_0[(_S1 + u32(12))/4])), vec4<f32>(bitcast<f32>(lightTable_0[(_S1 + u32(16))/4]), bitcast<f32>(lightTable_0[(_S1 + u32(20))/4]), bitcast<f32>(lightTable_0[(_S1 + u32(24))/4]), bitcast<f32>(lightTable_0[(_S1 + u32(28))/4])), vec4<f32>(bitcast<f32>(lightTable_0[(_S1 + u32(32))/4]), bitcast<f32>(lightTable_0[(_S1 + u32(36))/4]), bitcast<f32>(lightTable_0[(_S1 + u32(40))/4]), bitcast<f32>(lightTable_0[(_S1 + u32(44))/4])), vec4<f32>(bitcast<f32>(lightTable_0[(_S1 + u32(48))/4]), bitcast<f32>(lightTable_0[(_S1 + u32(52))/4]), bitcast<f32>(lightTable_0[(_S1 + u32(56))/4]), bitcast<f32>(lightTable_0[(_S1 + u32(60))/4])) );
    return _S2;
}

var<workgroup> tileLights_0 : array<u32, i32(1024)>;

@compute
@workgroup_size(32, 1, 1)
fn assign(@builtin(workgroup_id) tile_0 : vec3<u32>, @builtin(local_invocation_index) k_0 : u32)
{
    var _S3 : bool;
    var _S4 : bool;
    var _S5 : f32 = bitcast<f32>(lightTable_0[(u32(12))/4]);
    var _S6 : f32 = bitcast<f32>(lightTable_0[(u32(16))/4]);
    var _S7 : f32 = bitcast<f32>(lightTable_0[(u32(20))/4]);
    var _S8 : f32 = bitcast<f32>(lightTable_0[(u32(32))/4]);
    var _S9 : f32 = bitcast<f32>(lightTable_0[(u32(36))/4]);
    var _S10 : f32 = bitcast<f32>(lightTable_0[(u32(40))/4]);
    var _S11 : f32 = bitcast<f32>(lightTable_0[(u32(48))/4]);
    var _S12 : f32 = bitcast<f32>(lightTable_0[(u32(52))/4]);
    var _S13 : f32 = bitcast<f32>(lightTable_0[(u32(56))/4]);
    var _S14 : f32 = bitcast<f32>(lightTable_0[(u32(64))/4]);
    var _S15 : f32 = bitcast<f32>(lightTable_0[(u32(68))/4]);
    var _S16 : f32 = bitcast<f32>(lightTable_0[(u32(72))/4]);
    var _S17 : f32 = bitcast<f32>(lightTable_0[(u32(96))/4]);
    var _S18 : vec3<u32> = vec3<u32>(vec3<f32>(bitcast<f32>(lightTable_0[(u32(0))/4]), bitcast<f32>(lightTable_0[(u32(4))/4]), bitcast<f32>(lightTable_0[(u32(8))/4])));
    var i_0 : u32 = tile_0.x;
    var j_0 : u32 = tile_0.y;
    var _S19 : u32 = _S18.x;
    var _S20 : vec2<f32> = vec2<f32>(2.0f);
    var _S21 : vec2<f32> = vec2<f32>(1.0f);
    var ndcX_0 : vec2<f32> = vec2<f32>(f32(i_0), f32(i_0 + u32(1))) / vec2<f32>(f32(_S19)) * _S20 - _S21;
    var _S22 : u32 = _S18.y;
    var ndcY_0 : vec2<f32> = _S21 - vec2<f32>(f32(j_0 + u32(1)), f32(j_0)) / vec2<f32>(f32(_S22)) * _S20;
    var sx_0 : vec2<f32> = (ndcX_0 - vec2<f32>(bitcast<f32>(lightTable_0[(u32(60))/4]))) * vec2<f32>(bitcast<f32>(lightTable_0[(u32(24))/4]));
    var sy_0 : vec2<f32> = (ndcY_0 - vec2<f32>(bitcast<f32>(lightTable_0[(u32(76))/4]))) * vec2<f32>(bitcast<f32>(lightTable_0[(u32(28))/4]));
    var ox_0 : vec2<f32> = ndcX_0 * vec2<f32>(bitcast<f32>(lightTable_0[(u32(80))/4])) + vec2<f32>(bitcast<f32>(lightTable_0[(u32(88))/4]));
    var oy_0 : vec2<f32> = ndcY_0 * vec2<f32>(bitcast<f32>(lightTable_0[(u32(84))/4])) + vec2<f32>(bitcast<f32>(lightTable_0[(u32(92))/4]));
    var _S23 : f32 = sx_0.x;
    var _S24 : f32 = ox_0.x;
    var _S25 : vec4<f32> = vec4<f32>(-1.0f, 0.0f, _S23, _S24) * vec4<f32>(inverseSqrt(1.0f + _S23 * _S23));
    var _S26 : f32 = sx_0.y;
    var _S27 : f32 = ox_0.y;
    var _S28 : vec4<f32> = vec4<f32>(1.0f, 0.0f, - _S26, - _S27) * vec4<f32>(inverseSqrt(1.0f + _S26 * _S26));
    var _S29 : f32 = sy_0.x;
    var _S30 : f32 = oy_0.x;
    var _S31 : vec4<f32> = vec4<f32>(0.0f, -1.0f, _S29, _S30) * vec4<f32>(inverseSqrt(1.0f + _S29 * _S29));
    var _S32 : f32 = sy_0.y;
    var _S33 : f32 = oy_0.y;
    var _S34 : vec4<f32> = vec4<f32>(0.0f, 1.0f, - _S32, - _S33) * vec4<f32>(inverseSqrt(1.0f + _S32 * _S32));
    if(k_0 == u32(0))
    {
        atomicStore(&(tileCount_0), u32(0));
    }
    workgroupBarrier();
    var _S35 : u32 = min(u32(_S5), u32(1024));
    var l_1 : u32 = k_0;
    loop
    {
        if((l_1 < u32(1024)))
        {
        }
        else
        {
            break;
        }
        if((l_1 >= _S35))
        {
            break;
        }
        var light_0 : Light_0 = lightAt_0(l_1);
        var c_0 : vec3<f32> = light_0.position_0.xyz;
        var v_0 : vec3<f32> = vec3<f32>(dot(c_0, vec3<f32>(_S11, _S12, _S13)), dot(c_0, vec3<f32>(_S14, _S15, _S16)), dot(c_0, vec3<f32>(_S8, _S9, _S10)));
        var r_0 : f32 = light_0.position_0.w;
        if(((dot(_S25.xyz, v_0) + _S25.w) <= r_0))
        {
            _S3 = ((dot(_S28.xyz, v_0) + _S28.w) <= r_0);
        }
        else
        {
            _S3 = false;
        }
        if(_S3)
        {
            _S4 = ((dot(_S31.xyz, v_0) + _S31.w) <= r_0);
        }
        else
        {
            _S4 = false;
        }
        var _S36 : bool;
        if(_S4)
        {
            _S36 = ((dot(_S34.xyz, v_0) + _S34.w) <= r_0);
        }
        else
        {
            _S36 = false;
        }
        if(_S36)
        {
            var at_0 : u32 = atomicAdd(&(tileCount_0), u32(1));
            if((at_0 < u32(1024)))
            {
                tileLights_0[at_0] = l_1;
            }
        }
        l_1 = l_1 + u32(32);
    }
    workgroupBarrier();
    var _S37 : u32 = atomicLoad(&(tileCount_0));
    var _S38 : u32 = min(_S37, u32(1024));
    var _S39 : f32 = _S6 - _S17;
    var z0_0 : f32 = _S17 + _S39 * exp(f32(k_0) / _S7);
    var z1_0 : f32 = _S17 + _S39 * exp(f32(k_0 + u32(1)) / _S7);
    var _S40 : vec3<f32> = vec3<f32>(min(_S24 + _S23 * z0_0, _S24 + _S23 * z1_0), min(_S30 + _S29 * z0_0, _S30 + _S29 * z1_0), z0_0);
    var _S41 : vec3<f32> = vec3<f32>(max(_S27 + _S26 * z0_0, _S27 + _S26 * z1_0), max(_S33 + _S32 * z0_0, _S33 + _S32 * z1_0), z1_0);
    var base_0 : u32 = ((k_0 * _S22 + j_0) * _S19 + i_0) * u32(17);
    var kept_0 : array<u32, i32(16)>;
    var score_0 : array<f32, i32(16)>;
    var count_0 : u32 = u32(0);
    var t_0 : u32 = u32(0);
    loop
    {
        if((t_0 < u32(1024)))
        {
        }
        else
        {
            break;
        }
        if((t_0 >= _S38))
        {
            break;
        }
        var _S42 : u32 = min(tileLights_0[t_0], u32(1023));
        var light_1 : Light_0 = lightAt_0(_S42);
        var c_1 : vec3<f32> = light_1.position_0.xyz;
        var v_1 : vec3<f32> = vec3<f32>(dot(c_1, vec3<f32>(_S11, _S12, _S13)), dot(c_1, vec3<f32>(_S14, _S15, _S16)), dot(c_1, vec3<f32>(_S8, _S9, _S10)));
        var d_0 : vec3<f32> = v_1 - clamp(v_1, _S40, _S41);
        var d2_0 : f32 = dot(d_0, d_0);
        var _S43 : f32 = light_1.position_0.w;
        if((d2_0 > (_S43 * _S43)))
        {
            t_0 = t_0 + u32(1);
            continue;
        }
        var s_0 : f32 = max(light_1.color_0.x, max(light_1.color_0.y, light_1.color_0.z)) / max(d2_0, 1.0f);
        if(count_0 == u32(16))
        {
            _S3 = (s_0 <= (score_0[u32(15)]));
        }
        else
        {
            _S3 = false;
        }
        if(_S3)
        {
            t_0 = t_0 + u32(1);
            continue;
        }
        var _S44 : u32 = min(count_0, u32(15));
        var shift_0 : u32 = u32(0);
        var at_1 : u32 = _S44;
        loop
        {
            if((shift_0 < u32(16)))
            {
            }
            else
            {
                break;
            }
            if(at_1 == u32(0))
            {
                _S4 = true;
            }
            else
            {
                _S4 = !((score_0[at_1 - u32(1)]) < s_0);
            }
            if(_S4)
            {
                break;
            }
            var _S45 : u32 = at_1 - u32(1);
            kept_0[at_1] = kept_0[_S45];
            score_0[at_1] = score_0[_S45];
            shift_0 = shift_0 + u32(1);
            at_1 = _S45;
        }
        kept_0[at_1] = _S42;
        score_0[at_1] = s_0;
        count_0 = min(count_0 + u32(1), u32(16));
        t_0 = t_0 + u32(1);
    }
    t_0 = u32(0);
    loop
    {
        if((t_0 < u32(16)))
        {
        }
        else
        {
            break;
        }
        if((t_0 >= count_0))
        {
            break;
        }
        lightTable_0[(u32(65648) + (base_0 + u32(1) + t_0) * u32(4))/4] = kept_0[t_0];
        t_0 = t_0 + u32(1);
    }
    lightTable_0[(u32(65648) + base_0 * u32(4))/4] = count_0;
    return;
}

