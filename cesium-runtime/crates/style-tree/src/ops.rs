//! The ops: what each one means in binary64, its type rule, and its unit
//! rule. Constant folding and the column evaluator share the meanings
//! (`unary`, `binary`, `ternary`), so a folded constant is the value the
//! evaluator would have computed.
//!
//! Formulas are `KHR_interactivity`'s where they differ from WGSL's at the
//! edges, because they are what made 1.x styles exact (`docs/design/core-ir.md`,
//! finding 1). Not a conformance goal: a choice of formulas, each written
//! beside its op.

use crate::math;
use crate::types::{Base, Ty, Value};

/// An op. The leaves (`Const`, `Literal`, `Input`) are made by the tree's own
/// calls; every other op goes through `Tree::op`.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Op {
    /// A folded constant, written inline.
    Const(Value),
    /// A literal slot: a value from the source that a value edit rewrites as a
    /// uniform write. Never folded, and never merged with another slot.
    Literal(u32),
    /// The tree's input of this index (its rate says where it comes from).
    Input(u32),

    // Unary, float_n -> float_n, lane by lane.
    Abs,
    Sign,
    Trunc,
    Floor,
    Ceil,
    /// Halves away from zero (1.x's `round` is `floor(x + 0.5)` for x ≥ 0).
    Round,
    /// x − floor(x).
    Fract,
    Neg,
    /// min(max(x, 0), 1).
    Saturate,
    Sqrt,
    Cbrt,
    Exp,
    Log,
    Log2,
    Log10,
    Sin,
    Cos,
    Tan,
    Asin,
    Acos,
    Atan,
    Sinh,
    Cosh,
    Tanh,
    Asinh,
    Acosh,
    Atanh,
    Expm1,
    Log1p,

    // Binary, (float_n, float_n) -> float_n, lane by lane.
    Add,
    Sub,
    Mul,
    Div,
    /// The truncated remainder, as WGSL's `%` and JavaScript's `%`.
    Rem,
    Min,
    Max,
    Pow,
    Atan2,
    Hypot,

    // Ternary, lane by lane.
    /// min(max(a, min(b, c)), max(b, c)): reversed bounds are allowed.
    Clamp,
    /// (1 − t) a + t b, in that form (it decides the last bit).
    Mix,
    /// t = saturate((x − min(a, b)) / |b − a|), t² (3 − 2t): the ramp always rises.
    SmoothStep,

    // Comparisons: floats (one lane), ints; `Eq` and `Ne` also bools and strings.
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,

    // Logic.
    And,
    Or,
    Not,

    /// (condition, when true, when false).
    Select,

    // Vectors.
    Length,
    /// Zero components where the length is 0, infinite or NaN.
    Normalize,
    /// The sum a_x b_x + a_y b_y + …, from the first product.
    Dot,
    Cross,
    /// Floats into a vector of 2 to 4 lanes.
    Combine,
    /// One lane of a vector.
    Extract(u8),

    // Conversions.
    BoolToFloat,
    IntToFloat,

    // The missing value (CS-1142).
    /// Whether the operand is missing. Never missing itself.
    IsMissing,
    /// The first operand where it isn't missing, else the second.
    Coalesce,
}

impl Op {
    /// The op's name in listings and refusals.
    pub fn name(&self) -> String {
        match self {
            Op::Const(_) => "const".into(),
            Op::Literal(_) => "literal".into(),
            Op::Input(_) => "input".into(),
            Op::Extract(i) => format!("extract.{}", b"xyzw"[*i as usize] as char),
            other => {
                let debug = format!("{other:?}");
                let mut out = String::new();
                for (i, c) in debug.chars().enumerate() {
                    if i == 0 {
                        out.push(c.to_ascii_lowercase());
                    } else {
                        out.push(c);
                    }
                }
                out
            }
        }
    }

    /// Operand order doesn't matter (for hash-consing).
    pub fn commutative(&self) -> bool {
        matches!(
            self,
            Op::Add
                | Op::Mul
                | Op::Min
                | Op::Max
                | Op::Eq
                | Op::Ne
                | Op::And
                | Op::Or
                | Op::Dot
                | Op::Hypot
        )
    }

