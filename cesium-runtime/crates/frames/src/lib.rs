//! cesium-runtime's frames crate (CS-1927; `docs/design/frames-graph-in-cesium-runtime.md`
//! in Cesium 2.0's repository, sections 4.1 and 7).
//!
//! The reference-frame graph moves into the runtime (the owner's answer to
//! CS-1924), and this crate is where it goes, beside the math crate and over
//! it. It starts with what every other part of the graph needs, and what the
//! time side channel (CS-1804) needs whatever else is decided:
//!
//! - [`scales`]: TT, TAI, UTC and TDB, ported from `@cesium/time`'s
//!   `Instant`. A time is TT seconds past J2000, one binary64.
//! - [`leap_seconds`]: the leap-second table and its expiry, ported from
//!   `@cesium/time`'s `LeapSeconds`. [`leap_seconds::BUILT_IN`] is the one
//!   copy of the built-in table; 2.0's is checked against it.
//! - [`erfa`]: ports of ERFA's routines (BSD-3-Clause, `src/erfa/LICENSE`):
//!   TDB − TT today.
//! - [`record`]: the time functions by name, for `vectors/time.txt`, which
//!   `tests/time_vectors.rs` writes and checks; `scripts/math-vectors.mjs`
//!   checks it for WebAssembly, and 2.0's `test/runtimeTimeRecord.test.ts`
//!   checks `@cesium/time`'s conversions against it.
//!
//! `@cesium/time`'s conversions stay in TypeScript (the owner's answer to
//! CS-1924: `Instant.fromUtc` is synchronous), checked against this crate by
//! the record until the module is loaded where they run.
//!
//! - [`ephemeris`]: ephemerides and the Moon's orientation (CS-1928): the
//!   DAF, SPK and binary PCK readers ported from `@cesium/frames`, Chebyshev
//!   evaluation, the Sun, the Earth, the Moon and the Moon's orientation
//!   with each answer naming its ephemeris, and the SPK and PCK excerpts the
//!   default ephemeris package is made of (CS-1940). Its record,
//!   `vectors/ephemeris.txt`, checks `@cesium/frames`' readers.
//!
//! What comes next, each with its item: IAU 2006/2000A, the Earth rotation
//! angle, polar motion and the EOP table with UT1 (CS-1828, into [`erfa`] and
//! a module of their own); then the graph itself. None of it is exported
//! through the WebAssembly module or the C interface yet.

pub mod ephemeris;
pub mod erfa;
pub mod leap_seconds;
pub mod record;
pub mod scales;

pub use leap_seconds::LeapSeconds;
