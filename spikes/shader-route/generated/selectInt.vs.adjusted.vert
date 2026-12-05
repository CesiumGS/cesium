#version 300 es

precision highp float;
precision highp int;

struct vertexOutput_0_ {
    vec4 output_0_;
};

void main() {
    uint i_0_ = uint(gl_VertexID);
    vertexOutput_0_ _S1_ = vertexOutput_0_(vec4(0.0));
    _S1_ = vertexOutput_0_(vec4(((vec2(float(((i_0_ << 1u) & 2u)), float((i_0_ & 2u))) * vec2(2.0)) - vec2(1.0)), 0.0, 1.0));
    vertexOutput_0_ _e21 = _S1_;
    gl_Position = _e21.output_0_;
    gl_Position.yz = vec2(-gl_Position.y, gl_Position.z * 2.0 - gl_Position.w);
    return;
}

