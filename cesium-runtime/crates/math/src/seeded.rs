//! A seeded cross-build check of this crate (CS-1812): the same inputs, from
//! one integer-only generator, through every elementary function and every
//! geodetic function, written as binary64 bits so builds for different
//! architectures can be compared bit for bit.
//!
//! The generator uses only integer arithmetic and exact float steps (a
//! 53-bit integer scaled by a power of two), so every target makes the same
//! inputs. The outputs are this crate's, so a difference between two builds
//! is a difference in the math, not in the inputs.
//!
//! Three outputs, one source:
//!
//! - [`render`]: every input and result, one line each, to compare two builds
//!   line by line (`scripts/math-cross-build.mjs`).
//! - [`digests`]: one FNV-1a digest per block of lines, in the committed
//!   record `vectors/seeded.txt` (`tests/seeded_record.rs` checks a native
//!   build against it, `scripts/math-vectors.mjs` a WebAssembly one).
//! - [`record_header`]: the record's first lines, with the seed and counts.
//!
//! NaN results are written as the word `nan`: WebAssembly doesn't fix a NaN's
//! bits, and no caller of this crate may depend on them.
//!
//! This is a test tool: nothing in the runtime calls it.

use crate::ellipsoid::Ellipsoid;
use crate::{elementary, record};
use std::fmt::Write;

/// The seed of the committed record.
pub const SEED: u64 = 0xCE51_0000_5EED_1812;

/// Inputs per group in the committed record. A group is one elementary
/// function, or one geodetic function on one ellipsoid.
pub const COUNT: usize = 2048;

/// Lines per digest in the committed record.
pub const BLOCK: usize = 128;

/// The ellipsoids the geodetic groups run on: WGS84, the Moon's sphere, and a
/// triaxial test body (the same three as `vectors/geodetic.txt`).
#[allow(clippy::excessive_precision)]
pub const ELLIPSOIDS: [(&str, [f64; 3]); 3] = [
    ("wgs84", [6378137.0, 6378137.0, 6356752.3142451793]),
    ("moon", [1737400.0, 1737400.0, 1737400.0]),
    ("triaxial", [6378137.0, 6370000.0, 6356752.3142451793]),
];

/// One group of results: a function (and an ellipsoid), and one line for each
/// input.
pub struct Group {
    pub name: String,
    pub lines: Vec<String>,
}

/// SplitMix64: integer only, so every target makes the same stream.
struct Rng(u64);

impl Rng {
    fn new(seed: u64, name: &str) -> Rng {
        // Each group has its own stream, so adding a function moves no other
        // group's inputs.
        Rng(seed ^ fnv1a(name.as_bytes()))
    }

    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    /// Uniform in [0, 1): a 53-bit integer times 2⁻⁵³, both exact.
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 * (1.0 / 9_007_199_254_740_992.0)
    }

    /// Uniform in [-1, 1).
    fn signed(&mut self) -> f64 {
        self.unit() * 2.0 - 1.0
    }
}

/// 2^e for e in -1022..=1023, built from its bits.
fn pow2(e: i32) -> f64 {
    f64::from_bits(((e + 1023) as u64) << 52)
}

/// Values where results change character; the sampler picks a few units in
/// the last place around one of them.
const LANDMARKS: [f64; 25] = [
    0.0,
    1.0,
    0.5,
    2.0,
    std::f64::consts::LN_2,      // ln 2
    std::f64::consts::FRAC_PI_2, // π / 2
    std::f64::consts::PI,        // π
    std::f64::consts::TAU,       // 2π
    1.0e-8,                      // where series replace the direct form
    1.0e-300,                    // near the underflow of a square
    1.0e300,                     // near the overflow of a square
    709.782_712_893_384,         // exp overflows past here
    -745.133_219_101_941_1,      // exp underflows to zero past here
    -708.396_418_532_264_1,      // exp goes subnormal past here
    22.0,                        // where cosh, sinh and tanh change form
    -0.0,
    1.0e-310, // a subnormal
    5e-324,   // the smallest subnormal
    f64::MAX,
    f64::MIN_POSITIVE,
    9.007_199_254_740_992e15, // 2⁵³
    1.0e22,
    -1.0,                     // pow(-1, ±infinity) is 1
    f64::INFINITY,            // an exponent of pow
    f64::NEG_INFINITY,
];

