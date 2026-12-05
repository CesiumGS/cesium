// Generated from src/shaders/pick.slang by slangc 2026.22
// (scripts/slangBuild.mjs). Do not edit: change the .slang and regenerate.
struct PickParams_std140_0
{
    @align(16) pixel_0 : vec2<u32>,
    @align(8) pad_0 : vec2<u32>,
};

@binding(1) @group(0) var<uniform> params_0 : PickParams_std140_0;
@binding(0) @group(0) var ids_0 : texture_multisampled_2d<u32>;

@binding(2) @group(0) var<storage, read_write> result_0 : array<u32>;

@binding(3) @group(0) var depth_0 : texture_depth_multisampled_2d;

fn sameId_0( p_0 : vec2<i32>,  s_0 : i32,  id_0 : vec2<u32>,  bit_0 : u32) -> u32
{
    var _S1 : u32;
    if((all((((textureLoad((ids_0), (p_0), (s_0))).xy) == id_0))))
    {
        _S1 = bit_0;
    }
    else
    {
        _S1 = u32(0);
    }
    return _S1;
}

@compute
@workgroup_size(1, 1, 1)
fn main()
{
    var _S2 : vec2<i32> = vec2<i32>(params_0.pixel_0);
    var id_1 : vec2<u32> = (textureLoad((ids_0), (_S2), (i32(0)))).xy;
    result_0[i32(0)] = ((id_1.x) | ((((id_1.y) << (u32(16))))));
    result_0[i32(1)] = (bitcast<u32>(((textureLoad((depth_0), (_S2), (i32(0)))))));
    var width_0 : u32;
    var height_0 : u32;
    var samples_0 : u32;
    {var dim = textureDimensions((depth_0));((width_0)) = dim.x;((height_0)) = dim.y;((samples_0)) = textureNumSamples((depth_0));};
    const _S3 : vec3<u32> = vec3<u32>(u32(0), u32(0), u32(0));
    var others_0 : vec3<u32>;
    var same_0 : u32;
    if(samples_0 == u32(4))
    {
        var same_1 : u32 = (u32(1) | ((((((sameId_0(_S2, i32(1), id_1, u32(2))) | ((sameId_0(_S2, i32(2), id_1, u32(4)))))) | ((sameId_0(_S2, i32(3), id_1, u32(8))))))));
        others_0 = vec3<u32>((bitcast<u32>(((textureLoad((depth_0), (_S2), (i32(1))))))), (bitcast<u32>(((textureLoad((depth_0), (_S2), (i32(2))))))), (bitcast<u32>(((textureLoad((depth_0), (_S2), (i32(3))))))));
        same_0 = same_1;
    }
    else
    {
        others_0 = _S3;
        same_0 = u32(1);
    }
    result_0[i32(2)] = same_0;
    result_0[i32(3)] = u32(0);
    result_0[i32(4)] = others_0.x;
    result_0[i32(5)] = others_0.y;
    result_0[i32(6)] = others_0.z;
    return;
}

