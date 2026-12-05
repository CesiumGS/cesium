#version 300 es

precision highp float;
precision highp int;

struct Params {
    mat3x2 m;
    vec4 after;
};
layout(std140) uniform Params_block_0Fragment { Params _group_0_binding_0_fs; };

layout(location = 0) out vec4 _fs2p_location0;

void main() {
    mat3x2 _e2 = _group_0_binding_0_fs.m;
    vec2 v = (_e2 * vec3(1.0, 1.0, 1.0));
    float _e11 = _group_0_binding_0_fs.after.x;
    _fs2p_location0 = vec4(v, _e11, 1.0);
    return;
}

