//! The time functions by name, for the vector record (`vectors/time.txt`)
//! and its checks: the native test (`tests/time_vectors.rs`), the
//! WebAssembly one (`scripts/math-vectors.mjs`, through
//! `examples/frames_wasm.rs`) and 2.0's TypeScript one
//! (`test/runtimeTimeRecord.test.ts` in Cesium 2.0's repository). Each runs
//! on the built-in leap-second table and gives its outputs as a flat list.
//! The record locks values, not status: before 1972 the table answers 10 s,
//! and [`LeapSeconds::before_table`] says that answer is outside the table.

use crate::erfa::tdb_minus_tt;
use crate::leap_seconds::LeapSeconds;
use crate::scales;

/// The functions the record holds, in a fixed order (the WebAssembly check's
/// ids). Their inputs and outputs are in [`arity`]'s order:
///
/// - `tai_minus_utc`: UTC milliseconds since 1970; TAI − UTC in seconds.
/// - `tai_minus_utc_at_tai`: TAI milliseconds on UTC's 1970 scale; TAI − UTC.
/// - `tt_from_utc`: UTC milliseconds; TT seconds past J2000.
/// - `utc_from_tt`: TT; UTC milliseconds, rounded to the millisecond.
/// - `tai_from_tt`, `tt_from_tai`: TT to TAI and back, seconds past J2000.
/// - `jd_tt`: TT; ERFA's two-part Julian date, two numbers.
/// - `tdb_minus_tt`: a two-part Julian date; TDB − TT in seconds.
/// - `tdb_from_tt`, `tt_from_tdb`: TT to TDB (SPICE's ET) and back.
pub const NAMES: [&str; 10] = [
    "tai_minus_utc",
    "tai_minus_utc_at_tai",
    "tt_from_utc",
    "utc_from_tt",
    "tai_from_tt",
    "tt_from_tai",
    "jd_tt",
    "tdb_minus_tt",
    "tdb_from_tt",
    "tt_from_tdb",
];

/// How many inputs and outputs `name` has, or `None` for a name not in
/// [`NAMES`].
pub fn arity(name: &str) -> Option<(usize, usize)> {
    Some(match name {
        "jd_tt" => (1, 2),
        "tdb_minus_tt" => (2, 1),
        _ if NAMES.contains(&name) => (1, 1),
        _ => return None,
    })
}

/// `name` at `inputs` on the built-in leap-second table, or `None` for a
/// name not in [`NAMES`] or the wrong number of inputs.
pub fn evaluate(name: &str, inputs: &[f64]) -> Option<Vec<f64>> {
    let (count, _) = arity(name)?;
    if inputs.len() != count {
        return None;
    }
    let leap = LeapSeconds::built_in();
    let x = inputs[0];
    Some(match name {
        "tai_minus_utc" => vec![leap.tai_minus_utc(x)],
        "tai_minus_utc_at_tai" => vec![leap.tai_minus_utc_at_tai(x)],
        "tt_from_utc" => vec![scales::tt_from_utc(x, leap)],
        "utc_from_tt" => vec![scales::utc_from_tt(x, leap)],
        "tai_from_tt" => vec![scales::tai_from_tt(x)],
        "tt_from_tai" => vec![scales::tt_from_tai(x)],
        "jd_tt" => scales::jd_tt(x).to_vec(),
        "tdb_minus_tt" => vec![tdb_minus_tt(x, inputs[1])],
        "tdb_from_tt" => vec![scales::tdb_from_tt(x)],
        "tt_from_tdb" => vec![scales::tt_from_tdb(x)],
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_name_evaluates_with_its_arity() {
        for name in NAMES {
            let (inputs, outputs) = arity(name).unwrap();
            let got = evaluate(name, &vec![1.0e8; inputs]).unwrap();
            assert_eq!(got.len(), outputs, "{name}");
            assert!(evaluate(name, &vec![0.0; inputs + 1]).is_none(), "{name}");
        }
        assert!(arity("ut1_from_utc").is_none());
    }
}
