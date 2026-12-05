//! The time vector record (CS-1927): `vectors/time.txt`, the built-in
//! leap-second table, then the inputs and this crate's outputs for each
//! function in `src/record.rs`.
//!
//! The inputs are fixed (a seeded xorshift, and hand-picked edges: each leap
//! second's start on both of its scales, the table's expiry, J2000, the
//! signed zeros, NaN and the infinities), so this test rewrites the same file
//! every time (`CESIUM_RUNTIME_WRITE_FIXTURES=1`), and otherwise fails,
//! naming the line, when the file isn't what this build writes. The record is
//! then checked two more ways, against the same bits: a WebAssembly build of
//! this crate (`scripts/math-vectors.mjs`, `npm run runtime:math`), and 2.0's
//! TypeScript (`test/runtimeTimeRecord.test.ts` in Cesium 2.0's repository),
//! which needs no Rust. Agreement at these vectors is a sample, not a
//! property.

use cesium_frames::LeapSeconds;
use cesium_frames::leap_seconds::{BUILT_IN, BUILT_IN_EXPIRES};
use cesium_frames::record;
use cesium_frames::scales::{J2000_UNIX_MS, JD_J2000, tt_from_utc};

const HEADER: &str = "\
# cesium-runtime's time vectors (CS-1927): src/leap_seconds.rs, src/scales.rs and src/erfa/, by src/record.rs's names.
# Written by tests/time_vectors.rs (CESIUM_RUNTIME_WRITE_FIXTURES=1) from fixed inputs; that test fails when this file isn't what the build writes.
# Checked bit for bit for WebAssembly by scripts/math-vectors.mjs (npm run runtime:math), and against 2.0's @cesium/time by test/runtimeTimeRecord.test.ts.
# First the built-in leap-second table, the one copy (leap_step: UTC ms since 1970 from which it applies, TAI-UTC in s; leap_expires: UTC ms).
# Then each line: function, its inputs, then its outputs (src/record.rs gives each function's count of each); binary64 bits in hex.
";

const DAY_MS: f64 = 86_400_000.0;

fn xorshift(state: &mut u64) -> u64 {
    let mut x = *state;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *state = x;
    x
}

/// A uniform value in [lo, hi).
fn uniform(state: &mut u64, lo: f64, hi: f64) -> f64 {
    let u = (xorshift(state) >> 11) as f64 / (1u64 << 53) as f64;
    lo + (hi - lo) * u
}

const ODD: [f64; 9] = [
    0.0,
    -0.0,
    1e-300,
    -5e-324,
    1e15,
    -1e15,
    f64::NAN,
    f64::INFINITY,
    f64::NEG_INFINITY,
];

/// UTC milliseconds: around each step and the expiry, the odd values, and
/// times from 1938 to 2103, half of them whole milliseconds.
fn utc_inputs(state: &mut u64) -> Vec<f64> {
    let mut out = Vec::new();
    for (start, _) in BUILT_IN {
        for d in [-1000.0, -1.0, -0.5, 0.0, 0.5, 1.0, 999.0] {
            out.push(start + d);
        }
    }
    for d in [-1.0, 0.0, 1.0] {
        out.push(BUILT_IN_EXPIRES + d);
    }
    out.push(J2000_UNIX_MS);
    out.extend(ODD);
    for i in 0..120 {
        let t = uniform(state, -1.0e12, 4.2e12);
        out.push(if i % 2 == 0 { t.floor() } else { t });
    }
    out
}

/// TAI milliseconds on UTC's 1970 scale: around each step's TAI start, the
/// odd values, and times from 1938 to 2103.
fn tai_ms_inputs(state: &mut u64) -> Vec<f64> {
    let mut out = Vec::new();
    for (start, offset) in BUILT_IN {
        let tai = start + 1000.0 * offset;
        for d in [-1000.0, -500.0, -1.0, 0.0, 1.0] {
            out.push(tai + d);
        }
    }
    out.extend(ODD);
    for _ in 0..80 {
        out.push(uniform(state, -1.0e12, 4.2e12).floor());
    }
    out
}

/// TT seconds past J2000: inside and around leap seconds, the odd values,
/// whole UTC milliseconds, and times over ±317 years.
fn tt_inputs(state: &mut u64) -> Vec<f64> {
    let leap = LeapSeconds::built_in();
    let mut out = vec![0.0];
    for (start, _) in BUILT_IN.iter().rev().take(8) {
        let before = tt_from_utc(start - 1000.0, leap);
        for d in [0.0, 0.5, 0.9995, 0.99951, 1.0, 1.4995, 1.5, 1.9995, 2.0] {
            out.push(before + d);
        }
    }
    out.extend(ODD);
    for _ in 0..60 {
        let utc = uniform(state, -1.0e12, 4.2e12).floor();
        out.push(tt_from_utc(utc, leap));
    }
    for _ in 0..80 {
        out.push(uniform(state, -1.0e10, 1.0e10));
    }
    out
}