/// A value of one of four kinds, chosen by the generator: small, spread over
/// 2⁻⁶⁰ to 2⁶⁰, any bits at all (infinities, NaNs and subnormals too), or a
/// few units in the last place from a landmark.
fn sample(rng: &mut Rng) -> f64 {
    match rng.next() % 4 {
        0 => rng.signed() * 8.0,
        1 => {
            let e = (rng.next() % 121) as i32 - 60;
            let magnitude = (1.0 + rng.unit()) * pow2(e);
            if rng.next() & 1 == 0 {
                magnitude
            } else {
                -magnitude
            }
        }
        2 => f64::from_bits(rng.next()),
        _ => {
            let landmark = LANDMARKS[(rng.next() % LANDMARKS.len() as u64) as usize];
            let steps = (rng.next() % 9) as i64 - 4;
            let bits = landmark.to_bits();
            let magnitude =
                f64::from_bits(((bits & !(1 << 63)) as i64).wrapping_add(steps).max(0) as u64);
            let negative = (bits >> 63) != 0;
            if negative { -magnitude } else { magnitude }
        }
    }
}

fn fnv1a(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01B3);
    }
    h
}

/// A result as the record writes it: its bits in hex, or `nan`.
fn word(x: f64) -> String {
    if x.is_nan() {
        "nan".to_string()
    } else {
        format!("{:016x}", x.to_bits())
    }
}

fn bits(x: f64) -> String {
    format!("{:016x}", x.to_bits())
}

fn elementary_group(seed: u64, name: &str, count: usize) -> Group {
    let f = elementary::by_name(name).expect("a name from NAMES");
    let mut rng = Rng::new(seed, name);
    let lines = (0..count)
        .map(|i| {
            let x = sample(&mut rng);
            let y = sample(&mut rng);
            format!("{name} {i} {} {} {}", bits(x), bits(y), word(f(x, y)))
        })
        .collect();
    Group {
        name: name.to_string(),
        lines,
    }
}

fn geodetic_group(seed: u64, name: &str, ellipsoid: &str, radii: [f64; 3], count: usize) -> Group {
    let group = format!("{name}@{ellipsoid}");
    let e = Ellipsoid::from_radii(radii[0], radii[1], radii[2]).expect("valid radii");
    let reach = radii[0].max(radii[1]).max(radii[2]);
    let by_angles = matches!(
        name,
        "geodetic_surface_normal_cartographic" | "cartographic_to_cartesian"
    );
    let mut rng = Rng::new(seed, &group);
    let lines = (0..count)
        .map(|i| {
            let input = if by_angles {
                // Longitude and latitude a little past their ranges, so the
                // wrap is exercised; height from deep inside to far out, and
                // now and then any value at all.
                let wild = rng.next().is_multiple_of(16);
                [
                    if wild {
                        sample(&mut rng)
                    } else {
                        rng.signed() * 3.3
                    },
                    if wild {
                        sample(&mut rng)
                    } else {
                        rng.signed() * 1.7
                    },
                    if wild {
                        sample(&mut rng)
                    } else {
                        rng.signed() * 4.2e7
                    },
                ]
            } else {
                // An Earth-fixed position, from the center's neighborhood to
                // well outside, along a random direction.
                let scale = [2.0, 0.5, 1.0e-3, 100.0, 1.0e-9][(rng.next() % 5) as usize] * reach;
                [
                    rng.signed() * scale,
                    rng.signed() * scale,
                    rng.signed() * scale,
                ]
            };
            let tail = match record::evaluate(name, &e, input).expect("a name from NAMES") {
                Ok(values) => values.into_iter().map(word).collect::<Vec<_>>().join(" "),
                Err(refusal) => record::refusal_word(refusal).to_string(),
            };
            format!(
                "{group} {i} {} {} {} {tail}",
                bits(input[0]),
                bits(input[1]),
                bits(input[2])
            )
        })
        .collect();
    Group { name: group, lines }
}

