#version 300 es

precision highp float;
precision highp int;

uniform uint naga_vs_first_instance;

struct SkyVarying_0_ {
    vec4 position_0_;
    uint group_0_;
};
flat out uint _vs2fs_location0;

void main() {
    uint i_0_ = uint(gl_VertexID);
    uint group_1_ = (uint(gl_InstanceID) + naga_vs_first_instance);
    SkyVarying_0_ out_0_ = SkyVarying_0_(vec4(0.0), 0u);
    out_0_.position_0_ = vec4(((vec2(float(((i_0_ << 1u) & 2u)), float((i_0_ & 2u))) * vec2(2.0)) - vec2(1.0)), 0.0, 1.0);
    out_0_.group_0_ = group_1_;
    SkyVarying_0_ _e23 = out_0_;
    gl_Position = _e23.position_0_;
    _vs2fs_location0 = _e23.group_0_;
    gl_Position.yz = vec2(-gl_Position.y, gl_Position.z * 2.0 - gl_Position.w);
    return;
}

