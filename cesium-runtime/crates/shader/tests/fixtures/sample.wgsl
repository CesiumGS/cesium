// A small vertex shader for the native program's test and CI's smoke step.
struct Uniforms { scale: f32 }
@group(0) @binding(0) var<uniform> u: Uniforms;

@vertex
fn vs(@location(0) position: vec2<f32>) -> @builtin(position) vec4<f32> {
  return vec4<f32>(position * u.scale, 0.0, 1.0);
}
