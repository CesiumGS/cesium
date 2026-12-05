//! The WGSL writer's body: what each node becomes in WGSL, one function per
//! output (`docs/design/wgsl-input.md`, section 6.3). Ported from 2.0's
//! TypeScript emitter (`packages/core/src/ir/wgsl.ts`). The runtime writes
//! no other shading language: CesiumJS 1.x takes styling results as data
//! (CS-1778's answer, which covers 1.x too: the owner, 2026-12-05).
//!
//! The binary64 evaluation is the meaning; the GPU's float32 is an
//! approximation of it, free to differ (CS-1414), and held to stated
//! tolerances by the readback suite. Where WGSL's built-in differs from the
//! tree's formula (`clamp`, `smoothStep`, `round`, `normalize`, `mix`) the
//! writer writes the tree's formula.
//!
//! **What makes the output safe by construction** (section 4.2's checks 4 and
//! 5, which CS-58 runs again at run time, CS-1686 A):
//!
//! - No loop. No op writes one, so there is nothing to bound.
//! - Every index is constant or clamped where it is written: a uniform slot by
//!   a constant, and a feature table's element by
//!   `min(index, arrayLength(&table) - 1u)`.
//! - No binding but those the writer declares, and no write to any of them.

use std::collections::BTreeSet;
use std::fmt::Write as _;

use crate::forms;
use crate::ops::Op;
use crate::tree::{NodeId, Tree, TreeError, plain_name};
use crate::types::{Base, Rate, Ty, Value};

/// Names and places the writer gives what it declares.
#[derive(Clone, Debug)]
pub struct WriteOptions {
    /// Put before every name the code declares, so two styles can share one
    /// module. Letters, digits and single underscores. Default `style_`.
    pub prefix: String,
    /// The bindings' `@group`, and the first `@binding` (the uniform
    /// block's, when there is one; the tables follow it).
    pub group: u32,
    pub first_binding: u32,
}

impl Default for WriteOptions {
    fn default() -> WriteOptions {
        WriteOptions {
            prefix: "style_".into(),
            group: 0,
            first_binding: 0,
        }
    }
}

/// Where a uniform slot's value comes from.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SlotSource {
    /// The uniform input of this name.
    Input(String),
    /// The tree's literal slot of this index.
    Literal(u32),
}

/// One `vec4` slot of the uniform block.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UniformSlot {
    pub index: u32,
    pub source: SlotSource,
    pub ty: Ty,
}

/// How a feature table's buffer holds its column.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TableKind {
    /// `array<f32>`, `lanes` per feature.
    Floats(u8),
    /// `array<i32>`, one per feature (ints, and string ids with −1 for none).
    Ints,
    /// `array<u32>`, one bit per feature, low bit first (bools, and validity).
    Bits,
}

/// One storage buffer the code reads (a column, or a column's validity).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TableBinding {
    pub binding: u32,
    /// The variable's name in the code.
    pub name: String,
    /// The column (the tree's input) it holds.
    pub column: String,
    pub kind: TableKind,
    /// It holds the column's validity bits, not its values.
    pub validity: bool,
}

/// What a function parameter carries.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ParamKind {
    /// The feature's index, for the table reads.
    Feature,
    /// An input's value.
    Value,
    /// Whether an input's value is present, for an input that may be missing.
    Presence,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Param {
    pub name: String,
    /// The tree's input it carries (empty for `Feature`).
    pub input: String,
    pub kind: ParamKind,
    /// The parameter's type in the code.
    pub code_type: String,
}

/// One output's functions.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OutputFunction {
    pub output: String,
    pub ty: Ty,
    /// Returns the output's value.
    pub function: String,
    /// Returns whether it is present, for an output that may be missing.
    pub presence: Option<String>,
    pub params: Vec<Param>,
}

