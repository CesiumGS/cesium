//! The one module for transcendentals (CS-1414's answer: bit for bit on the
//! CPU, through pxfm).
//!
//! Every CPU evaluation of a transcendental in this workspace, the column
//! evaluator's and constant folding's alike, calls a function here, and each
//! of them calls pxfm (pinned to `=0.1.30` in this crate's `Cargo.toml`).
//! Never Rust's own `f64` methods for these (`f64::sin` and the rest call each
//! platform's `libm`, which differ between a native and a WebAssembly build),
//! and never JavaScript's `Math`. pxfm is pure Rust with no platform calls,
//! but it doesn't run the same arithmetic on every target. It uses a hardware
//! fused multiply-add on aarch64 (and on x86 built with `+fma`), and an
//! unfused or emulated one on wasm32 and default x86_64, chosen at compile
//! time. On x86 and x86_64 it also picks the path of `exp`, `expm1`, `atan`,
//! `atan2` and `cbrt` at run time, by the CPU's features. So builds agree
//! only where both paths round the same way. What has been checked: a native
//! arm64 build and a wasm32 build agree bit for bit on the 4,473 recorded
//! vectors (about 186 per function), with the recorded differences from
//! CORE-MATH below; and, on the seeded cross-build check (`src/seeded.rs`,
//! CS-1812, 2,048 inputs for each of 40 groups), native arm64, native x86_64
//! under Rosetta (with and without SSE4.1) and wasm32 agree on all 81,920
//! results, after the `pow` guard below. Rosetta shows no AVX or FMA, so
//! x86_64's run-time AVX and FMA paths run only where CI's runner or another
//! x86_64 CPU runs `cargo test` (`tests/seeded_record.rs`) and
//! `scripts/math-cross-build.mjs`.
//!
//! What isn't here, because IEEE 754 already gives one answer on every target:
//! `sqrt`, `floor`, `ceil`, `trunc`, `abs`, `min`, `max`, and `+ - * /`.
//!
//! **The test oracle is CORE-MATH** (correctly rounded): `tests/elementary_vectors.rs`
//! checks every function here against CORE-MATH 1.4.0's results, and records
//! where pxfm 0.1.30 differs. `scripts/math-vectors.mjs` runs the same vectors
//! through a WebAssembly build of this module, so the two builds are checked
//! bit for bit against one record. pxfm's own reports of where 0.1.30 isn't
//! correctly rounded (its issues 97 and 98, read on 2026-12-04) are the
//! wrappers' guards below where a guard is cheap, and so is `sinh`'s sign of
//! zero, which the WebAssembly check found (the fused and emulated paths
//! differ there). Two differences stay recorded, and native arm64 and wasm32
//! give the same wrong answer at each recorded vector: `hypot`'s one-unit
//! misrounding and `pow`'s subnormal results through pxfm's `exp10`.
//!
//! The GPU stays free (CS-1414): the writers use the shading language's own
//! built-ins and float32 forms.

