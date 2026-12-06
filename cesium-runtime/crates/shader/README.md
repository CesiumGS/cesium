# cesium-shader

The shader module: naga's WGSL front end, its validator and its GLSL writer, and the checks that run over naga's IR (`docs/design/wgsl-input.md`, section 4.3, in Cesium 2.0's repository).

**It compiles trusted engine and host shaders only** (CS-1671 A). Styling that crosses a trust boundary is declarative, content never carries shader code, and Slang and WGSL are for trusted code only. Do not route a fetched or user-supplied shader through this crate.

Today it parses and validates a WGSL module (`validate_wgsl`). The checks (loops, indices, what a hook may not use) come with CS-1460, and the WebAssembly build and its job types with their items.

It stands apart: it depends on naga (MIT OR Apache-2.0, pinned to `=31.0.1`, the version wgpu 31.0.1 brings, features `wgsl-in` and `glsl-out`) and on no other crate here, and the runtime's own module doesn't link it. It never sees the private style tree, which has no serialized form and no version.
