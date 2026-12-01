# cesium-front-3d-tiles-style

The front end for 3D Tiles 1.x styling. It lowers the language to the runtime's private style tree (`cesium-style-tree`). The tree is private: it has no serialized form and no version, and nothing outside `cesium-runtime` may depend on it.

**Empty for now.** The design asks for this crate (`docs/design/wgsl-input.md`, section 6.1, in Cesium 2.0's repository), and no front-end code exists yet.

It depends on the tree and on nothing above it. A front end never depends on the styling runtime or on the WebAssembly module.