    pub(crate) fn kind(&self) -> Kind {
        use Op::*;
        match self {
            Abs | Sign | Trunc | Floor | Ceil | Round | Fract | Neg | Saturate | Sqrt | Cbrt
            | Exp | Log | Log2 | Log10 | Sin | Cos | Tan | Asin | Acos | Atan | Sinh | Cosh
            | Tanh | Asinh | Acosh | Atanh | Expm1 | Log1p => Kind::Unary,
            Add | Sub | Mul | Div | Rem | Min | Max | Pow | Atan2 | Hypot => Kind::Binary,
            Clamp | Mix | SmoothStep => Kind::Ternary,
            Eq | Ne | Lt | Le | Gt | Ge => Kind::Compare,
            And | Or | Not => Kind::Logic,
            _ => Kind::Special,
        }
    }

    /// Ops whose operands must have no unit, and whose result has none.
    fn needs_unitless(&self) -> bool {
        use Op::*;
        matches!(
            self,
            Cbrt | Sqrt
                | Exp
                | Log
                | Log2
                | Log10
                | Sin
                | Cos
                | Tan
                | Asin
                | Acos
                | Atan
                | Sinh
                | Cosh
                | Tanh
                | Asinh
                | Acosh
                | Atanh
                | Expm1
                | Log1p
                | Pow
        )
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Kind {
    Unary,
    Binary,
    Ternary,
    Compare,
    Logic,
    Special,
}

/// The binary64 meaning of a unary op, on one lane.
pub fn unary(op: &Op, a: f64) -> f64 {
    match op {
        Op::Abs => a.abs(),
        // JavaScript's Math.sign: ±0 and NaN stay as they are.
        Op::Sign => {
            if a > 0.0 {
                1.0
            } else if a < 0.0 {
                -1.0
            } else {
                a
            }
        }
        Op::Trunc => a.trunc(),
        Op::Floor => a.floor(),
        Op::Ceil => a.ceil(),
        // f64::round is halves away from zero, and exact.
        Op::Round => a.round(),
        Op::Fract => a - a.floor(),
        Op::Neg => -a,
        // Not `clamp`: NaN saturates to 0 here, as `max` then `min` give it,
        // where `f64::clamp` would keep the NaN.
        #[allow(clippy::manual_clamp)]
        Op::Saturate => a.max(0.0).min(1.0),
        Op::Sqrt => a.sqrt(),
        Op::Cbrt => math::cbrt(a),
        Op::Exp => math::exp(a),
        Op::Log => math::ln(a),
        Op::Log2 => math::log2(a),
        Op::Log10 => math::log10(a),
        Op::Sin => math::sin(a),
        Op::Cos => math::cos(a),
        Op::Tan => math::tan(a),
        Op::Asin => math::asin(a),
        Op::Acos => math::acos(a),
        Op::Atan => math::atan(a),
        Op::Sinh => math::sinh(a),
        Op::Cosh => math::cosh(a),
        Op::Tanh => math::tanh(a),
        Op::Asinh => math::asinh(a),
        Op::Acosh => math::acosh(a),
        Op::Atanh => math::atanh(a),
        Op::Expm1 => math::expm1(a),
        Op::Log1p => math::ln_1p(a),
        other => unreachable!("{} isn't unary", other.name()),
    }
}

/// JavaScript's Math.min and Math.max: a NaN operand gives NaN, and −0 is
/// below +0. (`f64::min` drops a NaN.)
fn js_min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a < b || (a == b && a.is_sign_negative()) {
        a
    } else {
        b
    }
}

fn js_max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a > b || (a == b && b.is_sign_negative()) {
        a
    } else {
        b
    }
}

/// The binary64 meaning of a binary op, on one lane.
pub fn binary(op: &Op, a: f64, b: f64) -> f64 {
    match op {
        Op::Add => a + b,
        Op::Sub => a - b,
        Op::Mul => a * b,
        Op::Div => a / b,
        // Rust's `%` on f64 is the truncated remainder (fmod), exactly.
        Op::Rem => a % b,
        Op::Min => js_min(a, b),
        Op::Max => js_max(a, b),
        Op::Pow => math::pow(a, b),
        Op::Atan2 => math::atan2(a, b),
        Op::Hypot => math::hypot(a, b),
        other => unreachable!("{} isn't binary", other.name()),
    }
}

/// The binary64 meaning of a ternary op, on one lane.
pub fn ternary(op: &Op, a: f64, b: f64, c: f64) -> f64 {
    match op {
        Op::Clamp => js_min(js_max(a, js_min(b, c)), js_max(b, c)),
        Op::Mix => (1.0 - c) * a + c * b,
        Op::SmoothStep => {
            let t = js_min(js_max((c - js_min(a, b)) / (b - a).abs(), 0.0), 1.0);
            t * t * (3.0 - 2.0 * t)
        }
        other => unreachable!("{} isn't ternary", other.name()),
    }
}