/// The writer's result: declarations and one function per output, and what the
/// engine's glue needs to call them and fill their bindings.
#[derive(Clone, Debug)]
pub struct Written {
    pub code: String,
    pub uniform_block: Option<String>,
    pub uniforms: Vec<UniformSlot>,
    pub tables: Vec<TableBinding>,
    pub functions: Vec<OutputFunction>,
}

/// The shortest decimal that reads back as the same float32, or a refusal.
pub fn f32_literal(x: f64) -> Result<String, String> {
    let r = x as f32;
    if !x.is_finite() || !r.is_finite() {
        return Err(format!("{x:?} can't be written as a float32 literal"));
    }
    if r == 0.0 {
        return Ok(if r.is_sign_negative() { "-0.0" } else { "0.0" }.into());
    }
    // Rust's Debug for f32 is the shortest text that reads back as the same
    // float32: "0.1", "1e-7", "16777216.0".
    let s = format!("{r:?}");
    Ok(if s.contains('.') || s.contains('e') {
        s
    } else {
        format!("{s}.0")
    })
}

/// A type's name in WGSL.
fn type_name(ty: &Ty) -> String {
    let s = match ty.base {
        Base::Bool => "bool",
        Base::Int | Base::Str => "i32",
        Base::Float(1) => "f32",
        Base::Float(2) => "vec2f",
        Base::Float(3) => "vec3f",
        Base::Float(_) => "vec4f",
    };
    s.to_string()
}

/// A constant of `ty`'s type, broadcast to its lanes.
fn k_of(ty: &Ty, x: f64) -> String {
    let lit = f32_literal(x).expect("the writer's own constants are finite");
    match ty.base {
        Base::Float(1) => lit,
        _ => format!("{}({lit})", type_name(ty)),
    }
}

fn zero(ty: &Ty) -> String {
    match ty.base {
        Base::Bool => "false".into(),
        Base::Int | Base::Str => "0".into(),
        Base::Float(_) => k_of(ty, 0.0),
    }
}

/// `yes` where `cond`, else `no`. Componentwise on vectors.
fn pick(no: &str, yes: &str, cond: &str) -> String {
    format!("select({no}, {yes}, {cond})")
}

fn less(a: &str, b: &str) -> String {
    format!("({a} < {b})")
}

