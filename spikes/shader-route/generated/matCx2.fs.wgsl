// Probe, in WGSL by hand (as a page's hook may be written): a mat3x2 in a
// uniform block. WGSL lays its columns 8 bytes apart; std140 lays a
// matrix's columns 16 apart, so a GLSL block that declares mat3x2 reads
// other bytes (naga's open issue on matCx2 in uniform blocks). Slang never
// writes this: it stores every matrix in a block as an array of vec4.
struct Params {
  m : mat3x2<f32>,
  after : vec4<f32>,
};
@group(0) @binding(0) var<uniform> params : Params;

@vertex
fn vs(@builtin(vertex_index) i : u32) -> @builtin(position) vec4<f32> {
  let uv = vec2<f32>(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn fs() -> @location(0) vec4<f32> {
  let v = params.m * vec3<f32>(1.0, 1.0, 1.0);
  return vec4<f32>(v, params.after.x, 1.0);
}
