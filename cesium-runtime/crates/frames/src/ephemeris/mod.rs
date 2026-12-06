//! Ephemerides and the Moon's orientation (CS-1928;
//! `docs/design/frames-graph-in-cesium-runtime.md` in Cesium 2.0's
//! repository, section 4.3), ported from `@cesium/frames`'
//! `packages/frames/src/ephemeris/`:
//!
//! - [`daf`]: NAIF's DAF container, the reader (bounded by [`daf::Limits`],
//!   refusing with [`daf::Refusal`]) and a writer.
//! - [`spk`]: SPK and binary PCK segments: type 2 (Chebyshev), and the
//!   discrete-state SPK types 8, 9, 12 and 13.
//! - [`chebyshev`]: type-2 evaluation.
//! - [`ephemeris`]: the Sun, the Earth-Moon barycenter, the Earth and the
//!   Moon, and the Moon's principal-axis and mean-Earth orientation, each
//!   answer naming the ephemeris it used.
//! - [`excerpt`]: SPK and PCK excerpts, the default ephemeris package's
//!   format (CS-1940 A), with their provenance in the comment area.
//! - [`record`]: the vector record (`vectors/ephemeris.txt`) on hand-built
//!   kernels, which 2.0's `test/runtimeEphemerisRecord.test.ts` checks
//!   `@cesium/frames` against.
//!
//! The kernels are untrusted input (CS-1792): no third-party crate reads
//! them, every read is checked, each loop is bounded by the file or a stated
//! limit, and nothing panics on hostile bytes (`tests/hostile_kernels.rs`).
//!
//! Where the data comes from is CS-1925's answer: a separate optional data
//! package per runtime release, with its own NOTICE, which the runtime will
//! know by hash as its default; a host may bind another ephemeris. The
//! package isn't built yet, and legal confirms before it ships. Until then a
//! host binds its own kernels.

pub mod chebyshev;
pub mod daf;
#[allow(clippy::module_inception)]
pub mod ephemeris;
pub mod excerpt;
pub mod record;
pub mod spk;

pub use daf::{Limits, Refusal};
pub use ephemeris::{Answer, Ephemeris, EphemerisName, KernelName};
pub use spk::{Kernel, KernelKind, Segment};