/// The binary64 meaning of a float comparison.
pub fn compare(op: &Op, a: f64, b: f64) -> bool {
    match op {
        Op::Eq => a == b,
        Op::Ne => a != b,
        Op::Lt => a < b,
        Op::Le => a <= b,
        Op::Gt => a > b,
        Op::Ge => a >= b,
        other => unreachable!("{} isn't a comparison", other.name()),
    }
}

/// A comparison of two ordered values (ints, string ids, bools).
pub fn compare_ord<T: PartialOrd>(op: &Op, a: T, b: T) -> bool {
    match op {
        Op::Eq => a == b,
        Op::Ne => a != b,
        Op::Lt => a < b,
        Op::Le => a <= b,
        Op::Gt => a > b,
        Op::Ge => a >= b,
        other => unreachable!("{} isn't a comparison", other.name()),
    }
}

/// The length of a vector: `hypot` over its lanes, folded left.
pub fn length(v: &[f64]) -> f64 {
    v[1..]
        .iter()
        .fold(v[0].abs(), |acc, &x| math::hypot(acc, x))
}

/// Zero components where the length is 0, infinite or NaN.
pub fn normalize(v: &[f64], out: &mut [f64]) {
    let l = if v.len() == 1 { v[0].abs() } else { length(v) };
    let ok = l > 0.0 && l.is_finite();
    for (o, x) in out.iter_mut().zip(v) {
        *o = if ok { x / l } else { 0.0 };
    }
}

/// The spec's sum from the first product, so −0 products give −0.
pub fn dot(a: &[f64], b: &[f64]) -> f64 {
    a.iter()
        .zip(b)
        .skip(1)
        .fold(a[0] * b[0], |s, (x, y)| s + x * y)
}

pub fn cross(a: &[f64], b: &[f64], out: &mut [f64]) {
    out[0] = a[1] * b[2] - a[2] * b[1];
    out[1] = a[2] * b[0] - a[0] * b[2];
    out[2] = a[0] * b[1] - a[1] * b[0];
}

/// Why two units can't meet in `op`, naming both.
fn units_differ(op: &Op, a: &Option<String>, b: &Option<String>) -> String {
    let show = |u: &Option<String>| match u {
        Some(u) => format!("'{u}'"),
        None => "no unit".to_string(),
    };
    format!(
        "{}: the operands are in different units ({} and {})",
        op.name(),
        show(a),
        show(b)
    )
}

