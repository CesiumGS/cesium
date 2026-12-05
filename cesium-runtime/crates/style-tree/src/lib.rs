//! The runtime's style tree, which is private to the runtime.
//!
//! The language front ends lower styles to it, and the runtime's writers and
//! evaluator read it (`docs/design/wgsl-input.md`, sections 6.2 to 6.4, in
//! Cesium 2.0's repository). It has no serialized form and no version, and it
//! may change in any release: a viewer or an application must never read,
//! write or depend on it. There is no promise that it moves to a repository
//! of its own.
//!
//! - [`tree`]: the tree itself. Nodes in an arena, single assignment, in
//!   dependency order, hash-consed, with constant folding that never folds a
//!   literal slot. Types, units and rates are checked as each node is made,
//!   and a refusal names what it refused.
//! - [`ops`]: what each op means, in binary64. Where WGSL's built-in differs
//!   from `KHR_interactivity`'s formula at the edges (`mix`, `clamp`,
//!   `smoothStep`, `round`), the formula is KHR's, written beside the op.
//! - [`math`]: the runtime's math crate's elementary functions
//!   (`cesium_math::elementary`), the one module for transcendentals.
//!   Everything here that computes `exp`, `sin`, `pow` and the rest on the
//!   CPU goes through it, and it goes through pxfm, pinned (CS-1414's answer:
//!   bit for bit on the CPU).
//! - [`eval`]: evaluation on the CPU, by columns over a feature table: one
//!   call per content, each node over a whole column.
//! - [`wgsl`]: the writer, WGSL for 2.0. It writes no loop, and every index
//!   into a buffer is clamped where it is written. The runtime writes no shader
//!   code for CesiumJS 1.x or any other viewer: 1.x takes styling results as
//!   data (CS-1778's answer, which covers 1.x too: the owner, 2026-12-05;
//!   CS-1439).
//! - [`readback`]: the cases the GPU readback suite runs, and their CPU answers.
//! - [`large_scene`]: a large scene's style, its kernel and its sampled
//!   answers, for 2.0's Lab suite `largeScene` (CS-1854).

pub mod eval;
mod forms;
#[doc(hidden)] // Fixture code for the Lab's largeScene suite, not API.
pub mod large_scene;
pub use cesium_math::elementary as math;
pub mod ops;
pub mod readback;
pub mod table;
pub mod tree;
pub mod types;
pub mod wgsl;
mod write;

pub use eval::{EvalError, Uniforms, evaluate};
pub use ops::Op;
pub use table::{BitSet, Column, ColumnData, FeatureTable};
pub use tree::{Input, NodeId, Tree, TreeError};
pub use types::{Base, Rate, Ty, Value};
pub use write::{
    OutputFunction, Param, ParamKind, SlotSource, TableBinding, TableKind, UniformSlot,
    WriteOptions, Written, f32_literal,
};

#[cfg(test)]
mod tests {
    /// The crate names no format: it has no serialized form to version.
    #[test]
    fn holds_no_format_constant() {
        for source in [include_str!("lib.rs"), include_str!("tree.rs")] {
            let constant = ["pub const ", "FORMAT"].concat();
            assert!(!source.contains(&constant));
        }
    }
}
