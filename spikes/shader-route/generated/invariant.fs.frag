#version 300 es

precision highp float;
precision highp int;

struct Out {
    vec4 position;
};
layout(location = 0) out vec4 _fs2p_location0;

void main() {
    _fs2p_location0 = vec4(0.25, 0.5, 0.75, 1.0);
    return;
}

