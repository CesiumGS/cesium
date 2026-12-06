//! The frames crate as a WebAssembly module, for `scripts/math-vectors.mjs`,
//! which runs `vectors/time.txt` through it and compares the ephemeris
//! record it writes with `vectors/ephemeris.txt`: the WebAssembly half of the
//! check that native and WebAssembly builds agree bit for bit at the recorded
//! vectors. A test tool, never shipped.

use cesium_frames::{LeapSeconds, record};
use std::sync::OnceLock;

/// The ephemeris record as this build writes it (`src/ephemeris/record.rs`).
fn ephemeris_record() -> &'static str {
    static RECORD: OnceLock<String> = OnceLock::new();
    RECORD.get_or_init(cesium_frames::ephemeris::record::write)
}

/// The ephemeris record's length in bytes (UTF-8).
#[unsafe(no_mangle)]
pub extern "C" fn ephemeris_record_len() -> u32 {
    ephemeris_record().len() as u32
}

/// Where the ephemeris record lies in the module's memory.
#[unsafe(no_mangle)]
pub extern "C" fn ephemeris_record_ptr() -> *const u8 {
    ephemeris_record().as_ptr()
}

/// How many functions `time_eval` takes, in `record::NAMES`' order.
#[unsafe(no_mangle)]
pub extern "C" fn time_count() -> u32 {
    record::NAMES.len() as u32
}

/// How many inputs `record::NAMES[id]` takes, or 0 for an id past the list.
#[unsafe(no_mangle)]
pub extern "C" fn time_inputs(id: u32) -> u32 {
    record::NAMES
        .get(id as usize)
        .and_then(|name| record::arity(name))
        .map_or(0, |(inputs, _)| inputs as u32)
}

/// Output `k` of `record::NAMES[id]` at (a) or (a, b), by the function's
/// arity, or NaN where there is none.
#[unsafe(no_mangle)]
pub extern "C" fn time_eval(id: u32, a: f64, b: f64, k: u32) -> f64 {
    let Some(name) = record::NAMES.get(id as usize) else {
        return f64::NAN;
    };
    let Some((inputs, _)) = record::arity(name) else {
        return f64::NAN;
    };
    let args = [a, b];
    record::evaluate(name, &args[..inputs])
        .and_then(|out| out.get(k as usize).copied())
        .unwrap_or(f64::NAN)
}

/// How many steps the built-in leap-second table has.
#[unsafe(no_mangle)]
pub extern "C" fn leap_count() -> u32 {
    LeapSeconds::built_in().steps().count() as u32
}

/// Step `i` of the built-in table: its start (UTC ms) when `which` is 0, its
/// TAI − UTC otherwise; the expiry for `i` past the last step.
#[unsafe(no_mangle)]
pub extern "C" fn leap_step(i: u32, which: u32) -> f64 {
    let table = LeapSeconds::built_in();
    match table.steps().nth(i as usize) {
        Some((start, offset)) => {
            if which == 0 {
                start
            } else {
                offset
            }
        }
        None => table.expires(),
    }
}

// A cdylib example still needs a main for native `cargo test` builds.
#[allow(dead_code)]
fn main() {}