/// e^x.
pub fn exp(x: f64) -> f64 {
    pxfm::f_exp(x)
}
/// e^x − 1, exact near zero.
pub fn expm1(x: f64) -> f64 {
    pxfm::f_expm1(x)
}
/// The natural logarithm.
pub fn ln(x: f64) -> f64 {
    pxfm::f_log(x)
}
/// ln(1 + x), exact near zero.
pub fn ln_1p(x: f64) -> f64 {
    pxfm::f_log1p(x)
}
pub fn log2(x: f64) -> f64 {
    pxfm::f_log2(x)
}
pub fn log10(x: f64) -> f64 {
    pxfm::f_log10(x)
}
pub fn sin(x: f64) -> f64 {
    pxfm::f_sin(x)
}
pub fn cos(x: f64) -> f64 {
    pxfm::f_cos(x)
}
pub fn tan(x: f64) -> f64 {
    pxfm::f_tan(x)
}
pub fn asin(x: f64) -> f64 {
    pxfm::f_asin(x)
}
pub fn acos(x: f64) -> f64 {
    pxfm::f_acos(x)
}
pub fn atan(x: f64) -> f64 {
    pxfm::f_atan(x)
}
/// The angle of (x, y), in (−π, π].
///
/// pxfm 0.1.30 returns +0 for an angle that underflows to zero with `x > 0`
/// and `y < 0` (its issue 98); the angle there has the sign of `y`.
pub fn atan2(y: f64, x: f64) -> f64 {
    let r = pxfm::f_atan2(y, x);
    if r == 0.0 && x > 0.0 {
        0.0f64.copysign(y)
    } else {
        r
    }
}
/// sinh(±0) is ±0. pxfm 0.1.30 gives +0 for −0 where its fused
/// multiply-add is emulated (a WebAssembly build), and −0 where the hardware
/// has one (found by `scripts/math-vectors.mjs`); the guard gives both builds
/// IEEE 754's answer.
pub fn sinh(x: f64) -> f64 {
    if x == 0.0 { x } else { pxfm::f_sinh(x) }
}
pub fn cosh(x: f64) -> f64 {
    pxfm::f_cosh(x)
}
pub fn tanh(x: f64) -> f64 {
    pxfm::f_tanh(x)
}
pub fn asinh(x: f64) -> f64 {
    pxfm::f_asinh(x)
}
pub fn acosh(x: f64) -> f64 {
    pxfm::f_acosh(x)
}
pub fn atanh(x: f64) -> f64 {
    pxfm::f_atanh(x)
}
pub fn cbrt(x: f64) -> f64 {
    pxfm::f_cbrt(x)
}
/// x^y, as IEEE 754's `pow`.
///
/// pxfm 0.1.30 returns NaN for `pow(1, NaN)` and `pow(NaN, 0)` (its issue
/// 98); IEEE 754 and CORE-MATH give 1 for any `y` when `x` is 1, and for any
/// `x` when `y` is ±0.
///
/// It also decides "is `y` an odd integer" differently by target, which
/// changes `pow(±0, y)` and `pow(±infinity, y)` (found by the seeded
/// cross-build check, CS-1812): on aarch64, and on x86 built with SSE4.1
/// (every Apple x86_64 build), it is `y as i64 & 1`, true for 709.78 and for
/// 1e300 (whose cast saturates to an odd number); elsewhere, wasm32 and the
/// default Linux and Windows x86_64 builds included, it reads the bits, which
/// is right. So `pow(-0, 709.78)` gave -0 on arm64 and +0 on wasm32, and
/// `pow(-0, -3.2)` gave -inf and +inf. Those two cases are decided here, by
/// the bits, before pxfm sees them.
pub fn pow(x: f64, y: f64) -> f64 {
    if x == 1.0 || y == 0.0 {
        return 1.0;
    }
    if (x == 0.0 || x.is_infinite()) && !y.is_nan() {
        let negative = x.is_sign_negative() && is_odd_integer(y);
        let small = if x == 0.0 { y > 0.0 } else { y < 0.0 };
        return match (small, negative) {
            (true, true) => -0.0,
            (true, false) => 0.0,
            (false, true) => f64::NEG_INFINITY,
            (false, false) => f64::INFINITY,
        };
    }
    pxfm::f_pow(x, y)
}

/// Whether `y` is an odd integer, by value: a finite number below 2⁵³ in
/// magnitude (above it every double is an even integer) that a cast to a
/// 64-bit integer keeps whole, with its low bit set.
fn is_odd_integer(y: f64) -> bool {
    y.abs() < 9_007_199_254_740_992.0 && (y as i64) as f64 == y && (y as i64) & 1 == 1
}

/// sqrt(x² + y²) with no overflow or underflow of the squares.
///
/// pxfm 0.1.30 rounds one unit the wrong way on about 16 % of ordinary
/// inputs (its issue 98). At the recorded vectors native arm64 and wasm32
/// give the same result, so it is kept, and `tests/elementary_vectors.rs` records
/// each such point.
pub fn hypot(x: f64, y: f64) -> f64 {
    pxfm::f_hypot(x, y)
}

/// Each function by name, for the vector tests and the WebAssembly check.
/// `y` is ignored by the functions of one argument.
pub fn by_name(name: &str) -> Option<fn(f64, f64) -> f64> {
    Some(match name {
        "exp" => |x, _| exp(x),
        "expm1" => |x, _| expm1(x),
        "log" => |x, _| ln(x),
        "log1p" => |x, _| ln_1p(x),
        "log2" => |x, _| log2(x),
        "log10" => |x, _| log10(x),
        "sin" => |x, _| sin(x),
        "cos" => |x, _| cos(x),
        "tan" => |x, _| tan(x),
        "asin" => |x, _| asin(x),
        "acos" => |x, _| acos(x),
        "atan" => |x, _| atan(x),
        "atan2" => atan2,
        "sinh" => |x, _| sinh(x),
        "cosh" => |x, _| cosh(x),
        "tanh" => |x, _| tanh(x),
        "asinh" => |x, _| asinh(x),
        "acosh" => |x, _| acosh(x),
        "atanh" => |x, _| atanh(x),
        "cbrt" => |x, _| cbrt(x),
        "pow" => pow,
        "hypot" => hypot,
        _ => return None,
    })
}

