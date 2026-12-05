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
//! CORE-MATH below. A native x86_64 build hasn't been checked.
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
pub fn pow(x: f64, y: f64) -> f64 {
    if x == 1.0 || y == 0.0 {
        return 1.0;
    }
    pxfm::f_pow(x, y)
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
}