/// The right-hand side of one node, on operand names `a`.
fn rhs(op: &Op, ty: &Ty, a: &[String], arg_tys: &[&Ty]) -> Result<String, String> {
    let k = |x: f64| k_of(ty, x);
    let infix = match op {
        Op::Add => Some("+"),
        Op::Sub => Some("-"),
        Op::Mul => Some("*"),
        Op::Div => Some("/"),
        Op::Lt => Some("<"),
        Op::Le => Some("<="),
        Op::Gt => Some(">"),
        Op::Ge => Some(">="),
        Op::Eq => Some("=="),
        Op::Ne => Some("!="),
        Op::And => Some("&&"),
        Op::Or => Some("||"),
        Op::Rem => Some("%"),
        _ => None,
    };
    if let Some(infix) = infix {
        return Ok(format!("({} {infix} {})", a[0], a[1]));
    }
    let builtin = match op {
        Op::Abs => Some("abs"),
        Op::Sign => Some("sign"),
        Op::Trunc => Some("trunc"),
        Op::Floor => Some("floor"),
        Op::Ceil => Some("ceil"),
        Op::Fract => Some("fract"),
        Op::Sqrt => Some("sqrt"),
        Op::Exp => Some("exp"),
        Op::Log => Some("log"),
        Op::Log2 => Some("log2"),
        Op::Sin => Some("sin"),
        Op::Cos => Some("cos"),
        Op::Tan => Some("tan"),
        Op::Asin => Some("asin"),
        Op::Acos => Some("acos"),
        Op::Atan => Some("atan"),
        Op::Cosh => Some("cosh"),
        Op::Min => Some("min"),
        Op::Max => Some("max"),
        Op::Length => Some("length"),
        Op::Cross => Some("cross"),
        Op::Atan2 => Some("atan2"),
        Op::Saturate => Some("saturate"),
        _ => None,
    };
    if let Some(f) = builtin {
        return Ok(format!("{f}({})", a.join(", ")));
    }
    // asinh, acosh, atanh, expm1, log1p and hypot: the float32 forms.
    if let Some(form) = forms::form(&op.name()) {
        let pick = |no: String, yes: String, x: String, y: String| pick(&no, &yes, &less(&x, &y));
        return Ok(forms::spell(&form, a, &k, &pick));
    }
    Ok(match op {
        Op::Neg => format!("(-{})", a[0]),
        Op::Not => format!("(!{})", a[0]),
        // Halves away from zero: trunc(x) plus trunc of twice the fraction,
        // exact in float32.
        Op::Round => format!(
            "(trunc({0}) + trunc(({0} - trunc({0})) * {1}))",
            a[0],
            k(2.0)
        ),
        // The built-ins cancel near zero, so a short series takes over.
        Op::Sinh => {
            let x2 = format!("({0} * {0})", a[0]);
            let series = format!(
                "({0} * ({1} + {x2} / {2} * ({1} + {x2} / {3} * ({1} + {x2} / {4}))))",
                a[0],
                k(1.0),
                k(6.0),
                k(20.0),
                k(42.0)
            );
            pick(
                &format!("sinh({})", a[0]),
                &series,
                &less(&format!("abs({})", a[0]), &k(0.5)),
            )
        }
        Op::Tanh => {
            let x2 = format!("({0} * {0})", a[0]);
            let series = format!(
                "({0} * ({1} - {x2} / {2} * ({1} - {3} * {x2} / {4} * ({1} - {5} * {x2} / {6}))))",
                a[0],
                k(1.0),
                k(3.0),
                k(2.0),
                k(5.0),
                k(17.0),
                k(42.0)
            );
            pick(
                &format!("tanh({})", a[0]),
                &series,
                &less(&format!("abs({})", a[0]), &k(0.1)),
            )
        }
        Op::Log10 => format!("(log({}) * {})", a[0], k(std::f64::consts::LOG10_E)),
        Op::Cbrt => format!("(sign({0}) * pow(abs({0}), {1}))", a[0], k(1.0 / 3.0)),
        // pow(x, 0) is 1; a negative base takes the sign of an odd integer power.
        Op::Pow => {
            let odd = format!(
                "({} < {}) & (fract({} * {}) != {})",
                a[0],
                k(0.0),
                a[1],
                k(0.5),
                k(0.0)
            );
            let sgn = format!("select({}, {}, {odd})", k(1.0), k(-1.0));
            let zero = format!("({} == {})", a[1], k(0.0));
            pick(
                &format!("(pow(abs({}), {}) * {sgn})", a[0], a[1]),
                &k(1.0),
                &zero,
            )
        }
        Op::Clamp => format!(
            "min(max({0}, min({1}, {2})), max({1}, {2}))",
            a[0], a[1], a[2]
        ),
        Op::Mix => format!("(({3} - {2}) * {0} + {2} * {1})", a[0], a[1], a[2], k(1.0)),
        Op::SmoothStep => {
            let t = format!(
                "clamp(({2} - min({0}, {1})) / abs({1} - {0}), {3}, {4})",
                a[0],
                a[1],
                a[2],
                k(0.0),
                k(1.0)
            );
            format!("({t} * {t} * ({} - {} * {t}))", k(3.0), k(2.0))
        }
        Op::Select => pick(&a[2], &a[1], &a[0]),
        Op::Normalize => {
            if arg_tys[0].base == Base::Float(1) {
                pick(
                    "0.0",
                    &format!("({0} / abs({0}))", a[0]),
                    &format!("({} != 0.0)", a[0]),
                )
            } else {
                pick(
                    &k(0.0),
                    &format!("({0} / length({0}))", a[0]),
                    &format!("(length({}) > 0.0)", a[0]),
                )
            }
        }
        Op::Dot => {
            if arg_tys[0].base == Base::Float(1) {
                format!("({} * {})", a[0], a[1])
            } else {
                format!("dot({}, {})", a[0], a[1])
            }
        }
        Op::Combine => format!("{}({})", type_name(ty), a.join(", ")),
        Op::Extract(i) => format!("{}.{}", a[0], b"xyzw"[*i as usize] as char),
        Op::BoolToFloat => pick("0.0", "1.0", &a[0]),
        Op::IntToFloat => format!("f32({})", a[0]),
        other => return Err(format!("the writer has no form for '{}'", other.name())),
    })
}