/// The names `by_name` knows, in a fixed order.
pub const NAMES: [&str; 22] = [
    "exp", "expm1", "log", "log1p", "log2", "log10", "sin", "cos", "tan", "asin", "acos", "atan",
    "atan2", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "cbrt", "pow", "hypot",
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_name_has_a_function() {
        for name in NAMES {
            assert!(by_name(name).is_some(), "{name}");
        }
        assert!(by_name("sqrt").is_none());
    }

    #[test]
    fn guards_the_special_values_pxfm_misses() {
        assert_eq!(pow(1.0, f64::NAN), 1.0);
        assert_eq!(pow(f64::NAN, 0.0), 1.0);
        assert_eq!(pow(f64::NAN, -0.0), 1.0);
        assert!(pow(f64::NAN, 1.0).is_nan());
        let tiny = atan2(-f64::MIN_POSITIVE * 1e-10, 1e300);
        assert_eq!(tiny, 0.0);
        assert!(tiny.is_sign_negative());
        assert_eq!(atan2(-0.0, -1.0), -std::f64::consts::PI);
        assert!(sinh(-0.0).is_sign_negative() && sinh(0.0).is_sign_positive());
    }

    /// The cases the seeded cross-build check found (CS-1812): pxfm's own
    /// answer depends on the target for each.
    #[test]
    fn pow_of_zero_and_infinity_follows_ieee_on_every_target() {
        let bits = f64::to_bits;
        // y not an integer: never odd, so the sign is +.
        assert_eq!(bits(pow(-0.0, 709.78)), bits(0.0));
        assert_eq!(bits(pow(-0.0, -3.2)), bits(f64::INFINITY));
        assert_eq!(bits(pow(f64::NEG_INFINITY, 0.5)), bits(f64::INFINITY));
        assert_eq!(bits(pow(f64::NEG_INFINITY, -0.5)), bits(0.0));
        // y an even integer too large for a 64-bit integer: still even.
        assert_eq!(bits(pow(-0.0, 1e300)), bits(0.0));
        assert_eq!(bits(pow(f64::NEG_INFINITY, 1e300)), bits(f64::INFINITY));
        assert_eq!(bits(pow(f64::NEG_INFINITY, -1e300)), bits(0.0));
        // y an odd integer: the sign of x survives.
        assert_eq!(bits(pow(-0.0, 3.0)), bits(-0.0));
        assert_eq!(bits(pow(-0.0, -3.0)), bits(f64::NEG_INFINITY));
        assert_eq!(bits(pow(f64::NEG_INFINITY, 3.0)), bits(f64::NEG_INFINITY));
        assert_eq!(bits(pow(f64::NEG_INFINITY, -3.0)), bits(-0.0));
        assert_eq!(bits(pow(-0.0, 9_007_199_254_740_991.0)), bits(-0.0));
        // y even, or x positive.
        assert_eq!(bits(pow(-0.0, 2.0)), bits(0.0));
        assert_eq!(bits(pow(0.0, 3.0)), bits(0.0));
        assert_eq!(bits(pow(0.0, -3.0)), bits(f64::INFINITY));
        assert_eq!(bits(pow(f64::INFINITY, -3.0)), bits(0.0));
        assert_eq!(bits(pow(f64::INFINITY, 3.0)), bits(f64::INFINITY));
        // y infinite.
        assert_eq!(bits(pow(-0.0, f64::INFINITY)), bits(0.0));
        assert_eq!(bits(pow(-0.0, f64::NEG_INFINITY)), bits(f64::INFINITY));
        assert_eq!(
            bits(pow(f64::NEG_INFINITY, f64::INFINITY)),
            bits(f64::INFINITY)
        );
        assert_eq!(bits(pow(f64::NEG_INFINITY, f64::NEG_INFINITY)), bits(0.0));
        // y NaN: NaN.
        assert!(pow(0.0, f64::NAN).is_nan());
        // IEEE 754: pow(-1, ±infinity) is 1.
        assert_eq!(bits(pow(-1.0, f64::INFINITY)), bits(1.0));
        assert_eq!(bits(pow(-1.0, f64::NEG_INFINITY)), bits(1.0));
        assert!(pow(f64::NEG_INFINITY, f64::NAN).is_nan());
    }

    #[test]
    fn odd_integers_by_value() {
        for y in [
            1.0,
            -1.0,
            3.0,
            -3.0,
            9_007_199_254_740_991.0,
            -9_007_199_254_740_991.0,
        ] {
            assert!(is_odd_integer(y), "{y}");
        }
        for y in [
            0.0,
            2.0,
            -2.0,
            0.5,
            709.78,
            -3.2,
            1e300,
            9_007_199_254_740_992.0,
            9.3e18,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NAN,
        ] {
            assert!(!is_odd_integer(y), "{y}");
        }
    }
}
