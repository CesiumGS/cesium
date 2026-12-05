#version 300 es

precision highp float;
precision highp int;

struct Params_std140_0_ {
    ivec4 a_0_;
    ivec4 b_0_;
};
struct pixelOutput_0_ {
    vec4 output_0_;
};
layout(std140) uniform Params_std140_0_block_0Fragment { Params_std140_0_ _group_0_binding_0_fs; };

layout(location = 0) out vec4 _fs2p_location0;

void main() {
    vec4 frag_0_ = gl_FragCoord;
    pixelOutput_0_ _S1_ = pixelOutput_0_(vec4(0.0));
    ivec4 _e3 = _group_0_binding_0_fs.b_0_;
    ivec4 _e7 = _group_0_binding_0_fs.a_0_;
    _S1_ = pixelOutput_0_(vec4((vec2(mix(_e3.xy, _e7.xy, lessThan(frag_0_.xy, vec2(32.0, 32.0)))) / vec2(255.0)), 0.0, 1.0));
    pixelOutput_0_ _e24 = _S1_;
    _fs2p_location0 = _e24.output_0_;
    return;
}

