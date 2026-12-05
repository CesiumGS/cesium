//! Writes `math.txt`, cesium-runtime's math vectors: CORE-MATH's correctly
//! rounded results (the test oracle CS-1414's answer names) for every
//! function in `src/elementary.rs`, and pxfm's raw result where it differs.
//! `tests/elementary_vectors.rs` then records, in a fifth column, what this
//! crate's own `math` module gives where that differs from CORE-MATH.
//!
//! **This file is not built** by the workspace or its tests, and declares no
//! dependency of the workspace: CORE-MATH is a C library, and the oracle is
//! needed only when the vectors change. To run it, outside the repository:
//!
//! ```sh
//! cargo new --bin math-oracle && cd math-oracle
//! cargo add core-math@=1.4.0 pxfm@=0.1.30
//! cp <this file> src/main.rs
//! cargo run --release > math.txt     # needs a C compiler, for core-math-sys
//! ```
//!
//! then copy `math.txt` here and run
//! `CESIUM_RUNTIME_WRITE_FIXTURES=1 cargo test -p cesium-math --test elementary_vectors`
//! to record this crate's column. The inputs are fixed (a seeded xorshift), so
//! the same versions write the same file.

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

/// ± 2^e with e uniform in [lo, hi], and a random significand.
fn spread(state: &mut u64, lo: i32, hi: i32, signed: bool) -> f64 {
    let e = lo + (xorshift(state) % ((hi - lo + 1) as u64)) as i32;
    let m = 1.0 + (xorshift(state) >> 11) as f64 / (1u64 << 53) as f64;
    let s = if signed && xorshift(state) & 1 == 1 {
        -1.0
    } else {
        1.0
    };
    s * m * 2f64.powi(e)
}

struct Fun {
    name: &'static str,
    binary: bool,
    core: fn(f64, f64) -> f64,
    px: fn(f64, f64) -> f64,
    /// Ordinary inputs: a uniform range and an exponent range.
    range: (f64, f64),
    exps: (i32, i32),
    signed: bool,
}

const EDGES: [f64; 26] = [
    0.0,
    -0.0,
    1.0,
    -1.0,
    0.5,
    -0.5,
    2.0,
    -2.0,
    3.0,
    0.1,
    -0.1,
    std::f64::consts::PI,
    -std::f64::consts::PI,
    std::f64::consts::FRAC_PI_2,
    std::f64::consts::E,
    10.0,
    100.0,
    -100.0,
    1e-300,
    -1e-300,
    f64::MIN_POSITIVE,
    5e-324,
    f64::MAX,
    f64::INFINITY,
    f64::NEG_INFINITY,
    f64::NAN,
];