/// Two-part Julian dates: J2000 and days over ±1,000 years, modified Julian
/// dates, a whole date in the first part, and the odd values.
fn jd_inputs(state: &mut u64) -> Vec<[f64; 2]> {
    let mut out = vec![[JD_J2000, 0.0], [JD_J2000, -0.0], [0.0, JD_J2000]];
    for x in ODD {
        out.push([JD_J2000, x]);
    }
    for _ in 0..100 {
        out.push([JD_J2000, uniform(state, -365_250.0, 365_250.0)]);
    }
    for _ in 0..50 {
        out.push([2_400_000.5, uniform(state, 33_282.0, 88_069.0)]);
    }
    for _ in 0..50 {
        out.push([uniform(state, 2_086_308.0, 2_816_788.0), 0.0]);
    }
    out
}

fn hex(x: f64) -> String {
    format!("{:016x}", x.to_bits())
}

fn line(name: &str, inputs: &[f64]) -> String {
    let mut text = String::from(name);
    for x in inputs {
        text.push(' ');
        text.push_str(&hex(*x));
    }
    for y in record::evaluate(name, inputs).unwrap() {
        text.push(' ');
        text.push_str(&hex(y));
    }
    text
}

/// The record as this build writes it.
fn write_record() -> String {
    let mut text = String::from(HEADER);
    for (start, offset) in LeapSeconds::built_in().steps() {
        text.push_str(&format!("leap_step {} {}\n", hex(start), hex(offset)));
    }
    text.push_str(&format!("leap_expires {}\n", hex(BUILT_IN_EXPIRES)));
    let mut state = 0x1927_cafe_f00d_5eedu64;
    let utc = utc_inputs(&mut state);
    let tai_ms = tai_ms_inputs(&mut state);
    let tt = tt_inputs(&mut state);
    let jd = jd_inputs(&mut state);
    let tai: Vec<f64> = tt.iter().map(|t| t - 32.184).collect();
    let et: Vec<f64> = tt.iter().map(|t| t + 0.001_25).collect();
    for name in record::NAMES {
        if name == "tdb_minus_tt" {
            for input in &jd {
                text.push_str(&line(name, input));
                text.push('\n');
            }
            continue;
        }
        let inputs = match name {
            "tai_minus_utc" | "tt_from_utc" => &utc,
            "tai_minus_utc_at_tai" => &tai_ms,
            "tt_from_tai" => &tai,
            "tt_from_tdb" => &et,
            _ => &tt,
        };
        for x in inputs {
            text.push_str(&line(name, &[*x]));
            text.push('\n');
        }
    }
    text
}

#[test]
fn the_record_is_what_this_build_writes() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/vectors/time.txt");
    let text = write_record();
    if std::env::var_os("CESIUM_RUNTIME_WRITE_FIXTURES").is_some() {
        std::fs::write(path, &text).unwrap();
    }
    let recorded = std::fs::read_to_string(path).unwrap();
    let ours: Vec<&str> = text.lines().collect();
    let theirs: Vec<&str> = recorded.lines().collect();
    let mut problems = Vec::new();
    for (i, (a, b)) in ours.iter().zip(&theirs).enumerate() {
        if a != b && problems.len() < 10 {
            problems.push(format!(
                "line {}: the record has\n  {b}\nthis build writes\n  {a}",
                i + 1
            ));
        }
    }
    if ours.len() != theirs.len() {
        problems.push(format!(
            "the record has {} lines, this build writes {}",
            theirs.len(),
            ours.len()
        ));
    }
    assert!(
        problems.is_empty(),
        "vectors/time.txt isn't what this build writes \
         (CESIUM_RUNTIME_WRITE_FIXTURES=1 rewrites it):\n{}",
        problems.join("\n")
    );
}

#[test]
fn covers_every_function_and_the_whole_table() {
    let text = write_record();
    for name in record::NAMES {
        let (inputs, outputs) = record::arity(name).unwrap();
        let lines: Vec<&str> = text
            .lines()
            .filter(|l| l.starts_with(&format!("{name} ")))
            .collect();
        assert!(lines.len() >= 150, "{name}: only {} vectors", lines.len());
        for l in lines {
            assert_eq!(l.split(' ').count(), 1 + inputs + outputs, "{l}");
        }
    }
    assert_eq!(
        text.lines().filter(|l| l.starts_with("leap_step ")).count(),
        BUILT_IN.len()
    );
    // Every step is a whole UTC day.
    assert!(BUILT_IN.iter().all(|(start, _)| start % DAY_MS == 0.0));
    let lines = text.lines().filter(|l| !l.starts_with('#')).count();
    eprintln!("{lines} lines in the time record");
}
