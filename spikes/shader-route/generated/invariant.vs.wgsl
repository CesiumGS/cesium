// Probe, in WGSL by hand: Slang 2026.22 writes no @invariant (tried with
// `precise`), so this asks only whether naga keeps it: GLSL's
// `invariant gl_Position`, which a depth prepass and an equal depth test
// across programs rely on.
struct Out {
  @invariant @builtin(position) position : vec4<f32>,
};

@vertex
fn vs(@builtin(vertex_index) i : u32) -> Out {
  let uv = vec2<f32>(f32((i << 1u) & 2u), f32(i & 2u));
  return Out(vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0));
}

@fragment
fn fs() -> @location(0) vec4<f32> {
  return vec4<f32>(0.25, 0.5, 0.75, 1.0);
}