/// The result type of `op` on `args`, or a refusal naming the op and what's
/// wrong. Units: an op whose operands are added or compared needs one unit;
/// `mul` and `div` take one operand with a unit and one without (a ratio of
/// one unit has none); a transcendental takes no unit. Missing: the result
/// may be missing when an operand may be, except `isMissing` and `coalesce`.
pub fn type_of(op: &Op, args: &[&Ty]) -> Result<Ty, String> {
    let name = op.name();
    let arity = match op.kind() {
        Kind::Unary => 1,
        Kind::Binary | Kind::Compare => 2,
        Kind::Ternary => 3,
        Kind::Logic => {
            if *op == Op::Not {
                1
            } else {
                2
            }
        }
        Kind::Special => match op {
            Op::Select => 3,
            Op::Length
            | Op::Normalize
            | Op::Extract(_)
            | Op::BoolToFloat
            | Op::IntToFloat
            | Op::IsMissing => 1,
            Op::Dot | Op::Cross | Op::Coalesce => 2,
            Op::Combine => args.len().clamp(2, 4),
            Op::Const(_) | Op::Literal(_) | Op::Input(_) => {
                return Err(format!("{name} is a leaf; the tree makes leaves itself"));
            }
            _ => unreachable!(),
        },
    };
    if args.len() != arity {
        return Err(format!("{name} takes {arity} operands, not {}", args.len()));
    }
    let missing = args.iter().any(|t| t.missing);
    let unit0 = args[0].unit.clone();
    let same_float = || -> Result<Ty, String> {
        let base = args[0].base;
        if !matches!(base, Base::Float(_)) || args.iter().any(|t| t.base != base) {
            let shown: Vec<String> = args.iter().map(|t| t.to_string()).collect();
            return Err(format!(
                "{name} needs float operands of one type, not {}",
                shown.join(", ")
            ));
        }
        Ok(Ty {
            base,
            unit: None,
            missing,
        })
    };
    let same_unit = |from: usize, to: usize| -> Result<Option<String>, String> {
        for t in &args[from + 1..to] {
            if t.unit != args[from].unit {
                return Err(units_differ(op, &args[from].unit, &t.unit));
            }
        }
        Ok(args[from].unit.clone())
    };
    if op.needs_unitless()
        && let Some(t) = args.iter().find(|t| t.unit.is_some())
    {
        return Err(format!(
            "{name} takes no unit, and an operand is in '{}'",
            t.unit.as_deref().unwrap_or_default()
        ));
    }
    match op.kind() {
        Kind::Unary => {
            let t = same_float()?;
            let unit = match op {
                Op::Sign => None,
                _ => unit0,
            };
            Ok(Ty { unit, ..t })
        }
        Kind::Binary => {
            let t = same_float()?;
            let unit = match op {
                Op::Mul => match (&args[0].unit, &args[1].unit) {
                    (Some(a), Some(b)) => {
                        return Err(format!(
                            "mul: both operands have a unit ('{a}' and '{b}'); a product of units isn't a type here"
                        ));
                    }
                    (a, b) => a.clone().or(b.clone()),
                },
                Op::Div => match (&args[0].unit, &args[1].unit) {
                    (a, b) if a == b => None,
                    (a, None) => a.clone(),
                    (a, b) => return Err(units_differ(op, a, b)),
                },
                Op::Atan2 => {
                    same_unit(0, 2)?;
                    None
                }
                _ => same_unit(0, 2)?,
            };
            Ok(Ty { unit, ..t })
        }
        Kind::Ternary => {
            let t = same_float()?;
            let unit = match op {
                Op::Clamp => same_unit(0, 3)?,
                Op::Mix => {
                    if let Some(u) = &args[2].unit {
                        return Err(format!("mix: its weight takes no unit, and it is in '{u}'"));
                    }
                    same_unit(0, 2)?
                }
                Op::SmoothStep => {
                    same_unit(0, 3)?;
                    None
                }
                _ => unreachable!(),
            };
            Ok(Ty { unit, ..t })
        }
        Kind::Compare => {
            let (a, b) = (args[0], args[1]);
            if a.base != b.base {
                return Err(format!("{name} compares {a} with {b}"));
            }
            match a.base {
                Base::Float(1) | Base::Int => {}
                Base::Bool | Base::Str if matches!(op, Op::Eq | Op::Ne) => {}
                _ => return Err(format!("{name} doesn't compare {a}")),
            }
            same_unit(0, 2)?;
            Ok(Ty {
                base: Base::Bool,
                unit: None,
                missing,
            })
        }
        Kind::Logic => {
            if args.iter().any(|t| t.base != Base::Bool) {
                return Err(format!("{name} needs bools"));
            }
            Ok(Ty {
                base: Base::Bool,
                unit: None,
                missing,
            })
        }
        Kind::Special => match op {
            Op::Select => {
                if args[0].base != Base::Bool {
                    return Err(format!("select's condition is {}, not a bool", args[0]));
                }
                if args[1].base != args[2].base {
                    return Err(format!(
                        "select chooses between {} and {}",
                        args[1], args[2]
                    ));
                }
                let unit = same_unit(1, 3)?;
                Ok(Ty {
                    base: args[1].base,
                    unit,
                    missing,
                })
            }
            Op::Length => {
                same_float()?;
                Ok(Ty {
                    base: Base::Float(1),
                    unit: unit0,
                    missing,
                })
            }
            Op::Normalize => same_float(),
            Op::Dot | Op::Cross => {
                let t = same_float()?;
                if *op == Op::Cross && t.base != Base::Float(3) {
                    return Err("cross needs float3 operands".into());
                }
                let unit = match (&args[0].unit, &args[1].unit) {
                    (Some(a), Some(b)) => {
                        return Err(format!(
                            "{name}: both operands have a unit ('{a}' and '{b}'); a product of units isn't a type here"
                        ));
                    }
                    (a, b) => a.clone().or(b.clone()),
                };
                let base = if *op == Op::Dot {
                    Base::Float(1)
                } else {
                    t.base
                };
                Ok(Ty {
                    base,
                    unit,
                    missing,
                })
            }
            Op::Combine => {
                if args.iter().any(|t| t.base != Base::Float(1)) {
                    return Err("combine needs floats of one lane".into());
                }
                let unit = same_unit(0, args.len())?;
                Ok(Ty {
                    base: Base::Float(args.len() as u8),
                    unit,
                    missing,
                })
            }
            Op::Extract(i) => match args[0].base {
                Base::Float(n) if n >= 2 && *i < n => Ok(Ty {
                    base: Base::Float(1),
                    unit: unit0,
                    missing,
                }),
                _ => Err(format!(
                    "{name} needs a vector with that lane, not {}",
                    args[0]
                )),
            },
            Op::BoolToFloat | Op::IntToFloat => {
                let want = if *op == Op::BoolToFloat {
                    Base::Bool
                } else {
                    Base::Int
                };
                if args[0].base != want {
                    return Err(format!("{name} takes a {}, not {}", Ty::of(want), args[0]));
                }
                Ok(Ty {
                    base: Base::Float(1),
                    unit: None,
                    missing,
                })
            }
            Op::IsMissing => Ok(Ty::bool()),
            Op::Coalesce => {
                if args[0].base != args[1].base {
                    return Err(format!(
                        "coalesce chooses between {} and {}",
                        args[0], args[1]
                    ));
                }
                let unit = same_unit(0, 2)?;
                Ok(Ty {
                    base: args[0].base,
                    unit,
                    missing: args[0].missing && args[1].missing,
                })
            }
            _ => unreachable!(),
        },
    }
}

