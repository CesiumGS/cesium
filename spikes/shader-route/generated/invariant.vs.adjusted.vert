#version 300 es

precision highp float;
precision highp int;

struct Out {
    vec4 position;
};
invariant gl_Position;

void main() {
    uint i = uint(gl_VertexID);
    vec2 uv = vec2(float(((i << 1u) & 2u)), float((i & 2u)));
    Out _tmp_return = Out(vec4(((uv * 2.0) - vec2(1.0)), 0.0, 1.0));
    gl_Position = _tmp_return.position;
    gl_Position.yz = vec2(-gl_Position.y, gl_Position.z * 2.0 - gl_Position.w);
    return;
}