/// A constant's text.
fn value_text(ty: &Ty, v: &Value) -> Result<String, String> {
    Ok(match v {
        Value::Bool(b) => b.to_string(),
        Value::Int(i) => i.to_string(),
        Value::Float(x) if x.len() == 1 => f32_literal(x[0])?,
        Value::Float(x) => {
            let lanes: Result<Vec<String>, String> = x.iter().map(|&v| f32_literal(v)).collect();
            format!("{}({})", type_name(ty), lanes?.join(", "))
        }
        Value::Str(_) => {
            return Err("a string constant has no text; strings are literal slots".into());
        }
        Value::Missing => zero(ty),
    })
}

/// A uniform slot's value in the code.
fn slot_read(block: &str, ty: &Ty, slot: u32) -> String {
    let lanes = &"xyzw"[..ty.lanes()];
    let read = format!("{block}.k[{slot}].{lanes}");
    match ty.base {
        Base::Bool => format!("({read} != 0.0)"),
        Base::Int | Base::Str => format!("i32({read})"),
        Base::Float(_) => read,
    }
}

/// `table[index]`, clamped to the table where it is written.
fn clamped(table: &str, index: &str) -> String {
    format!("{table}[min({index}, arrayLength(&{table}) - 1u)]")
}

/// A bit of a bit table, clamped.
fn bit(table: &str, feature: &str) -> String {
    format!(
        "((({} >> ({feature} & 31u)) & 1u) != 0u)",
        clamped(table, &format!("({feature} >> 5u)"))
    )
}

