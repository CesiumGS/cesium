//! The math crate as a WebAssembly module, for `scripts/math-vectors.mjs`,
//! which runs `vectors/math.txt` and `vectors/geodetic.txt` through it: the
//! WebAssembly half of the check that native and WebAssembly builds agree bit
//! for bit at the recorded vectors. A test tool, never shipped.

use cesium_math::elementary as math;
use cesium_math::{Ellipsoid, Refusal, record, seeded};
use std::sync::Mutex;

/// `math::NAMES[id]` at (x, y), or NaN for an id past the list.
#[unsafe(no_mangle)]
pub extern "C" fn math_eval(id: u32, x: f64, y: f64) -> f64 {
    match math::NAMES
        .get(id as usize)
        .and_then(|name| math::by_name(name))
    {
        Some(f) => f(x, y),
        None => f64::NAN,
    }
}

/// How many functions `math_eval` takes, in `math::NAMES`' order.
#[unsafe(no_mangle)]
pub extern "C" fn math_count() -> u32 {
    math::NAMES.len() as u32
}

/// How many functions `geo_status` and `geo_eval` take, in `record::NAMES`'
/// order.
#[unsafe(no_mangle)]
pub extern "C" fn geo_count() -> u32 {
    record::NAMES.len() as u32
}

fn geo(id: u32, radii: [f64; 3], input: [f64; 3]) -> Option<Result<Vec<f64>, Refusal>> {
    let name = record::NAMES.get(id as usize)?;
    let e = Ellipsoid::from_radii(radii[0], radii[1], radii[2])?;
    record::evaluate(name, &e, input)
}

/// `record::NAMES[id]` on the ellipsoid (r0, r1, r2) at (a, b, c): 0 when it
/// answers, 1 when it refuses at the center, 2 when it doesn't converge, 3
/// for an unknown id or bad radii.
#[unsafe(no_mangle)]
pub extern "C" fn geo_status(id: u32, r0: f64, r1: f64, r2: f64, a: f64, b: f64, c: f64) -> u32 {
    match geo(id, [r0, r1, r2], [a, b, c]) {
        Some(Ok(_)) => 0,
        Some(Err(Refusal::AtCenter)) => 1,
        Some(Err(Refusal::NoConvergence)) => 2,
        None => 3,
    }
}

/// Output `k` of `record::NAMES[id]` on the ellipsoid (r0, r1, r2) at
/// (a, b, c), or NaN where there is none.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn geo_eval(
    id: u32,
    r0: f64,
    r1: f64,
    r2: f64,
    a: f64,
    b: f64,
    c: f64,
    k: u32,
) -> f64 {
    match geo(id, [r0, r1, r2], [a, b, c]) {
        Some(Ok(values)) => values.get(k as usize).copied().unwrap_or(f64::NAN),
        _ => f64::NAN,
    }
}

/// The last `seeded_run`'s text, which `seeded_ptr` points at.
static SEEDED: Mutex<Vec<u8>> = Mutex::new(Vec::new());

/// Runs the seeded cross-build check (`src/seeded.rs`, CS-1812) for `seed`
/// and `count` inputs per group, keeps its text (the lines when `digests` is
/// 0, the digests otherwise) and returns the text's length in bytes.
#[unsafe(no_mangle)]
pub extern "C" fn seeded_run(seed: u64, count: u32, digests: u32) -> u32 {
    let text = if digests == 0 {
        seeded::render(seed, count as usize)
    } else {
        seeded::digests(seed, count as usize)
    };
    let mut kept = SEEDED.lock().expect("one thread");
    *kept = text.into_bytes();
    kept.len() as u32
}

/// Where the last `seeded_run`'s text starts in the module's memory. Read it
/// before the next call: memory may move when it grows.
#[unsafe(no_mangle)]
pub extern "C" fn seeded_ptr() -> *const u8 {
    SEEDED.lock().expect("one thread").as_ptr()
}

// A cdylib example still needs a main for native `cargo test` builds.
#[allow(dead_code)]
fn main() {}
