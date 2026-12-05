//! The math crate as a WebAssembly module, for `scripts/math-vectors.mjs`,
//! which runs `vectors/math.txt` and `vectors/geodetic.txt` through it: the
//! WebAssembly half of the check that native and WebAssembly builds agree bit
//! for bit at the recorded vectors. A test tool, never shipped.

use cesium_math::elementary as math;
use cesium_math::{Ellipsoid, Refusal, record};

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

// A cdylib example still needs a main for native `cargo test` builds.
#[allow(dead_code)]
fn main() {}