fn main() {
    let funs = [
        Fun {
            name: "exp",
            binary: false,
            core: |x, _| core_math::exp(x),
            px: |x, _| pxfm::f_exp(x),
            range: (-50.0, 50.0),
            exps: (-30, 9),
            signed: true,
        },
        Fun {
            name: "expm1",
            binary: false,
            core: |x, _| core_math::expm1(x),
            px: |x, _| pxfm::f_expm1(x),
            range: (-5.0, 5.0),
            exps: (-40, 9),
            signed: true,
        },
        Fun {
            name: "log",
            binary: false,
            core: |x, _| core_math::log(x),
            px: |x, _| pxfm::f_log(x),
            range: (0.0, 100.0),
            exps: (-1000, 1000),
            signed: false,
        },
        Fun {
            name: "log1p",
            binary: false,
            core: |x, _| core_math::log1p(x),
            px: |x, _| pxfm::f_log1p(x),
            range: (-0.99, 10.0),
            exps: (-60, 1000),
            signed: false,
        },
        Fun {
            name: "log2",
            binary: false,
            core: |x, _| core_math::log2(x),
            px: |x, _| pxfm::f_log2(x),
            range: (0.0, 100.0),
            exps: (-1000, 1000),
            signed: false,
        },
        Fun {
            name: "log10",
            binary: false,
            core: |x, _| core_math::log10(x),
            px: |x, _| pxfm::f_log10(x),
            range: (0.0, 100.0),
            exps: (-1000, 1000),
            signed: false,
        },
        Fun {
            name: "sin",
            binary: false,
            core: |x, _| core_math::sin(x),
            px: |x, _| pxfm::f_sin(x),
            range: (-10.0, 10.0),
            exps: (-30, 60),
            signed: true,
        },
        Fun {
            name: "cos",
            binary: false,
            core: |x, _| core_math::cos(x),
            px: |x, _| pxfm::f_cos(x),
            range: (-10.0, 10.0),
            exps: (-30, 60),
            signed: true,
        },
        Fun {
            name: "tan",
            binary: false,
            core: |x, _| core_math::tan(x),
            px: |x, _| pxfm::f_tan(x),
            range: (-1.5, 1.5),
            exps: (-30, 60),
            signed: true,
        },
        Fun {
            name: "asin",
            binary: false,
            core: |x, _| core_math::asin(x),
            px: |x, _| pxfm::f_asin(x),
            range: (-1.0, 1.0),
            exps: (-40, -1),
            signed: true,
        },
        Fun {
            name: "acos",
            binary: false,
            core: |x, _| core_math::acos(x),
            px: |x, _| pxfm::f_acos(x),
            range: (-1.0, 1.0),
            exps: (-40, -1),
            signed: true,
        },
        Fun {
            name: "atan",
            binary: false,
            core: |x, _| core_math::atan(x),
            px: |x, _| pxfm::f_atan(x),
            range: (-10.0, 10.0),
            exps: (-40, 60),
            signed: true,
        },
        Fun {
            name: "atan2",
            binary: true,
            core: core_math::atan2,
            px: pxfm::f_atan2,
            range: (-10.0, 10.0),
            exps: (-40, 40),
            signed: true,
        },
        Fun {
            name: "sinh",
            binary: false,
            core: |x, _| core_math::sinh(x),
            px: |x, _| pxfm::f_sinh(x),
            range: (-5.0, 5.0),
            exps: (-40, 9),
            signed: true,
        },
        Fun {
            name: "cosh",
            binary: false,
            core: |x, _| core_math::cosh(x),
            px: |x, _| pxfm::f_cosh(x),
            range: (-5.0, 5.0),
            exps: (-40, 9),
            signed: true,
        },
        Fun {
            name: "tanh",
            binary: false,
            core: |x, _| core_math::tanh(x),
            px: |x, _| pxfm::f_tanh(x),
            range: (-5.0, 5.0),
            exps: (-40, 5),
            signed: true,
        },
        Fun {
            name: "asinh",
            binary: false,
            core: |x, _| core_math::asinh(x),
            px: |x, _| pxfm::f_asinh(x),
            range: (-10.0, 10.0),
            exps: (-40, 1000),
            signed: true,
        },
        Fun {
            name: "acosh",
            binary: false,
            core: |x, _| core_math::acosh(x),
            px: |x, _| pxfm::f_acosh(x),
            range: (1.0, 10.0),
            exps: (0, 1000),
            signed: false,
        },
        Fun {
            name: "atanh",
            binary: false,
            core: |x, _| core_math::atanh(x),
            px: |x, _| pxfm::f_atanh(x),
            range: (-1.0, 1.0),
            exps: (-40, -1),
            signed: true,
        },
        Fun {
            name: "cbrt",
            binary: false,
            core: |x, _| core_math::cbrt(x),
            px: |x, _| pxfm::f_cbrt(x),
            range: (-100.0, 100.0),
            exps: (-1000, 1000),
            signed: true,
        },
        Fun {
            name: "pow",
            binary: true,
            core: core_math::pow,
            px: pxfm::f_pow,
            range: (0.0, 10.0),
            exps: (-20, 20),
            signed: false,
        },
        Fun {
            name: "hypot",
            binary: true,
            core: core_math::hypot,
            px: pxfm::f_hypot,
            range: (-1000.0, 1000.0),
            exps: (-500, 500),
            signed: true,
        },
    ];
    let mut state = 0x9e37_79b9_7f4a_7c15u64;
    println!(
        "# cesium-runtime's math vectors (src/elementary.rs; tests/elementary_vectors.rs; scripts/math-vectors.mjs)."
    );
    println!(
        "# Written by vectors/generate.rs with core-math 1.4.0 (CORE-MATH, correctly rounded) and pxfm 0.1.30."
    );
    println!(
        "# Each line: function, x, y (or -), CORE-MATH's result, and pxfm's where it differs; binary64 bits in hex."
    );
    for f in &funs {
        let mut inputs: Vec<(f64, f64)> = Vec::new();
        if f.binary {
            for &x in &EDGES[..18] {
                for &y in &[0.0, -0.0, 1.0, -1.0, 2.0, 0.5, -3.0, f64::NAN] {
                    inputs.push((x, y));
                }
            }
            for _ in 0..80 {
                inputs.push((
                    uniform(&mut state, f.range.0, f.range.1),
                    uniform(&mut state, -10.0, 10.0),
                ));
            }
            for _ in 0..80 {
                inputs.push((
                    spread(&mut state, f.exps.0, f.exps.1, f.signed),
                    spread(&mut state, f.exps.0, f.exps.1, true),
                ));
            }
            if f.name == "pow" {
                // Negative bases with integer powers, and powers near the ends of the range.
                for &(x, y) in &[
                    (-2.0, 3.0),
                    (-2.0, 4.0),
                    (-1.5, 7.0),
                    (10.0, -308.0),
                    (10.0, 308.0),
                    (2.0, -1074.0),
                    (0.5, 1023.5),
                ] {
                    inputs.push((x, y));
                }
            }
        } else {
            for &x in &EDGES {
                inputs.push((x, 0.0));
            }
            for _ in 0..80 {
                inputs.push((uniform(&mut state, f.range.0, f.range.1), 0.0));
            }
            for _ in 0..80 {
                inputs.push((spread(&mut state, f.exps.0, f.exps.1, f.signed), 0.0));
            }
            if f.name == "exp" {
                // The subnormal range, where pxfm 0.1.30's issue 97 reports misrounding.
                for _ in 0..20 {
                    inputs.push((uniform(&mut state, -745.0, -708.0), 0.0));
                }
            }
        }
        for (x, y) in inputs {
            let c = (f.core)(x, y);
            let p = (f.px)(x, y);
            let ys = if f.binary {
                format!("{:016x}", y.to_bits())
            } else {
                "-".into()
            };
            let same = c.to_bits() == p.to_bits() || (c.is_nan() && p.is_nan());
            if same {
                println!("{} {:016x} {ys} {:016x}", f.name, x.to_bits(), c.to_bits());
            } else {
                println!(
                    "{} {:016x} {ys} {:016x} {:016x}",
                    f.name,
                    x.to_bits(),
                    c.to_bits(),
                    p.to_bits()
                );
            }
        }
    }
}
