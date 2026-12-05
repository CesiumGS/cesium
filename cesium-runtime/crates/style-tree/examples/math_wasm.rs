//! The math module as a WebAssembly module, for `scripts/math-vectors.mjs`,
//! which runs `vectors/math.txt` through it: the WebAssembly half of the
//! check that native and WebAssembly builds agree bit for bit. A test tool,
//! never shipped.

use cesium_style_tree::math;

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

// A cdylib example still needs a main for native `cargo test` builds.
#[allow(dead_code)]
fn main() {}