/// Writes `tree` in WGSL.
pub(crate) fn write(tree: &Tree, options: &WriteOptions) -> Result<Written, TreeError> {
    let p = &options.prefix;
    if !p.is_empty() && !plain_name(p.trim_end_matches('_')) {
        return Err(TreeError(format!("'{p}' can't start a name")));
    }
    if tree.outputs().is_empty() {
        return Err(TreeError("the style has no output to write".into()));
    }
    let nodes = tree.nodes();
    let inputs = tree.inputs();
    let all_roots: Vec<NodeId> = tree.outputs().iter().map(|(_, id)| *id).collect();
    let reached_all: BTreeSet<NodeId> = tree.reached(&all_roots).into_iter().collect();
    let reached_inputs: BTreeSet<u32> = reached_all
        .iter()
        .filter_map(|id| match nodes[id.0 as usize].op {
            Op::Input(i) => Some(i),
            _ => None,
        })
        .collect();

    // The uniform block: uniform inputs, then literal slots.
    let mut uniforms = Vec::new();
    for (i, input) in inputs.iter().enumerate() {
        if input.rate == Rate::Uniform && reached_inputs.contains(&(i as u32)) {
            uniforms.push(UniformSlot {
                index: uniforms.len() as u32,
                source: SlotSource::Input(input.name.clone()),
                ty: input.ty.clone(),
            });
        }
    }
    for (slot, v) in tree.literals().iter().enumerate() {
        let base = v.base().expect("a literal is never missing");
        uniforms.push(UniformSlot {
            index: uniforms.len() as u32,
            source: SlotSource::Literal(slot as u32),
            ty: Ty::of(base),
        });
    }
    let block_struct = format!("{p}Uniforms");
    let block = format!("{p}u");
    let slot_of = |source: &SlotSource| {
        uniforms
            .iter()
            .find(|s| s.source == *source)
            .map(|s| s.index)
    };

    // The tables: each column the outputs reach, then its validity.
    let mut tables = Vec::new();
    let mut binding = options.first_binding + u32::from(!uniforms.is_empty());
    for &i in &reached_inputs {
        let input = &inputs[i as usize];
        if input.rate != Rate::Feature {
            continue;
        }
        let kind = match input.ty.base {
            Base::Float(n) => TableKind::Floats(n),
            Base::Int | Base::Str => TableKind::Ints,
            Base::Bool => TableKind::Bits,
        };
        tables.push(TableBinding {
            binding,
            name: format!("{p}t_{}", input.name),
            column: input.name.clone(),
            kind,
            validity: false,
        });
        binding += 1;
        if input.ty.missing {
            tables.push(TableBinding {
                binding,
                name: format!("{p}v_{}", input.name),
                column: input.name.clone(),
                kind: TableKind::Bits,
                validity: true,
            });
            binding += 1;
        }
    }
    let feature = format!("{p}feature");

    let mut code = String::new();
    if !uniforms.is_empty() {
        let n = uniforms.len();
        let _ = writeln!(code, "struct {block_struct} {{ k: array<vec4f, {n}> }}");
        let _ = writeln!(
            code,
            "@group({}) @binding({}) var<uniform> {block}: {block_struct};",
            options.group, options.first_binding
        );
    }
    for t in &tables {
        let element = match t.kind {
            TableKind::Floats(_) => "f32",
            TableKind::Ints => "i32",
            TableKind::Bits => "u32",
        };
        let _ = writeln!(
            code,
            "@group({}) @binding({}) var<storage, read> {}: array<{element}>;",
            options.group, t.binding, t.name
        );
    }

    let mut functions = Vec::new();
    for (output, root) in tree.outputs() {
        let order = tree.reached(&[*root]);
        let reads: BTreeSet<u32> = order
            .iter()
            .filter_map(|id| match nodes[id.0 as usize].op {
                Op::Input(i) if inputs[i as usize].rate != Rate::Uniform => Some(i),
                _ => None,
            })
            .collect();
        let mut params = Vec::new();
        if reads
            .iter()
            .any(|&i| inputs[i as usize].rate == Rate::Feature)
        {
            params.push(Param {
                name: feature.clone(),
                input: String::new(),
                kind: ParamKind::Feature,
                code_type: "u32".into(),
            });
        }
        for &i in &reads {
            let input = &inputs[i as usize];
            if input.rate == Rate::Feature {
                continue;
            }
            params.push(Param {
                name: format!("in_{}", input.name),
                input: input.name.clone(),
                kind: ParamKind::Value,
                code_type: type_name(&input.ty),
            });
            if input.ty.missing {
                params.push(Param {
                    name: format!("in_{}_present", input.name),
                    input: input.name.clone(),
                    kind: ParamKind::Presence,
                    code_type: "bool".into(),
                });
            }
        }

        // The body: each node once, as a local, with its presence beside it
        // where it may be missing.
        let mut body = String::new();
        let present = |id: NodeId| -> String {
            if nodes[id.0 as usize].ty.missing {
                format!("p{}", id.0)
            } else {
                "true".into()
            }
        };
        for id in &order {
            let node = &nodes[id.0 as usize];
            let v = format!("v{}", id.0);
            let a: Vec<String> = node.args.iter().map(|x| format!("v{}", x.0)).collect();
            let arg_tys: Vec<&Ty> = node.args.iter().map(|x| &nodes[x.0 as usize].ty).collect();
            let refuse = |why: String| TreeError(format!("output '{output}', %{}: {why}", id.0));
            let (value, presence) = match &node.op {
                Op::Const(c) => (
                    value_text(&node.ty, c).map_err(refuse)?,
                    matches!(c, Value::Missing).then(|| "false".to_string()),
                ),
                Op::Literal(slot) => (
                    slot_read(
                        &block,
                        &node.ty,
                        slot_of(&SlotSource::Literal(*slot)).unwrap(),
                    ),
                    None,
                ),
                Op::Input(i) => {
                    let input = &inputs[*i as usize];
                    match input.rate {
                        Rate::Uniform => (
                            slot_read(
                                &block,
                                &node.ty,
                                slot_of(&SlotSource::Input(input.name.clone())).unwrap(),
                            ),
                            None,
                        ),
                        Rate::Feature => {
                            let t = &tables
                                .iter()
                                .find(|t| t.column == input.name && !t.validity)
                                .unwrap()
                                .name;
                            let value = match input.ty.base {
                                Base::Float(1) => clamped(t, &feature),
                                Base::Float(n) => {
                                    let lanes: Vec<String> = (0..n)
                                        .map(|j| clamped(t, &format!("{feature} * {n}u + {j}u")))
                                        .collect();
                                    format!("{}({})", type_name(&input.ty), lanes.join(", "))
                                }
                                Base::Int | Base::Str => clamped(t, &feature),
                                Base::Bool => bit(t, &feature),
                            };
                            let presence = input.ty.missing.then(|| {
                                let vt = &tables
                                    .iter()
                                    .find(|t| t.column == input.name && t.validity)
                                    .unwrap()
                                    .name;
                                bit(vt, &feature)
                            });
                            (value, presence)
                        }
                        _ => (
                            format!("in_{}", input.name),
                            input
                                .ty
                                .missing
                                .then(|| format!("in_{}_present", input.name)),
                        ),
                    }
                }
                Op::IsMissing => (format!("(!{})", present(node.args[0])), None),
                Op::Coalesce => (
                    pick(&a[1], &a[0], &present(node.args[0])),
                    node.ty.missing.then(|| {
                        format!("({} || {})", present(node.args[0]), present(node.args[1]))
                    }),
                ),
                Op::Select => (
                    rhs(&node.op, &node.ty, &a, &arg_tys).map_err(refuse)?,
                    node.ty.missing.then(|| {
                        let chosen = pick(&present(node.args[2]), &present(node.args[1]), &a[0]);
                        format!("({} && {chosen})", present(node.args[0]))
                    }),
                ),
                op => (
                    rhs(op, &node.ty, &a, &arg_tys).map_err(refuse)?,
                    node.ty.missing.then(|| {
                        let parts: Vec<String> = node
                            .args
                            .iter()
                            .filter(|x| nodes[x.0 as usize].ty.missing)
                            .map(|x| present(*x))
                            .collect();
                        parts.join(" && ")
                    }),
                ),
            };
            let _ = writeln!(body, "  let {v} = {value}; // %{}", id.0);
            if node.ty.missing {
                let text = presence.unwrap_or_else(|| "true".into());
                let _ = writeln!(body, "  let p{} = {text};", id.0);
            }
        }
        let signature: Vec<String> = params
            .iter()
            .map(|q| format!("{}: {}", q.name, q.code_type))
            .collect();
        let root_node = &nodes[root.0 as usize];
        let function = format!("{p}out_{output}");
        let presence_fn = root_node
            .ty
            .missing
            .then(|| format!("{p}out_{output}_present"));
        let mut emit_fn = |name: &str, ret_ty: &str, ret: &str| {
            let _ = writeln!(code, "fn {name}({}) -> {ret_ty} {{", signature.join(", "));
            code.push_str(&body);
            let _ = writeln!(code, "  return {ret};\n}}");
        };
        emit_fn(
            &function,
            &type_name(&root_node.ty),
            &format!("v{}", root.0),
        );
        if let Some(name) = &presence_fn {
            emit_fn(name, "bool", &present(*root));
        }
        functions.push(OutputFunction {
            output: output.clone(),
            ty: root_node.ty.clone(),
            function,
            presence: presence_fn,
            params,
        });
    }
    Ok(Written {
        code,
        uniform_block: (!uniforms.is_empty()).then_some(block_struct),
        uniforms,
        tables,
        functions,
    })
}
