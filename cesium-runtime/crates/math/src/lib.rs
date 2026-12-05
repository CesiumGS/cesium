//! cesium-runtime's one math crate (CS-1821 A, CS-1825;
//! `docs/design/cesium-runtime-shared-math.md` in Cesium 2.0's repository).
//!
//! The runtime's jobs use it for the math they do inside themselves; viewers
//! keep their own per-call math, checked against this crate by the vector
//! records it writes, so neither drifts silently (the owner's answer to
//! CS-1821: one crate, viewers checked).
//!
//! - [`elementary`]: the one module for transcendentals (`exp`, `sin`, `pow`
//!   and the rest), through pxfm, pinned (CS-1414's answer: bit for bit on
//!   the CPU). Everything in the workspace that computes one on the CPU calls
//!   it; the style tree's evaluator does, as `cesium_style_tree::math`.
//! - [`ellipsoid`]: geodetic and Earth-fixed coordinates on any triaxial
//!   ellipsoid, surface normals and the foot of a point, ported from 2.0's
//!   TypeScript with its height correction.
//! - [`local_frames`]: the east-north-up frame at a point, ported from 2.0's.
//! - [`record`]: the geodetic functions by name, for `vectors/geodetic.txt`
//!   (written and checked by `tests/geodetic_vectors.rs`, checked for
//!   WebAssembly by `scripts/math-vectors.mjs` and for 2.0's TypeScript by
//!   2.0's `test/runtimeMathRecord.test.ts`).
//! - [`seeded`]: a seeded cross-build check (CS-1812): one generator's inputs
//!   through all of it, compared bit for bit between the arm64, wasm32 and
//!   x86_64 builds. A test tool; nothing in the runtime calls it.
//!
//! Plain `[f64; 3]` arrays cross between modules; no vector type is exported,
//! since each viewer keeps its own (CS-1779: payloads stay plain arrays).
//! Geodesics (CS-1826), projections (CS-1827) and inertial reference frames
//! (CS-1828) come with their items.

pub mod elementary;
pub mod ellipsoid;
pub mod local_frames;
pub mod record;
pub mod seeded;

pub use ellipsoid::{Cartographic, Ellipsoid, Refusal};