/// Every group, `count` inputs each, from `seed`: the 22 elementary
/// functions, then each geodetic function on each ellipsoid.
pub fn groups(seed: u64, count: usize) -> Vec<Group> {
    let mut all: Vec<Group> = elementary::NAMES
        .iter()
        .map(|name| elementary_group(seed, name, count))
        .collect();
    for name in record::NAMES {
        for (ellipsoid, radii) in ELLIPSOIDS {
            all.push(geodetic_group(seed, name, ellipsoid, radii, count));
        }
    }
    all
}

/// Every line of every group, for comparing two builds line by line.
pub fn render(seed: u64, count: usize) -> String {
    let mut out = String::new();
    for group in groups(seed, count) {
        for line in group.lines {
            out.push_str(&line);
            out.push('\n');
        }
    }
    out
}

/// The record's first lines.
pub fn record_header(seed: u64, count: usize) -> String {
    format!(
        "\
# cesium-runtime's seeded cross-build record (CS-1812): src/seeded.rs's inputs through src/elementary.rs, src/ellipsoid.rs and src/local_frames.rs.
# Written by tests/seeded_record.rs (CESIUM_RUNTIME_WRITE_FIXTURES=1) on arm64; checked on every build by that test, in WebAssembly by scripts/math-vectors.mjs, and across arm64, wasm32 and x86_64 line by line by scripts/math-cross-build.mjs.
# seed {seed:016x} count {count} block {BLOCK}
# Each line: the group (function, and ellipsoid for the geodetic ones), the first input's index in its block, then the FNV-1a digest of the block's lines (each followed by a newline).
"
    )
}

/// One digest per block of [`BLOCK`] lines in each group.
pub fn digests(seed: u64, count: usize) -> String {
    let mut out = record_header(seed, count);
    for group in groups(seed, count) {
        for (b, block) in group.lines.chunks(BLOCK).enumerate() {
            let mut text = String::new();
            for line in block {
                text.push_str(line);
                text.push('\n');
            }
            let _ = writeln!(
                out,
                "{} {} {:016x}",
                group.name,
                b * BLOCK,
                fnv1a(text.as_bytes())
            );
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inputs_do_not_depend_on_the_count() {
        let short = groups(SEED, 8);
        let long = groups(SEED, 16);
        for (a, b) in short.iter().zip(&long) {
            assert_eq!(a.name, b.name);
            assert_eq!(a.lines[..], b.lines[..8], "{}", a.name);
        }
    }

    #[test]
    fn a_different_seed_changes_every_group() {
        let a = groups(SEED, 8);
        let b = groups(SEED ^ 1, 8);
        for (x, y) in a.iter().zip(&b) {
            assert_ne!(x.lines, y.lines, "{}", x.name);
        }
    }

    #[test]
    fn the_generator_is_fixed() {
        // SplitMix64's first output from state 0 is a published value, so a
        // change to the generator can't pass unnoticed.
        let mut rng = Rng(0);
        assert_eq!(rng.next(), 0xE220_A839_7B1D_CDAF);
    }

    #[test]
    fn samples_cover_every_kind() {
        let mut rng = Rng::new(SEED, "kinds");
        let values: Vec<f64> = (0..4000).map(|_| sample(&mut rng)).collect();
        assert!(values.iter().any(|v| v.is_nan()));
        assert!(values.iter().any(|v| v.is_infinite()));
        assert!(values.iter().any(|v| v.is_subnormal()));
        assert!(values.iter().any(|v| *v != 0.0 && v.abs() < 1.0e-100));
        assert!(values.iter().any(|v| v.abs() > 1.0e100 && v.is_finite()));
        assert!(values.iter().any(|v| v.abs() > 0.5 && v.abs() < 8.0));
    }
}
