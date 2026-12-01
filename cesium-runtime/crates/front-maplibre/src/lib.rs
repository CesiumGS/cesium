//! The front end for MapLibre expressions (`docs/design/wgsl-input.md`, section 6.1, in Cesium
//! 2.0's repository): it lowers the language to the private style tree
//! (`cesium-style-tree`). Empty for now; the front end itself is a later item.
//!
//! It depends on the tree and on nothing above it: never on the styling runtime
//! or the WebAssembly module (`test/runtimeLayering.test.ts`).

// The tree is the one crate a front end builds on; its types come with the front end.
use cesium_style_tree as _;
