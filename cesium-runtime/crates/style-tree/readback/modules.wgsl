// Written by cesium-runtime's style tree (crates/style-tree/src/readback.rs); don't edit.
// Every readback case's WGSL module, and the writer's output for a style with a fragment input.
// The shader module's tests run each through naga and the writer-output checks.
// ==== abs
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = abs(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== sign
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = sign(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== trunc
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = trunc(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== floor
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = floor(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== ceil
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = ceil(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== round
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = (trunc(v0) + trunc((v0 - trunc(v0)) * 2.0)); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== neg
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = (-v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== saturate
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = saturate(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== fract
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = fract(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== sqrt
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = sqrt(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== cbrt
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = (sign(v0) * pow(abs(v0), 0.33333334)); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== exp
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = exp(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== log
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = log(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== log2
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = log2(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== log10
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = (log(v0) * 0.4342945); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== sin
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = sin(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== cos
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = cos(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== tan
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = tan(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== asin
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = asin(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== acos
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = acos(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== atan
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = atan(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== sinh
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = select(sinh(v0), (v0 * (1.0 + (v0 * v0) / 6.0 * (1.0 + (v0 * v0) / 20.0 * (1.0 + (v0 * v0) / 42.0)))), (abs(v0) < 0.5)); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== cosh
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = cosh(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== tanh
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = select(tanh(v0), (v0 * (1.0 - (v0 * v0) / 3.0 * (1.0 - 2.0 * (v0 * v0) / 5.0 * (1.0 - 17.0 * (v0 * v0) / 42.0)))), (abs(v0) < 0.1)); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== asinh
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = select((sign(v0) * log(select((2.0 * abs(v0)), (abs(v0) + sqrt(((v0 * v0) + 1.0))), (abs(v0) < 1e18)))), (v0 * (1.0 + ((v0 * v0) * (-0.16666667 + ((v0 * v0) * (0.075 + ((v0 * v0) * (-0.04464286 + ((v0 * v0) * (0.030381944 + ((v0 * v0) * (-0.022372158 + ((v0 * v0) * (0.017352764 + ((v0 * v0) * (-0.013964844 + ((v0 * v0) * (0.011551801 + ((v0 * v0) * (-0.009761609 + ((v0 * v0) * (0.008390335 + ((v0 * v0) * -0.007312526))))))))))))))))))))))), (abs(v0) < 0.5)); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== acosh
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = select(log(select((2.0 * v0), (v0 + sqrt(((v0 - 1.0) * (v0 + 1.0)))), (v0 < 1e18))), (sqrt((2.0 * (v0 - 1.0))) * (1.0 + (((v0 - 1.0) * 0.5) * (-0.16666667 + (((v0 - 1.0) * 0.5) * (0.075 + (((v0 - 1.0) * 0.5) * (-0.04464286 + (((v0 - 1.0) * 0.5) * (0.030381944 + (((v0 - 1.0) * 0.5) * (-0.022372158 + (((v0 - 1.0) * 0.5) * (0.017352764 + (((v0 - 1.0) * 0.5) * (-0.013964844 + (((v0 - 1.0) * 0.5) * (0.011551801 + (((v0 - 1.0) * 0.5) * (-0.009761609 + (((v0 - 1.0) * 0.5) * (0.008390335 + (((v0 - 1.0) * 0.5) * -0.007312526))))))))))))))))))))))), (v0 < 1.5)); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== atanh
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = select((0.5 * log(((1.0 + v0) / (1.0 - v0)))), (v0 * (1.0 + ((v0 * v0) * (0.33333334 + ((v0 * v0) * (0.2 + ((v0 * v0) * (0.14285715 + ((v0 * v0) * (0.11111111 + ((v0 * v0) * (0.09090909 + ((v0 * v0) * (0.07692308 + ((v0 * v0) * 0.06666667))))))))))))))), (abs(v0) < 0.33333334)); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== expm1
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = select((exp(v0) - 1.0), (v0 * (1.0 + (v0 * (0.5 + (v0 * (0.16666667 + (v0 * (0.041666668 + (v0 * (0.008333334 + (v0 * (0.0013888889 + (v0 * (0.0001984127 + (v0 * (2.4801588e-5 + (v0 * 2.7557319e-6))))))))))))))))), (abs(v0) < 0.5)); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== log1p
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = select(log((1.0 + v0)), ((2.0 * (v0 / (2.0 + v0))) * (1.0 + (((v0 / (2.0 + v0)) * (v0 / (2.0 + v0))) * (0.33333334 + (((v0 / (2.0 + v0)) * (v0 / (2.0 + v0))) * (0.2 + (((v0 / (2.0 + v0)) * (v0 / (2.0 + v0))) * (0.14285715 + (((v0 / (2.0 + v0)) * (v0 / (2.0 + v0))) * (0.11111111 + (((v0 / (2.0 + v0)) * (v0 / (2.0 + v0))) * (0.09090909 + (((v0 / (2.0 + v0)) * (v0 / (2.0 + v0))) * (0.07692308 + (((v0 / (2.0 + v0)) * (v0 / (2.0 + v0))) * 0.06666667))))))))))))))), (abs((v0 - 0.25)) < 0.75)); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== add
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = (v0 + v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== sub
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = (v0 - v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== mul
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = (v0 * v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== div
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = (v0 / v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== rem
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = (v0 % v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== hypot
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = (max(abs(v0), abs(v1)) * sqrt((1.0 + (min((min(abs(v0), abs(v1)) / select(max(abs(v0), abs(v1)), 1.0, (max(abs(v0), abs(v1)) < 1.1754944e-38))), 1.0) * min((min(abs(v0), abs(v1)) / select(max(abs(v0), abs(v1)), 1.0, (max(abs(v0), abs(v1)) < 1.1754944e-38))), 1.0))))); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== min
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = min(v0, v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== max
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = max(v0, v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== atan2
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = atan2(v0, v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== pow
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = select((pow(abs(v0), v1) * select(1.0, -1.0, (v0 < 0.0) & (fract(v1 * 0.5) != 0.0))), 1.0, (v1 == 0.0)); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== lt
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> bool {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = (v0 < v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r0);
}

// ==== le
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> bool {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = (v0 <= v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r0);
}

// ==== gt
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> bool {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = (v0 > v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r0);
}

// ==== ge
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> bool {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = (v0 >= v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r0);
}

// ==== eq
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> bool {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = (v0 == v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r0);
}

// ==== ne
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> bool {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = (v0 != v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r0);
}

// ==== clamp
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
@group(0) @binding(2) var<storage, read> style_t_c: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = style_t_c[min(style_feature, arrayLength(&style_t_c) - 1u)]; // %2
  let v3 = min(max(v0, min(v1, v2)), max(v1, v2)); // %3
  return v3;
}
@group(0) @binding(3) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== mix
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
@group(0) @binding(2) var<storage, read> style_t_c: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = style_t_c[min(style_feature, arrayLength(&style_t_c) - 1u)]; // %2
  let v3 = ((1.0 - v2) * v0 + v2 * v1); // %3
  return v3;
}
@group(0) @binding(3) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== smoothStep
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
@group(0) @binding(2) var<storage, read> style_t_c: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = style_t_c[min(style_feature, arrayLength(&style_t_c) - 1u)]; // %2
  let v3 = (clamp((v2 - min(v0, v1)) / abs(v1 - v0), 0.0, 1.0) * clamp((v2 - min(v0, v1)) / abs(v1 - v0), 0.0, 1.0) * (3.0 - 2.0 * clamp((v2 - min(v0, v1)) / abs(v1 - v0), 0.0, 1.0))); // %3
  return v3;
}
@group(0) @binding(3) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== add:float3
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> vec3f {
  let v0 = vec3f(style_t_a[min(style_feature * 3u + 0u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 1u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 2u, arrayLength(&style_t_a) - 1u)]); // %0
  let v1 = vec3f(style_t_b[min(style_feature * 3u + 0u, arrayLength(&style_t_b) - 1u)], style_t_b[min(style_feature * 3u + 1u, arrayLength(&style_t_b) - 1u)], style_t_b[min(style_feature * 3u + 2u, arrayLength(&style_t_b) - 1u)]); // %1
  let v2 = (v0 + v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 3u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 3u + 0u, arrayLength(&style_k_out) - 1u)] = r0.x;
  style_k_out[min(i * 3u + 1u, arrayLength(&style_k_out) - 1u)] = r0.y;
  style_k_out[min(i * 3u + 2u, arrayLength(&style_k_out) - 1u)] = r0.z;
}

// ==== clamp:float3
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
@group(0) @binding(2) var<storage, read> style_t_c: array<f32>;
fn style_out_r(style_feature: u32) -> vec3f {
  let v0 = vec3f(style_t_a[min(style_feature * 3u + 0u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 1u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 2u, arrayLength(&style_t_a) - 1u)]); // %0
  let v1 = vec3f(style_t_b[min(style_feature * 3u + 0u, arrayLength(&style_t_b) - 1u)], style_t_b[min(style_feature * 3u + 1u, arrayLength(&style_t_b) - 1u)], style_t_b[min(style_feature * 3u + 2u, arrayLength(&style_t_b) - 1u)]); // %1
  let v2 = vec3f(style_t_c[min(style_feature * 3u + 0u, arrayLength(&style_t_c) - 1u)], style_t_c[min(style_feature * 3u + 1u, arrayLength(&style_t_c) - 1u)], style_t_c[min(style_feature * 3u + 2u, arrayLength(&style_t_c) - 1u)]); // %2
  let v3 = min(max(v0, min(v1, v2)), max(v1, v2)); // %3
  return v3;
}
@group(0) @binding(3) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 3u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 3u + 0u, arrayLength(&style_k_out) - 1u)] = r0.x;
  style_k_out[min(i * 3u + 1u, arrayLength(&style_k_out) - 1u)] = r0.y;
  style_k_out[min(i * 3u + 2u, arrayLength(&style_k_out) - 1u)] = r0.z;
}

// ==== length:float3
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = vec3f(style_t_a[min(style_feature * 3u + 0u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 1u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 2u, arrayLength(&style_t_a) - 1u)]); // %0
  let v1 = length(v0); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== dot:float3
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = vec3f(style_t_a[min(style_feature * 3u + 0u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 1u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 2u, arrayLength(&style_t_a) - 1u)]); // %0
  let v1 = vec3f(style_t_b[min(style_feature * 3u + 0u, arrayLength(&style_t_b) - 1u)], style_t_b[min(style_feature * 3u + 1u, arrayLength(&style_t_b) - 1u)], style_t_b[min(style_feature * 3u + 2u, arrayLength(&style_t_b) - 1u)]); // %1
  let v2 = dot(v0, v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== cross:float3
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> vec3f {
  let v0 = vec3f(style_t_a[min(style_feature * 3u + 0u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 1u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 2u, arrayLength(&style_t_a) - 1u)]); // %0
  let v1 = vec3f(style_t_b[min(style_feature * 3u + 0u, arrayLength(&style_t_b) - 1u)], style_t_b[min(style_feature * 3u + 1u, arrayLength(&style_t_b) - 1u)], style_t_b[min(style_feature * 3u + 2u, arrayLength(&style_t_b) - 1u)]); // %1
  let v2 = cross(v0, v1); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 3u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 3u + 0u, arrayLength(&style_k_out) - 1u)] = r0.x;
  style_k_out[min(i * 3u + 1u, arrayLength(&style_k_out) - 1u)] = r0.y;
  style_k_out[min(i * 3u + 2u, arrayLength(&style_k_out) - 1u)] = r0.z;
}

// ==== normalize:float3
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> vec3f {
  let v0 = vec3f(style_t_a[min(style_feature * 3u + 0u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 1u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 2u, arrayLength(&style_t_a) - 1u)]); // %0
  let v1 = select(vec3f(0.0), (v0 / length(v0)), (length(v0) > 0.0)); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 3u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 3u + 0u, arrayLength(&style_k_out) - 1u)] = r0.x;
  style_k_out[min(i * 3u + 1u, arrayLength(&style_k_out) - 1u)] = r0.y;
  style_k_out[min(i * 3u + 2u, arrayLength(&style_k_out) - 1u)] = r0.z;
}

// ==== extract.y:float3
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = vec3f(style_t_a[min(style_feature * 3u + 0u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 1u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 2u, arrayLength(&style_t_a) - 1u)]); // %0
  let v1 = v0.y; // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== asinh:float3
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
fn style_out_r(style_feature: u32) -> vec3f {
  let v0 = vec3f(style_t_a[min(style_feature * 3u + 0u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 1u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 2u, arrayLength(&style_t_a) - 1u)]); // %0
  let v1 = select((sign(v0) * log(select((vec3f(2.0) * abs(v0)), (abs(v0) + sqrt(((v0 * v0) + vec3f(1.0)))), (abs(v0) < vec3f(1e18))))), (v0 * (vec3f(1.0) + ((v0 * v0) * (vec3f(-0.16666667) + ((v0 * v0) * (vec3f(0.075) + ((v0 * v0) * (vec3f(-0.04464286) + ((v0 * v0) * (vec3f(0.030381944) + ((v0 * v0) * (vec3f(-0.022372158) + ((v0 * v0) * (vec3f(0.017352764) + ((v0 * v0) * (vec3f(-0.013964844) + ((v0 * v0) * (vec3f(0.011551801) + ((v0 * v0) * (vec3f(-0.009761609) + ((v0 * v0) * (vec3f(0.008390335) + ((v0 * v0) * vec3f(-0.007312526)))))))))))))))))))))))), (abs(v0) < vec3f(0.5))); // %1
  return v1;
}
@group(0) @binding(1) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 3u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 3u + 0u, arrayLength(&style_k_out) - 1u)] = r0.x;
  style_k_out[min(i * 3u + 1u, arrayLength(&style_k_out) - 1u)] = r0.y;
  style_k_out[min(i * 3u + 2u, arrayLength(&style_k_out) - 1u)] = r0.z;
}

// ==== pow:float3
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
fn style_out_r(style_feature: u32) -> vec3f {
  let v0 = vec3f(style_t_a[min(style_feature * 3u + 0u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 1u, arrayLength(&style_t_a) - 1u)], style_t_a[min(style_feature * 3u + 2u, arrayLength(&style_t_a) - 1u)]); // %0
  let v1 = vec3f(style_t_b[min(style_feature * 3u + 0u, arrayLength(&style_t_b) - 1u)], style_t_b[min(style_feature * 3u + 1u, arrayLength(&style_t_b) - 1u)], style_t_b[min(style_feature * 3u + 2u, arrayLength(&style_t_b) - 1u)]); // %1
  let v2 = select((pow(abs(v0), v1) * select(vec3f(1.0), vec3f(-1.0), (v0 < vec3f(0.0)) & (fract(v1 * vec3f(0.5)) != vec3f(0.0)))), vec3f(1.0), (v1 == vec3f(0.0))); // %2
  return v2;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 3u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 3u + 0u, arrayLength(&style_k_out) - 1u)] = r0.x;
  style_k_out[min(i * 3u + 1u, arrayLength(&style_k_out) - 1u)] = r0.y;
  style_k_out[min(i * 3u + 2u, arrayLength(&style_k_out) - 1u)] = r0.z;
}

// ==== and, or, not, eq on bools
@group(0) @binding(0) var<storage, read> style_t_p: array<u32>;
@group(0) @binding(1) var<storage, read> style_t_q: array<u32>;
fn style_out_and(style_feature: u32) -> bool {
  let v0 = (((style_t_p[min((style_feature >> 5u), arrayLength(&style_t_p) - 1u)] >> (style_feature & 31u)) & 1u) != 0u); // %0
  let v1 = (((style_t_q[min((style_feature >> 5u), arrayLength(&style_t_q) - 1u)] >> (style_feature & 31u)) & 1u) != 0u); // %1
  let v2 = (v0 && v1); // %2
  return v2;
}
fn style_out_or(style_feature: u32) -> bool {
  let v0 = (((style_t_p[min((style_feature >> 5u), arrayLength(&style_t_p) - 1u)] >> (style_feature & 31u)) & 1u) != 0u); // %0
  let v1 = (((style_t_q[min((style_feature >> 5u), arrayLength(&style_t_q) - 1u)] >> (style_feature & 31u)) & 1u) != 0u); // %1
  let v3 = (v0 || v1); // %3
  return v3;
}
fn style_out_not(style_feature: u32) -> bool {
  let v0 = (((style_t_p[min((style_feature >> 5u), arrayLength(&style_t_p) - 1u)] >> (style_feature & 31u)) & 1u) != 0u); // %0
  let v4 = (!v0); // %4
  return v4;
}
fn style_out_same(style_feature: u32) -> bool {
  let v0 = (((style_t_p[min((style_feature >> 5u), arrayLength(&style_t_p) - 1u)] >> (style_feature & 31u)) & 1u) != 0u); // %0
  let v1 = (((style_t_q[min((style_feature >> 5u), arrayLength(&style_t_q) - 1u)] >> (style_feature & 31u)) & 1u) != 0u); // %1
  let v5 = (v0 == v1); // %5
  return v5;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 4u) { return; }
  let r0 = style_out_and(i);
  style_k_out[min(i * 4u + 0u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r0);
  let r1 = style_out_or(i);
  style_k_out[min(i * 4u + 1u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r1);
  let r2 = style_out_not(i);
  style_k_out[min(i * 4u + 2u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r2);
  let r3 = style_out_same(i);
  style_k_out[min(i * 4u + 3u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r3);
}

// ==== select
@group(0) @binding(0) var<storage, read> style_t_a: array<f32>;
@group(0) @binding(1) var<storage, read> style_t_b: array<f32>;
@group(0) @binding(2) var<storage, read> style_t_c: array<f32>;
fn style_out_r(style_feature: u32) -> f32 {
  let v0 = style_t_a[min(style_feature, arrayLength(&style_t_a) - 1u)]; // %0
  let v1 = style_t_b[min(style_feature, arrayLength(&style_t_b) - 1u)]; // %1
  let v2 = style_t_c[min(style_feature, arrayLength(&style_t_c) - 1u)]; // %2
  let v3 = 0.0; // %3
  let v4 = (v2 > v3); // %4
  let v5 = select(v1, v0, v4); // %5
  return v5;
}
@group(0) @binding(3) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_r(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== intToFloat, boolToFloat, an int literal
struct style_Uniforms { k: array<vec4f, 1> }
@group(0) @binding(0) var<uniform> style_u: style_Uniforms;
@group(0) @binding(1) var<storage, read> style_t_n: array<i32>;
@group(0) @binding(2) var<storage, read> style_t_flag: array<u32>;
fn style_out_both(style_feature: u32) -> vec2f {
  let v0 = style_t_n[min(style_feature, arrayLength(&style_t_n) - 1u)]; // %0
  let v1 = (((style_t_flag[min((style_feature >> 5u), arrayLength(&style_t_flag) - 1u)] >> (style_feature & 31u)) & 1u) != 0u); // %1
  let v2 = f32(v0); // %2
  let v3 = select(0.0, 1.0, v1); // %3
  let v4 = vec2f(v2, v3); // %4
  return v4;
}
fn style_out_is7(style_feature: u32) -> bool {
  let v0 = style_t_n[min(style_feature, arrayLength(&style_t_n) - 1u)]; // %0
  let v5 = i32(style_u.k[0].x); // %5
  let v6 = (v0 == v5); // %6
  return v6;
}
fn style_out_n(style_feature: u32) -> i32 {
  let v0 = style_t_n[min(style_feature, arrayLength(&style_t_n) - 1u)]; // %0
  return v0;
}
@group(0) @binding(3) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 4u) { return; }
  let r0 = style_out_both(i);
  style_k_out[min(i * 4u + 0u, arrayLength(&style_k_out) - 1u)] = r0.x;
  style_k_out[min(i * 4u + 1u, arrayLength(&style_k_out) - 1u)] = r0.y;
  let r1 = style_out_is7(i);
  style_k_out[min(i * 4u + 2u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r1);
  let r2 = style_out_n(i);
  style_k_out[min(i * 4u + 3u, arrayLength(&style_k_out) - 1u)] = f32(r2);
}

// ==== style: a color ramp by height
struct style_Uniforms { k: array<vec4f, 6> }
@group(0) @binding(0) var<uniform> style_u: style_Uniforms;
@group(0) @binding(1) var<storage, read> style_t_height: array<f32>;
fn style_out_color(style_feature: u32) -> vec3f {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let v1 = style_u.k[0].x; // %1
  let v2 = style_u.k[1].x; // %2
  let v3 = (clamp((v0 - min(v1, v2)) / abs(v2 - v1), 0.0, 1.0) * clamp((v0 - min(v1, v2)) / abs(v2 - v1), 0.0, 1.0) * (3.0 - 2.0 * clamp((v0 - min(v1, v2)) / abs(v2 - v1), 0.0, 1.0))); // %3
  let v4 = style_u.k[2].xyz; // %4
  let v5 = style_u.k[3].xyz; // %5
  let v6 = vec3f(v3, v3, v3); // %6
  let v7 = ((vec3f(1.0) - v6) * v4 + v6 * v5); // %7
  return v7;
}
fn style_out_show(style_feature: u32) -> bool {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let v8 = style_u.k[4].x; // %8
  let v9 = (v0 >= v8); // %9
  return v9;
}
fn style_out_size(style_feature: u32) -> f32 {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let v1 = style_u.k[0].x; // %1
  let v2 = style_u.k[1].x; // %2
  let v3 = (clamp((v0 - min(v1, v2)) / abs(v2 - v1), 0.0, 1.0) * clamp((v0 - min(v1, v2)) / abs(v2 - v1), 0.0, 1.0) * (3.0 - 2.0 * clamp((v0 - min(v1, v2)) / abs(v2 - v1), 0.0, 1.0))); // %3
  let v10 = select(log((1.0 + v3)), ((2.0 * (v3 / (2.0 + v3))) * (1.0 + (((v3 / (2.0 + v3)) * (v3 / (2.0 + v3))) * (0.33333334 + (((v3 / (2.0 + v3)) * (v3 / (2.0 + v3))) * (0.2 + (((v3 / (2.0 + v3)) * (v3 / (2.0 + v3))) * (0.14285715 + (((v3 / (2.0 + v3)) * (v3 / (2.0 + v3))) * (0.11111111 + (((v3 / (2.0 + v3)) * (v3 / (2.0 + v3))) * (0.09090909 + (((v3 / (2.0 + v3)) * (v3 / (2.0 + v3))) * (0.07692308 + (((v3 / (2.0 + v3)) * (v3 / (2.0 + v3))) * 0.06666667))))))))))))))), (abs((v3 - 0.25)) < 0.75)); // %10
  let v11 = style_u.k[5].x; // %11
  let v12 = (v10 * v11); // %12
  return v12;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 5u) { return; }
  let r0 = style_out_color(i);
  style_k_out[min(i * 5u + 0u, arrayLength(&style_k_out) - 1u)] = r0.x;
  style_k_out[min(i * 5u + 1u, arrayLength(&style_k_out) - 1u)] = r0.y;
  style_k_out[min(i * 5u + 2u, arrayLength(&style_k_out) - 1u)] = r0.z;
  let r1 = style_out_show(i);
  style_k_out[min(i * 5u + 3u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r1);
  let r2 = style_out_size(i);
  style_k_out[min(i * 5u + 4u, arrayLength(&style_k_out) - 1u)] = r2;
}

// ==== style: string ids
struct style_Uniforms { k: array<vec4f, 2> }
@group(0) @binding(0) var<uniform> style_u: style_Uniforms;
@group(0) @binding(1) var<storage, read> style_t_kind: array<i32>;
fn style_out_show(style_feature: u32) -> bool {
  let v0 = style_t_kind[min(style_feature, arrayLength(&style_t_kind) - 1u)]; // %0
  let v1 = i32(style_u.k[0].x); // %1
  let v2 = i32(style_u.k[1].x); // %2
  let v3 = (v0 == v1); // %3
  let v4 = (v0 != v2); // %4
  let v5 = (v3 && v4); // %5
  return v5;
}
fn style_out_category(style_feature: u32) -> f32 {
  let v0 = style_t_kind[min(style_feature, arrayLength(&style_t_kind) - 1u)]; // %0
  let v1 = i32(style_u.k[0].x); // %1
  let v3 = (v0 == v1); // %3
  let v6 = 1.0; // %6
  let v7 = 2.0; // %7
  let v8 = select(v7, v6, v3); // %8
  return v8;
}
fn style_out_kind(style_feature: u32) -> i32 {
  let v0 = style_t_kind[min(style_feature, arrayLength(&style_t_kind) - 1u)]; // %0
  return v0;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 3u) { return; }
  let r0 = style_out_show(i);
  style_k_out[min(i * 3u + 0u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r0);
  let r1 = style_out_category(i);
  style_k_out[min(i * 3u + 1u, arrayLength(&style_k_out) - 1u)] = r1;
  let r2 = style_out_kind(i);
  style_k_out[min(i * 3u + 2u, arrayLength(&style_k_out) - 1u)] = f32(r2);
}

// ==== style: missing values
@group(0) @binding(0) var<storage, read> style_t_height: array<f32>;
@group(0) @binding(1) var<storage, read> style_v_height: array<u32>;
@group(0) @binding(2) var<storage, read> style_t_floors: array<i32>;
@group(0) @binding(3) var<storage, read> style_v_floors: array<u32>;
fn style_out_best(style_feature: u32) -> f32 {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let p0 = (((style_v_height[min((style_feature >> 5u), arrayLength(&style_v_height) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v1 = style_t_floors[min(style_feature, arrayLength(&style_t_floors) - 1u)]; // %1
  let p1 = (((style_v_floors[min((style_feature >> 5u), arrayLength(&style_v_floors) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v2 = 3.0; // %2
  let v3 = f32(v1); // %3
  let p3 = p1;
  let v4 = (v2 * v3); // %4
  let p4 = p3;
  let v5 = select(v4, v0, p0); // %5
  let p5 = (p0 || p4);
  return v5;
}
fn style_out_best_present(style_feature: u32) -> bool {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let p0 = (((style_v_height[min((style_feature >> 5u), arrayLength(&style_v_height) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v1 = style_t_floors[min(style_feature, arrayLength(&style_t_floors) - 1u)]; // %1
  let p1 = (((style_v_floors[min((style_feature >> 5u), arrayLength(&style_v_floors) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v2 = 3.0; // %2
  let v3 = f32(v1); // %3
  let p3 = p1;
  let v4 = (v2 * v3); // %4
  let p4 = p3;
  let v5 = select(v4, v0, p0); // %5
  let p5 = (p0 || p4);
  return p5;
}
fn style_out_height(style_feature: u32) -> f32 {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let p0 = (((style_v_height[min((style_feature >> 5u), arrayLength(&style_v_height) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v1 = style_t_floors[min(style_feature, arrayLength(&style_t_floors) - 1u)]; // %1
  let p1 = (((style_v_floors[min((style_feature >> 5u), arrayLength(&style_v_floors) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v2 = 3.0; // %2
  let v3 = f32(v1); // %3
  let p3 = p1;
  let v4 = (v2 * v3); // %4
  let p4 = p3;
  let v5 = select(v4, v0, p0); // %5
  let p5 = (p0 || p4);
  let v6 = 0.0; // %6
  let v7 = select(v6, v5, p5); // %7
  return v7;
}
fn style_out_doubled(style_feature: u32) -> f32 {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let p0 = (((style_v_height[min((style_feature >> 5u), arrayLength(&style_v_height) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v8 = (v0 + v0); // %8
  let p8 = p0 && p0;
  return v8;
}
fn style_out_doubled_present(style_feature: u32) -> bool {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let p0 = (((style_v_height[min((style_feature >> 5u), arrayLength(&style_v_height) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v8 = (v0 + v0); // %8
  let p8 = p0 && p0;
  return p8;
}
fn style_out_unknown(style_feature: u32) -> bool {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let p0 = (((style_v_height[min((style_feature >> 5u), arrayLength(&style_v_height) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v9 = (!p0); // %9
  return v9;
}
fn style_out_pick(style_feature: u32) -> f32 {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let p0 = (((style_v_height[min((style_feature >> 5u), arrayLength(&style_v_height) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v1 = style_t_floors[min(style_feature, arrayLength(&style_t_floors) - 1u)]; // %1
  let p1 = (((style_v_floors[min((style_feature >> 5u), arrayLength(&style_v_floors) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v2 = 3.0; // %2
  let v3 = f32(v1); // %3
  let p3 = p1;
  let v4 = (v2 * v3); // %4
  let p4 = p3;
  let v10 = (v0 > v2); // %10
  let p10 = p0;
  let v11 = select(v4, v0, v10); // %11
  let p11 = (p10 && select(p4, p0, v10));
  return v11;
}
fn style_out_pick_present(style_feature: u32) -> bool {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let p0 = (((style_v_height[min((style_feature >> 5u), arrayLength(&style_v_height) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v1 = style_t_floors[min(style_feature, arrayLength(&style_t_floors) - 1u)]; // %1
  let p1 = (((style_v_floors[min((style_feature >> 5u), arrayLength(&style_v_floors) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v2 = 3.0; // %2
  let v3 = f32(v1); // %3
  let p3 = p1;
  let v4 = (v2 * v3); // %4
  let p4 = p3;
  let v10 = (v0 > v2); // %10
  let p10 = p0;
  let v11 = select(v4, v0, v10); // %11
  let p11 = (p10 && select(p4, p0, v10));
  return p11;
}
@group(0) @binding(4) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 8u) { return; }
  let r0 = style_out_best(i);
  style_k_out[min(i * 8u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
  style_k_out[min(i * 8u + 1u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, style_out_best_present(i));
  let r1 = style_out_height(i);
  style_k_out[min(i * 8u + 2u, arrayLength(&style_k_out) - 1u)] = r1;
  let r2 = style_out_doubled(i);
  style_k_out[min(i * 8u + 3u, arrayLength(&style_k_out) - 1u)] = r2;
  style_k_out[min(i * 8u + 4u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, style_out_doubled_present(i));
  let r3 = style_out_unknown(i);
  style_k_out[min(i * 8u + 5u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r3);
  let r4 = style_out_pick(i);
  style_k_out[min(i * 8u + 6u, arrayLength(&style_k_out) - 1u)] = r4;
  style_k_out[min(i * 8u + 7u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, style_out_pick_present(i));
}

// ==== style: a uniform input
struct style_Uniforms { k: array<vec4f, 3> }
@group(0) @binding(0) var<uniform> style_u: style_Uniforms;
@group(0) @binding(1) var<storage, read> style_t_phase: array<f32>;
fn style_out_pulse(style_feature: u32) -> f32 {
  let v0 = style_u.k[0].x; // %0
  let v1 = style_t_phase[min(style_feature, arrayLength(&style_t_phase) - 1u)]; // %1
  let v2 = (v0 + v1); // %2
  let v3 = sin(v2); // %3
  let v4 = style_u.k[2].xyzw; // %4
  let v5 = v4.w; // %5
  let v6 = (v3 * v5); // %6
  let v7 = (style_u.k[1].x != 0.0); // %7
  let v8 = select(v5, v6, v7); // %8
  return v8;
}
@group(0) @binding(2) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 1u) { return; }
  let r0 = style_out_pulse(i);
  style_k_out[min(i * 1u + 0u, arrayLength(&style_k_out) - 1u)] = r0;
}

// ==== large scene: a feature-rate style that reads time
struct style_Uniforms { k: array<vec4f, 10> }
@group(0) @binding(0) var<uniform> style_u: style_Uniforms;
@group(0) @binding(1) var<storage, read> style_t_height: array<f32>;
@group(0) @binding(2) var<storage, read> style_t_phase: array<f32>;
fn style_out_color(style_feature: u32) -> vec4f {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let v1 = style_t_phase[min(style_feature, arrayLength(&style_t_phase) - 1u)]; // %1
  let v2 = style_u.k[0].x; // %2
  let v3 = style_u.k[1].x; // %3
  let v4 = style_u.k[2].x; // %4
  let v5 = (clamp((v0 - min(v3, v4)) / abs(v4 - v3), 0.0, 1.0) * clamp((v0 - min(v3, v4)) / abs(v4 - v3), 0.0, 1.0) * (3.0 - 2.0 * clamp((v0 - min(v3, v4)) / abs(v4 - v3), 0.0, 1.0))); // %5
  let v6 = style_u.k[3].xyz; // %6
  let v7 = style_u.k[4].xyz; // %7
  let v8 = vec3f(v5, v5, v5); // %8
  let v9 = ((vec3f(1.0) - v8) * v6 + v8 * v7); // %9
  let v10 = style_u.k[5].x; // %10
  let v11 = (v2 * v10); // %11
  let v12 = (v1 + v11); // %12
  let v13 = fract(v12); // %13
  let v14 = style_u.k[6].x; // %14
  let v15 = (v13 - v14); // %15
  let v16 = style_u.k[7].x; // %16
  let v17 = (v15 * v16); // %17
  let v18 = sin(v17); // %18
  let v19 = (v14 * v18); // %19
  let v20 = (v14 + v19); // %20
  let v21 = style_u.k[8].x; // %21
  let v22 = 1.0; // %22
  let v23 = ((1.0 - v20) * v21 + v20 * v22); // %23
  let v24 = v9.x; // %24
  let v25 = v9.y; // %25
  let v26 = v9.z; // %26
  let v27 = vec4f(v24, v25, v26, v23); // %27
  return v27;
}
fn style_out_show(style_feature: u32) -> bool {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let v28 = style_u.k[9].x; // %28
  let v29 = (v0 >= v28); // %29
  return v29;
}
fn style_out_size(style_feature: u32) -> f32 {
  let v0 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %0
  let v1 = style_t_phase[min(style_feature, arrayLength(&style_t_phase) - 1u)]; // %1
  let v2 = style_u.k[0].x; // %2
  let v3 = style_u.k[1].x; // %3
  let v4 = style_u.k[2].x; // %4
  let v5 = (clamp((v0 - min(v3, v4)) / abs(v4 - v3), 0.0, 1.0) * clamp((v0 - min(v3, v4)) / abs(v4 - v3), 0.0, 1.0) * (3.0 - 2.0 * clamp((v0 - min(v3, v4)) / abs(v4 - v3), 0.0, 1.0))); // %5
  let v10 = style_u.k[5].x; // %10
  let v11 = (v2 * v10); // %11
  let v12 = (v1 + v11); // %12
  let v13 = fract(v12); // %13
  let v14 = style_u.k[6].x; // %14
  let v15 = (v13 - v14); // %15
  let v16 = style_u.k[7].x; // %16
  let v17 = (v15 * v16); // %17
  let v18 = sin(v17); // %18
  let v19 = (v14 * v18); // %19
  let v20 = (v14 + v19); // %20
  let v30 = select(log((1.0 + v5)), ((2.0 * (v5 / (2.0 + v5))) * (1.0 + (((v5 / (2.0 + v5)) * (v5 / (2.0 + v5))) * (0.33333334 + (((v5 / (2.0 + v5)) * (v5 / (2.0 + v5))) * (0.2 + (((v5 / (2.0 + v5)) * (v5 / (2.0 + v5))) * (0.14285715 + (((v5 / (2.0 + v5)) * (v5 / (2.0 + v5))) * (0.11111111 + (((v5 / (2.0 + v5)) * (v5 / (2.0 + v5))) * (0.09090909 + (((v5 / (2.0 + v5)) * (v5 / (2.0 + v5))) * (0.07692308 + (((v5 / (2.0 + v5)) * (v5 / (2.0 + v5))) * 0.06666667))))))))))))))), (abs((v5 - 0.25)) < 0.75)); // %30
  let v31 = 2.0; // %31
  let v32 = (v30 * v31); // %32
  let v33 = (v14 * v20); // %33
  let v34 = (v32 + v33); // %34
  return v34;
}
@group(0) @binding(3) var<storage, read_write> style_k_out: array<f32>;
@compute @workgroup_size(64) fn style_k_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= arrayLength(&style_k_out) / 6u) { return; }
  let r0 = style_out_color(i);
  style_k_out[min(i * 6u + 0u, arrayLength(&style_k_out) - 1u)] = r0.x;
  style_k_out[min(i * 6u + 1u, arrayLength(&style_k_out) - 1u)] = r0.y;
  style_k_out[min(i * 6u + 2u, arrayLength(&style_k_out) - 1u)] = r0.z;
  style_k_out[min(i * 6u + 3u, arrayLength(&style_k_out) - 1u)] = r0.w;
  let r1 = style_out_show(i);
  style_k_out[min(i * 6u + 4u, arrayLength(&style_k_out) - 1u)] = select(0.0, 1.0, r1);
  let r2 = style_out_size(i);
  style_k_out[min(i * 6u + 5u, arrayLength(&style_k_out) - 1u)] = r2;
}

// ==== writer output: a fragment input
struct style_Uniforms { k: array<vec4f, 1> }
@group(0) @binding(0) var<uniform> style_u: style_Uniforms;
@group(0) @binding(1) var<storage, read> style_t_height: array<f32>;
@group(0) @binding(2) var<storage, read> style_v_height: array<u32>;
fn style_out_glow(style_feature: u32, in_uv: vec2f) -> f32 {
  let v0 = in_uv; // %0
  let v1 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %1
  let p1 = (((style_v_height[min((style_feature >> 5u), arrayLength(&style_v_height) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v2 = length(v0); // %2
  let v3 = style_u.k[0].x; // %3
  let v4 = (clamp((v2 - min(v3, v1)) / abs(v1 - v3), 0.0, 1.0) * clamp((v2 - min(v3, v1)) / abs(v1 - v3), 0.0, 1.0) * (3.0 - 2.0 * clamp((v2 - min(v3, v1)) / abs(v1 - v3), 0.0, 1.0))); // %4
  let p4 = p1;
  return v4;
}
fn style_out_glow_present(style_feature: u32, in_uv: vec2f) -> bool {
  let v0 = in_uv; // %0
  let v1 = style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]; // %1
  let p1 = (((style_v_height[min((style_feature >> 5u), arrayLength(&style_v_height) - 1u)] >> (style_feature & 31u)) & 1u) != 0u);
  let v2 = length(v0); // %2
  let v3 = style_u.k[0].x; // %3
  let v4 = (clamp((v2 - min(v3, v1)) / abs(v1 - v3), 0.0, 1.0) * clamp((v2 - min(v3, v1)) / abs(v1 - v3), 0.0, 1.0) * (3.0 - 2.0 * clamp((v2 - min(v3, v1)) / abs(v1 - v3), 0.0, 1.0))); // %4
  let p4 = p1;
  return p4;
}

