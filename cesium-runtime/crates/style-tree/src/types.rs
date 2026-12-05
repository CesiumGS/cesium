//! The tree's types, rates and constant values.

use std::fmt;
use std::hash::{Hash, Hasher};

/// A value's base type. `Float(n)` has `n` lanes, 1 to 4 (binary64 on the
/// CPU, binary32 on the GPU). `Str` is a string id: an index into the feature
/// table's dictionary, so strings compare as ids on both sides.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Base {
    Bool,
    Int,
    Float(u8),
    Str,
}

impl Base {
    /// Lanes a value of this base takes in a flat buffer.
    pub fn lanes(self) -> usize {
        match self {
            Base::Float(n) => n as usize,
            _ => 1,
        }
    }
}

/// A node's type: its base, its unit (units are types, CS-1139: two units
/// are refused by name where they meet), and whether it may be missing (the
/// missing value, CS-1142, which 1.x's `undefined` maps to).
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Ty {
    pub base: Base,
    pub unit: Option<String>,
    pub missing: bool,
}

impl Ty {
    pub const fn of(base: Base) -> Ty {
        Ty {
            base,
            unit: None,
            missing: false,
        }
    }
    pub const fn bool() -> Ty {
        Ty::of(Base::Bool)
    }
    pub const fn int() -> Ty {
        Ty::of(Base::Int)
    }
    pub const fn float() -> Ty {
        Ty::of(Base::Float(1))
    }
    /// A float of `n` lanes, 1 to 4.
    pub fn floatn(n: u8) -> Ty {
        assert!((1..=4).contains(&n), "a float has 1 to 4 lanes, not {n}");
        Ty::of(Base::Float(n))
    }
    pub const fn string() -> Ty {
        Ty::of(Base::Str)
    }
    /// The same type, in `unit`.
    pub fn in_unit(mut self, unit: &str) -> Ty {
        self.unit = Some(unit.to_string());
        self
    }
    /// The same type, which may be missing.
    pub fn maybe_missing(mut self) -> Ty {
        self.missing = true;
        self
    }
    /// The same type, never missing.
    pub fn present(mut self) -> Ty {
        self.missing = false;
        self
    }
    /// The same type with no unit.
    pub fn unitless(mut self) -> Ty {
        self.unit = None;
        self
    }
    pub fn is_float(&self) -> bool {
        matches!(self.base, Base::Float(_))
    }
    pub fn lanes(&self) -> usize {
        self.base.lanes()
    }
}

impl fmt::Display for Ty {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.base {
            Base::Bool => write!(f, "bool")?,
            Base::Int => write!(f, "int")?,
            Base::Float(1) => write!(f, "float")?,
            Base::Float(n) => write!(f, "float{n}")?,
            Base::Str => write!(f, "string")?,
        }
        if let Some(unit) = &self.unit {
            write!(f, " [{unit}]")?;
        }
        if self.missing {
            write!(f, "?")?;
        }
        Ok(())
    }
}

/// How often a value changes: once per draw (`Uniform`), per feature, per
/// vertex or per fragment. A node's rate is the highest of its operands'.
/// The CPU evaluates the first two; the last two exist only on the GPU.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Rate {
    Uniform,
    Feature,
    Vertex,
    Fragment,
}

impl fmt::Display for Rate {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Rate::Uniform => "uniform",
            Rate::Feature => "feature",
            Rate::Vertex => "vertex",
            Rate::Fragment => "fragment",
        })
    }
}

/// A constant or a literal's value. Floats compare and hash by their bits, so
/// `-0.0` and `0.0` are two constants and a `NaN` equals itself.
#[derive(Clone, Debug)]
pub enum Value {
    Bool(bool),
    Int(i32),
    /// 1 to 4 lanes.
    Float(Vec<f64>),
    /// A string. A literal string becomes an id per table (its slot's value).
    Str(String),
    /// The missing value.
    Missing,
}

impl Value {
    pub fn float(x: f64) -> Value {
        Value::Float(vec![x])
    }
    /// The base type of the value, or `None` for the missing value.
    pub fn base(&self) -> Option<Base> {
        match self {
            Value::Bool(_) => Some(Base::Bool),
            Value::Int(_) => Some(Base::Int),
            Value::Float(v) => Some(Base::Float(v.len() as u8)),
            Value::Str(_) => Some(Base::Str),
            Value::Missing => None,
        }
    }
}

impl PartialEq for Value {
    fn eq(&self, other: &Value) -> bool {
        match (self, other) {
            (Value::Bool(a), Value::Bool(b)) => a == b,
            (Value::Int(a), Value::Int(b)) => a == b,
            (Value::Float(a), Value::Float(b)) => {
                a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x.to_bits() == y.to_bits())
            }
            (Value::Str(a), Value::Str(b)) => a == b,
            (Value::Missing, Value::Missing) => true,
            _ => false,
        }
    }
}

impl Eq for Value {}

impl Hash for Value {
    fn hash<H: Hasher>(&self, state: &mut H) {
        std::mem::discriminant(self).hash(state);
        match self {
            Value::Bool(b) => b.hash(state),
            Value::Int(i) => i.hash(state),
            Value::Float(v) => {
                for x in v {
                    x.to_bits().hash(state);
                }
            }
            Value::Str(s) => s.hash(state),
            Value::Missing => {}
        }
    }
}

impl fmt::Display for Value {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Value::Bool(b) => write!(f, "{b}"),
            Value::Int(i) => write!(f, "{i}i"),
            Value::Float(v) if v.len() == 1 => write!(f, "{:?}", v[0]),
            Value::Float(v) => {
                let lanes: Vec<String> = v.iter().map(|x| format!("{x:?}")).collect();
                write!(f, "({})", lanes.join(", "))
            }
            Value::Str(s) => write!(f, "{s:?}"),
            Value::Missing => write!(f, "missing"),
        }
    }
}