/// One op on constant values, in binary64: constant folding uses it, and it
/// agrees with the evaluator lane for lane. A missing operand gives the
/// missing value, except in `isMissing` and `coalesce`.
pub fn apply(op: &Op, args: &[&Value]) -> Value {
    match op {
        Op::IsMissing => return Value::Bool(matches!(args[0], Value::Missing)),
        Op::Coalesce => {
            return if matches!(args[0], Value::Missing) {
                args[1].clone()
            } else {
                args[0].clone()
            };
        }
        _ => {}
    }
    if args.iter().any(|v| matches!(v, Value::Missing)) {
        return Value::Missing;
    }
    let lanes = |v: &Value| -> Vec<f64> {
        match v {
            Value::Float(x) => x.clone(),
            _ => unreachable!("not a float"),
        }
    };
    match op.kind() {
        Kind::Unary => Value::Float(lanes(args[0]).iter().map(|&a| unary(op, a)).collect()),
        Kind::Binary => {
            let (a, b) = (lanes(args[0]), lanes(args[1]));
            Value::Float(a.iter().zip(&b).map(|(&x, &y)| binary(op, x, y)).collect())
        }
        Kind::Ternary => {
            let (a, b, c) = (lanes(args[0]), lanes(args[1]), lanes(args[2]));
            Value::Float(
                (0..a.len())
                    .map(|i| ternary(op, a[i], b[i], c[i]))
                    .collect(),
            )
        }
        Kind::Compare => Value::Bool(match (args[0], args[1]) {
            (Value::Float(a), Value::Float(b)) => compare(op, a[0], b[0]),
            (Value::Int(a), Value::Int(b)) => compare_ord(op, a, b),
            (Value::Bool(a), Value::Bool(b)) => compare_ord(op, a, b),
            (Value::Str(a), Value::Str(b)) => compare_ord(op, a, b),
            _ => unreachable!(),
        }),
        Kind::Logic => {
            let b = |v: &Value| matches!(v, Value::Bool(true));
            Value::Bool(match op {
                Op::And => b(args[0]) && b(args[1]),
                Op::Or => b(args[0]) || b(args[1]),
                Op::Not => !b(args[0]),
                _ => unreachable!(),
            })
        }
        Kind::Special => match op {
            Op::Select => {
                if matches!(args[0], Value::Bool(true)) {
                    args[1].clone()
                } else {
                    args[2].clone()
                }
            }
            Op::Length => Value::float(length(&lanes(args[0]))),
            Op::Normalize => {
                let v = lanes(args[0]);
                let mut out = vec![0.0; v.len()];
                normalize(&v, &mut out);
                Value::Float(out)
            }
            Op::Dot => Value::float(dot(&lanes(args[0]), &lanes(args[1]))),
            Op::Cross => {
                let mut out = vec![0.0; 3];
                cross(&lanes(args[0]), &lanes(args[1]), &mut out);
                Value::Float(out)
            }
            Op::Combine => Value::Float(args.iter().map(|v| lanes(v)[0]).collect()),
            Op::Extract(i) => Value::float(lanes(args[0])[*i as usize]),
            Op::BoolToFloat => Value::float(if matches!(args[0], Value::Bool(true)) {
                1.0
            } else {
                0.0
            }),
            // "This operation MUST NOT produce negative zero."
            Op::IntToFloat => match args[0] {
                Value::Int(i) => Value::float(*i as f64 + 0.0),
                _ => unreachable!(),
            },
            _ => unreachable!("{} has no meaning on values", op.name()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn f(x: f64) -> Value {
        Value::float(x)
    }

    #[test]
    fn writes_khr_formulas_at_the_edges() {
        // Reversed bounds.
        assert_eq!(ternary(&Op::Clamp, 5.0, 3.0, 1.0), 3.0);
        assert_eq!(ternary(&Op::Clamp, -5.0, 3.0, 1.0), 1.0);
        // The ramp always rises.
        assert_eq!(
            ternary(&Op::SmoothStep, 1.0, 0.0, 0.25),
            ternary(&Op::SmoothStep, 0.0, 1.0, 0.25)
        );
        // Halves away from zero.
        assert_eq!(unary(&Op::Round, 2.5), 3.0);
        assert_eq!(unary(&Op::Round, -2.5), -3.0);
        assert_eq!(unary(&Op::Round, 0.49999999999999994), 0.0);
        // mix in its own form.
        assert_eq!(ternary(&Op::Mix, 1.0, 3.0, 0.5), 2.0);
        // Truncated remainder.
        assert_eq!(binary(&Op::Rem, -5.5, 2.0), -1.5);
        // NaN in min and max wins, as Math.min.
        assert!(binary(&Op::Min, f64::NAN, 1.0).is_nan());
        assert!(binary(&Op::Min, -0.0, 0.0).is_sign_negative());
    }

    #[test]
    fn refuses_mixed_units_by_name() {
        let m = Ty::float().in_unit("m");
        let ft = Ty::float().in_unit("ft");
        let err = type_of(&Op::Add, &[&m, &ft]).unwrap_err();
        assert!(
            err.contains("add") && err.contains("'m'") && err.contains("'ft'"),
            "{err}"
        );
        assert_eq!(
            type_of(&Op::Add, &[&m, &m]).unwrap().unit.as_deref(),
            Some("m")
        );
        assert!(type_of(&Op::Lt, &[&m, &Ty::float()]).is_err());
        assert_eq!(type_of(&Op::Div, &[&m, &m]).unwrap().unit, None);
        assert_eq!(
            type_of(&Op::Mul, &[&m, &Ty::float()])
                .unwrap()
                .unit
                .as_deref(),
            Some("m")
        );
        assert!(
            type_of(&Op::Mul, &[&m, &m])
                .unwrap_err()
                .contains("product of units")
        );
        assert!(
            type_of(&Op::Sin, &[&m])
                .unwrap_err()
                .contains("takes no unit")
        );
    }

    #[test]
    fn propagates_the_missing_value() {
        assert_eq!(apply(&Op::Add, &[&f(1.0), &Value::Missing]), Value::Missing);
        assert_eq!(apply(&Op::IsMissing, &[&Value::Missing]), Value::Bool(true));
        assert_eq!(apply(&Op::Coalesce, &[&Value::Missing, &f(2.0)]), f(2.0));
        let maybe = Ty::float().maybe_missing();
        assert!(type_of(&Op::Add, &[&maybe, &Ty::float()]).unwrap().missing);
        assert!(
            !type_of(&Op::Coalesce, &[&maybe, &Ty::float()])
                .unwrap()
                .missing
        );
        assert!(!type_of(&Op::IsMissing, &[&maybe]).unwrap().missing);
    }

    #[test]
    fn keeps_the_sign_of_zero_in_dot_and_int_to_float() {
        let v = apply(
            &Op::Dot,
            &[
                &Value::Float(vec![-0.0, 0.0]),
                &Value::Float(vec![1.0, -1.0]),
            ],
        );
        assert!(matches!(v, Value::Float(ref x) if x[0] == 0.0 && x[0].is_sign_negative()));
        assert!(
            matches!(apply(&Op::IntToFloat, &[&Value::Int(0)]), Value::Float(ref x) if x[0].is_sign_positive())
        );
    }

    #[test]
    fn names_ops_in_lower_camel_case() {
        assert_eq!(Op::SmoothStep.name(), "smoothStep");
        assert_eq!(Op::Extract(2).name(), "extract.z");
        assert_eq!(Op::IsMissing.name(), "isMissing");
    }
}
