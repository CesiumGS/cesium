//! Float32 forms for the ops the shading languages' built-ins get wrong or
//! don't have: asinh, acosh, atanh, expm1, log1p and hypot. Ported from 2.0's
//! TypeScript (`packages/core/src/ir/float32Forms.ts`, CS-371), where each
//! form's accuracy is stated and measured. The built-ins cancel near zero
//! (log(1 + x) has no bits left for a small x), so each form is a short series
//! where the argument is small and a formula in exp, log and sqrt elsewhere.
//!
//! One tree per op, spelled in WGSL by the writer. The GPU is
//! free (CS-1414): these are float32 approximations, held by the readback
//! suite's tolerances, never bit for bit with the CPU.

/// An expression over `x` (and `y`, for hypot).
pub(crate) enum Expr {
    X,
    Y,
    N(f64),
    F(&'static str, Box<Expr>),
    B(&'static str, Box<Expr>, Box<Expr>),
    /// `yes` where `a < b`, else `no`.
    Pick {
        no: Box<Expr>,
        yes: Box<Expr>,
        a: Box<Expr>,
        b: Box<Expr>,
    },
}

use Expr::*;

fn n(v: f64) -> Expr {
    N(v)
}
fn f(name: &'static str, a: Expr) -> Expr {
    F(name, Box::new(a))
}
fn b(op: &'static str, a: Expr, c: Expr) -> Expr {
    B(op, Box::new(a), Box::new(c))
}
fn add(a: Expr, c: Expr) -> Expr {
    b("+", a, c)
}
fn sub(a: Expr, c: Expr) -> Expr {
    b("-", a, c)
}
fn mul(a: Expr, c: Expr) -> Expr {
    b("*", a, c)
}
fn div(a: Expr, c: Expr) -> Expr {
    b("/", a, c)
}
fn pick(no: Expr, yes: Expr, a: Expr, c: Expr) -> Expr {
    Pick {
        no: Box::new(no),
        yes: Box::new(yes),
        a: Box::new(a),
        b: Box::new(c),
    }
}

/// c0 + u (c1 + u (c2 + …)), the last coefficient innermost. `u` is built
/// once per use, so it is a function.
fn horner(u: &dyn Fn() -> Expr, coefficients: &[f64]) -> Expr {
    let mut acc = n(*coefficients.last().unwrap());
    for c in coefficients[..coefficients.len() - 1].iter().rev() {
        acc = add(n(*c), mul(u(), acc));
    }
    acc
}

/// 1 / (2k + 1): the series of atanh and of log1p's z.
fn odd_reciprocals(count: usize) -> Vec<f64> {
    (0..count).map(|k| 1.0 / (2 * k + 1) as f64).collect()
}

/// 1 / (k + 1)!: expm1(x) = x (1 + x/2 + x²/6 + …).
fn expm1_coefficients(count: usize) -> Vec<f64> {
    let mut out = Vec::with_capacity(count);
    let mut factorial = 1.0;
    for k in 0..count {
        factorial *= (k + 1) as f64;
        out.push(1.0 / factorial);
    }
    out
}

/// asinh(x) = x Σ c_k x^(2k), c_k = (−1)^k (2k)! / (4^k (k!)² (2k + 1)).
fn asinh_coefficients(count: usize) -> Vec<f64> {
    let mut out = Vec::with_capacity(count);
    let mut ratio = 1.0;
    for k in 0..count {
        if k > 0 {
            ratio *= (2 * k - 1) as f64 / (2 * k) as f64;
        }
        let sign = if k % 2 == 1 { -1.0 } else { 1.0 };
        out.push(sign * ratio / (2 * k + 1) as f64);
    }
    out
}

const SMALLEST_NORMAL: f64 = 1.17549435e-38;

/// The form for `op`, by its name in `ops::Op::name`.
pub(crate) fn form(op: &str) -> Option<Expr> {
    Some(match op {
        "expm1" => pick(
            sub(f("exp", X), n(1.0)),
            mul(X, horner(&|| X, &expm1_coefficients(9))),
            f("abs", X),
            n(0.5),
        ),
        // z = x / (2 + x); log1p(x) = 2 z (1 + z²/3 + z⁴/5 + …) on (−0.5, 1).
        "log1p" => {
            let z = || div(X, add(n(2.0), X));
            pick(
                f("log", add(n(1.0), X)),
                mul(
                    mul(n(2.0), z()),
                    horner(&|| mul(z(), z()), &odd_reciprocals(8)),
                ),
                f("abs", sub(X, n(0.25))),
                n(0.75),
            )
        }
        "atanh" => pick(
            mul(n(0.5), f("log", div(add(n(1.0), X), sub(n(1.0), X)))),
            mul(X, horner(&|| mul(X, X), &odd_reciprocals(8))),
            f("abs", X),
            n(1.0 / 3.0),
        ),
        "asinh" => pick(
            mul(
                f("sign", X),
                f(
                    "log",
                    pick(
                        mul(n(2.0), f("abs", X)),
                        add(f("abs", X), f("sqrt", add(mul(X, X), n(1.0)))),
                        f("abs", X),
                        n(1e18),
                    ),
                ),
            ),
            mul(X, horner(&|| mul(X, X), &asinh_coefficients(12))),
            f("abs", X),
            n(0.5),
        ),
        // acosh(x) = log(x + sqrt((x − 1)(x + 1))); a series in t = x − 1 near 1.
        "acosh" => {
            let t = || sub(X, n(1.0));
            pick(
                f(
                    "log",
                    pick(
                        mul(n(2.0), X),
                        add(X, f("sqrt", mul(t(), add(X, n(1.0))))),
                        X,
                        n(1e18),
                    ),
                ),
                mul(
                    f("sqrt", mul(n(2.0), t())),
                    horner(&|| mul(t(), n(0.5)), &asinh_coefficients(12)),
                ),
                X,
                n(1.5),
            )
        }
        // M sqrt(1 + r²), M the larger magnitude and r = N / M ≤ 1, clamped so
        // relaxed math can't rewrite (N / M)² as N² / M² (CS-371).
        "hypot" => {
            let big = || b("max", f("abs", X), f("abs", Y));
            let small = b("min", f("abs", X), f("abs", Y));
            let divisor = pick(big(), n(1.0), big(), n(SMALLEST_NORMAL));
            let r = || b("min", div(clone(&small), clone(&divisor)), n(1.0));
            mul(big(), f("sqrt", add(n(1.0), mul(r(), r()))))
        }
        _ => return None,
    })
}

fn clone(e: &Expr) -> Expr {
    match e {
        X => X,
        Y => Y,
        N(v) => N(*v),
        F(name, a) => F(name, Box::new(clone(a))),
        B(op, a, c) => B(op, Box::new(clone(a)), Box::new(clone(c))),
        Pick { no, yes, a, b } => Pick {
            no: Box::new(clone(no)),
            yes: Box::new(clone(yes)),
            a: Box::new(clone(a)),
            b: Box::new(clone(b)),
        },
    }
}

/// Spells `e` on operand names, with a language's constant and conditional.
pub(crate) fn spell(
    e: &Expr,
    names: &[String],
    k: &dyn Fn(f64) -> String,
    pick: &dyn Fn(String, String, String, String) -> String,
) -> String {
    let go = |e: &Expr| spell(e, names, k, pick);
    match e {
        X => names[0].clone(),
        Y => names[1].clone(),
        N(v) => k(*v),
        F(name, a) => format!("{name}({})", go(a)),
        B(op, a, c) if *op == "max" || *op == "min" => format!("{op}({}, {})", go(a), go(c)),
        B(op, a, c) => format!("({} {op} {})", go(a), go(c)),
        Pick { no, yes, a, b } => pick(go(no), go(yes), go(a), go(b)),
    }
}

/// The form evaluated in float32 arithmetic with correctly rounded exp, log
/// and sqrt (here pxfm's binary64 functions rounded once to float32, which is
/// as good on these arguments), for the forms' own tests.
#[cfg(test)]
pub(crate) fn eval_f32(e: &Expr, x: f32, y: f32) -> f32 {
    let go = |e: &Expr| eval_f32(e, x, y);
    match e {
        X => x,
        Y => y,
        N(v) => *v as f32,
        F(name, a) => {
            let a = go(a);
            match *name {
                "abs" => a.abs(),
                "sign" => {
                    if a > 0.0 {
                        1.0
                    } else if a < 0.0 {
                        -1.0
                    } else {
                        a
                    }
                }
                "sqrt" => a.sqrt(),
                "exp" => crate::math::exp(a as f64) as f32,
                "log" => crate::math::ln(a as f64) as f32,
                _ => unreachable!(),
            }
        }
        B(op, a, c) => {
            let (a, c) = (go(a), go(c));
            match *op {
                "+" => a + c,
                "-" => a - c,
                "*" => a * c,
                "/" => a / c,
                "max" => a.max(c),
                "min" => a.min(c),
                _ => unreachable!(),
            }
        }
        Pick { no, yes, a, b } => {
            if go(a) < go(b) {
                go(yes)
            } else {
                go(no)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Units in the last place of float32 between `got` and the binary64 `want`.
    fn ulps(got: f32, want: f64) -> f64 {
        let w = want as f32;
        let spacing = (f32::from_bits(w.abs().to_bits() + 1) - w.abs()) as f64;
        ((got as f64) - want).abs() / spacing
    }

    #[test]
    fn holds_each_forms_stated_accuracy_in_float32() {
        // The claims of float32Forms.ts, on a sweep of each domain.
        // A form's name, its domain, its stated accuracy, and the CPU's function.
        type Claim = (&'static str, f64, f64, f64, fn(f64) -> f64);
        let cases: [Claim; 5] = [
            ("asinh", -1e6, 1e6, 4.0, crate::math::asinh),
            ("acosh", 1.0, 1e6, 2.0, crate::math::acosh),
            ("atanh", -0.999, 0.999, 3.0, crate::math::atanh),
            ("expm1", -20.0, 20.0, 2.0, crate::math::expm1),
            ("log1p", -0.999, 1e6, 3.0, crate::math::ln_1p),
        ];
        for (name, lo, hi, claim, exact) in cases {
            let e = form(name).unwrap();
            let mut worst: f64 = 0.0;
            for i in 0..=20_000 {
                let t = i as f64 / 20_000.0;
                // Dense near zero and near the ends.
                let x = if lo < 0.0 {
                    let s = (2.0 * t - 1.0).powi(5);
                    if s < 0.0 { -s * lo } else { s * hi }
                } else {
                    lo + (hi - lo) * t.powi(6)
                };
                let x = x as f32;
                let want = exact(x as f64);
                if !want.is_finite() || want == 0.0 {
                    continue;
                }
                worst = worst.max(ulps(eval_f32(&e, x, 0.0), want));
            }
            assert!(worst <= claim, "{name}: {worst} ulps, claimed {claim}");
        }
    }

    #[test]
    fn spells_hypot_without_squaring_an_operand() {
        let e = form("hypot").unwrap();
        let text = spell(
            &e,
            &["a".into(), "b".into()],
            &|v| format!("{v}"),
            &|no, yes, a, b| format!("pick({no}, {yes}, {a} < {b})"),
        );
        assert!(
            !text.contains("(a * a)") && !text.contains("(b * b)"),
            "{text}"
        );
        assert_eq!(eval_f32(&e, 3.0, 4.0), 5.0);
        assert_eq!(eval_f32(&e, 0.0, 0.0), 0.0);
        assert!((eval_f32(&e, 1e30, 1e30) as f64 - 1.4142135e30).abs() < 1e24);
    }
}
