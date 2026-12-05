//! Evaluation on the CPU, by columns (`docs/design/wgsl-input.md`, section 6.4).
//!
//! One call per content (a tile, a layer), never per feature:
//! `evaluate(tree, table, uniforms, outputs) -> columns`. Each node the
//! outputs reach is evaluated over a whole column, in dependency order, so
//! the loop over features is inside each node. A node at the uniform rate is
//! one value, shared by every feature. Results are columns of typed values,
//! never one value per feature.
//!
//! The meanings are `ops`'s, the transcendentals `math`'s (pxfm), so a
//! folded constant and an evaluated column in one build agree bit for bit.
//! Between builds, what has been checked is `math`'s: native arm64 and wasm32
//! agree bit for bit on its recorded vectors, and a seeded run of 81,920
//! results (CS-1812) adds native x86_64 under Rosetta; on a CPU with AVX and
//! FMA pxfm picks some paths at run time, which only CI's runner has checked.
//!
//! A string compares as its id in the table's dictionary, on the CPU as on the
//! GPU: a string literal is the id of that string in this table, or
//! `NO_STRING` when the table has no feature with it.

use crate::ops::{self, Kind, Op};
use crate::table::{BitSet, Column, ColumnData, FeatureTable};
use crate::tree::{NodeId, Tree};
use crate::types::{Base, Rate, Value};

/// The uniform inputs' values, by name.
pub type Uniforms<'a> = &'a [(&'a str, Value)];

/// Why an evaluation was refused.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EvalError(pub String);

impl std::fmt::Display for EvalError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for EvalError {}

/// A node's value: one for every feature, or a column.
enum Val {
    One(Value),
    Many(Column),
}

const NAN4: [f64; 4] = [f64::NAN; 4];

impl Val {
    fn floats(&self, i: usize) -> &[f64] {
        match self {
            Val::One(Value::Float(v)) => v,
            Val::One(_) => &NAN4,
            Val::Many(c) => match &c.data {
                ColumnData::Float { lanes, values } => {
                    let n = *lanes as usize;
                    &values[i * n..(i + 1) * n]
                }
                _ => unreachable!("not a float column"),
            },
        }
    }
    fn float(&self, i: usize) -> f64 {
        self.floats(i)[0]
    }
    fn bool(&self, i: usize) -> bool {
        match self {
            Val::One(v) => matches!(v, Value::Bool(true)),
            Val::Many(c) => match &c.data {
                ColumnData::Bool(b) => b.get(i),
                _ => unreachable!("not a bool column"),
            },
        }
    }
    /// An int, or a string's id.
    fn int(&self, i: usize) -> i64 {
        match self {
            Val::One(Value::Int(x)) => *x as i64,
            Val::One(_) => 0,
            Val::Many(c) => match &c.data {
                ColumnData::Int(v) => v[i] as i64,
                ColumnData::Str(v) => v[i] as i64,
                _ => unreachable!("not an int or string column"),
            },
        }
    }
    fn present(&self, i: usize) -> bool {
        match self {
            Val::One(v) => !matches!(v, Value::Missing),
            Val::Many(c) => c.present(i),
        }
    }
    fn may_miss(&self) -> bool {
        match self {
            Val::One(v) => matches!(v, Value::Missing),
            Val::Many(c) => c.valid.is_some(),
        }
    }
}

/// Builds a column of `base`, one row at a time.
fn build(base: Base, rows: usize, mut row: impl FnMut(usize, &mut Out)) -> ColumnData {
    match base {
        Base::Float(n) => {
            let n = n as usize;
            let mut values = vec![0.0; rows * n];
            for i in 0..rows {
                row(i, &mut Out::Floats(&mut values[i * n..(i + 1) * n]));
            }
            ColumnData::Float {
                lanes: n as u8,
                values,
            }
        }
        Base::Bool => {
            let mut bits = BitSet::new(rows);
            for i in 0..rows {
                let mut b = false;
                row(i, &mut Out::Bool(&mut b));
                bits.set(i, b);
            }
            ColumnData::Bool(bits)
        }
        Base::Int | Base::Str => {
            let mut ints = vec![0i64; rows];
            for (i, x) in ints.iter_mut().enumerate() {
                row(i, &mut Out::Int(x));
            }
            if base == Base::Int {
                ColumnData::Int(ints.into_iter().map(|x| x as i32).collect())
            } else {
                ColumnData::Str(ints.into_iter().map(|x| x as u32).collect())
            }
        }
    }
}

/// Where one row of a result goes.
enum Out<'a> {
    Floats(&'a mut [f64]),
    Bool(&'a mut bool),
    Int(&'a mut i64),
}

impl Out<'_> {
    fn float(&mut self, x: f64) {
        match self {
            Out::Floats(o) => o[0] = x,
            _ => unreachable!(),
        }
    }
    fn lanes(&mut self) -> &mut [f64] {
        match self {
            Out::Floats(o) => o,
            _ => unreachable!(),
        }
    }
    fn bool(&mut self, b: bool) {
        match self {
            Out::Bool(o) => **o = b,
            _ => unreachable!(),
        }
    }
    /// Copies row `i` of `v`, whatever its base.
    fn copy(&mut self, v: &Val, i: usize) {
        match self {
            Out::Floats(o) => o.copy_from_slice(&v.floats(i)[..o.len()]),
            Out::Bool(o) => **o = v.bool(i),
            Out::Int(o) => **o = v.int(i),
        }
    }
}

/// A table column as the tree's input of `name` reads it, or why not.
fn read_column(table: &FeatureTable, tree: &Tree, index: usize) -> Result<Column, EvalError> {
    let input = &tree.inputs()[index];
    let name = &input.name;
    let column = table
        .column(name)
        .ok_or_else(|| EvalError(format!("the feature table has no column '{name}'")))?;
    let fits = matches!(
        (&column.data, input.ty.base),
        (ColumnData::Float { lanes, .. }, Base::Float(n)) if *lanes == n
    ) || matches!(
        (&column.data, input.ty.base),
        (ColumnData::Int(_), Base::Int)
            | (ColumnData::Bool(_), Base::Bool)
            | (ColumnData::Str(_), Base::Str)
    );
    if !fits {
        return Err(EvalError(format!(
            "column '{name}' isn't a {} column",
            input.ty
        )));
    }
    if column.valid.is_some() && !input.ty.missing {
        return Err(EvalError(format!(
            "column '{name}' has missing values, and the style reads it as never missing"
        )));
    }
    Ok(column.clone())
}

/// Evaluates `outputs` (all of the tree's when empty) over `table`: one
/// column per output, in the order asked, each `table.rows` long. A uniform
/// output is repeated for every feature.
///
/// Refused, naming what: an output that isn't the tree's, a node at the
/// vertex or fragment rate (the CPU has no vertices or fragments), a column
/// the table lacks or holds as another type, and a uniform without a value.
pub fn evaluate(
    tree: &Tree,
    table: &FeatureTable,
    uniforms: Uniforms,
    outputs: &[&str],
) -> Result<Vec<Column>, EvalError> {
    let wanted: Vec<(String, NodeId)> = if outputs.is_empty() {
        tree.outputs().to_vec()
    } else {
        outputs
            .iter()
            .map(|name| {
                tree.outputs()
                    .iter()
                    .find(|(n, _)| n == name)
                    .cloned()
                    .ok_or_else(|| EvalError(format!("the style has no output '{name}'")))
            })
            .collect::<Result<_, _>>()?
    };
    let roots: Vec<NodeId> = wanted.iter().map(|(_, id)| *id).collect();
    let order = tree.reached(&roots);
    for id in &order {
        let node = tree.node(*id);
        if let (Op::Input(i), Rate::Vertex | Rate::Fragment) = (&node.op, node.rate) {
            let input = &tree.inputs()[*i as usize];
            return Err(EvalError(format!(
                "the style reads '{}' at the {} rate; the CPU evaluates the uniform and feature rates only",
                input.name, input.rate
            )));
        }
    }
    let rows = table.rows;
    let mut vals: Vec<Option<Val>> = (0..tree.nodes().len()).map(|_| None).collect();
    for id in order {
        let node = tree.node(id);
        let val = match &node.op {
            Op::Const(v) => Val::One(v.clone()),
            Op::Literal(slot) => Val::One(match &tree.literals()[*slot as usize] {
                // A string literal is its id in this table.
                Value::Str(s) => Value::Int(table.string_id(s) as i32),
                v => v.clone(),
            }),
            Op::Input(i) => {
                let input = &tree.inputs()[*i as usize];
                match input.rate {
                    Rate::Uniform => {
                        let v = uniforms
                            .iter()
                            .find(|(n, _)| *n == input.name)
                            .map(|(_, v)| v.clone())
                            .ok_or_else(|| {
                                EvalError(format!("uniform '{}' has no value", input.name))
                            })?;
                        if v.base() != Some(input.ty.base) {
                            return Err(EvalError(format!(
                                "uniform '{}' isn't a {}",
                                input.name, input.ty
                            )));
                        }
                        Val::One(v)
                    }
                    _ => Val::Many(read_column(table, tree, *i as usize)?),
                }
            }
            op => {
                let args: Vec<&Val> = node
                    .args
                    .iter()
                    .map(|a| vals[a.0 as usize].as_ref().unwrap())
                    .collect();
                if node.rate == Rate::Uniform {
                    let values: Vec<&Value> = args
                        .iter()
                        .map(|a| match a {
                            Val::One(v) => v,
                            Val::Many(_) => unreachable!("a uniform node has uniform operands"),
                        })
                        .collect();
                    Val::One(ops::apply(op, &values))
                } else {
                    Val::Many(column_op(op, &args, node.ty.base, node.ty.missing, rows))
                }
            }
        };
        vals[id.0 as usize] = Some(val);
    }
    Ok(wanted
        .iter()
        .map(|(_, id)| {
            let node = tree.node(*id);
            match vals[id.0 as usize].take().unwrap_or_else(|| unreachable!()) {
                Val::Many(c) => {
                    // An output read twice is taken once; put it back.
                    vals[id.0 as usize] = Some(Val::Many(c.clone()));
                    c
                }
                Val::One(v) => {
                    let one = Val::One(v);
                    let data = build(node.ty.base, rows, |i, out| out.copy(&one, i));
                    let valid = one.may_miss().then(|| BitSet::new(rows));
                    vals[id.0 as usize] = Some(one);
                    Column { data, valid }
                }
            }
        })
        .collect())
}

/// One op over whole columns.
fn column_op(op: &Op, a: &[&Val], base: Base, missing: bool, rows: usize) -> Column {
    let data = match op.kind() {
        Kind::Unary => build(base, rows, |i, out| {
            for (o, &x) in out.lanes().iter_mut().zip(a[0].floats(i)) {
                *o = ops::unary(op, x);
            }
        }),
        Kind::Binary => build(base, rows, |i, out| {
            let (x, y) = (a[0].floats(i), a[1].floats(i));
            for (j, o) in out.lanes().iter_mut().enumerate() {
                *o = ops::binary(op, x[j], y[j]);
            }
        }),
        Kind::Ternary => build(base, rows, |i, out| {
            let (x, y, z) = (a[0].floats(i), a[1].floats(i), a[2].floats(i));
            for (j, o) in out.lanes().iter_mut().enumerate() {
                *o = ops::ternary(op, x[j], y[j], z[j]);
            }
        }),
        Kind::Compare => {
            let floats = matches!(
                a[0],
                Val::Many(Column {
                    data: ColumnData::Float { .. },
                    ..
                })
            ) || matches!(a[0], Val::One(Value::Float(_)));
            let bools = matches!(
                a[0],
                Val::Many(Column {
                    data: ColumnData::Bool(_),
                    ..
                })
            ) || matches!(a[0], Val::One(Value::Bool(_)));
            build(Base::Bool, rows, |i, out| {
                out.bool(if floats {
                    ops::compare(op, a[0].float(i), a[1].float(i))
                } else if bools {
                    ops::compare_ord(op, a[0].bool(i), a[1].bool(i))
                } else {
                    ops::compare_ord(op, a[0].int(i), a[1].int(i))
                })
            })
        }
        Kind::Logic => build(Base::Bool, rows, |i, out| {
            out.bool(match op {
                Op::And => a[0].bool(i) && a[1].bool(i),
                Op::Or => a[0].bool(i) || a[1].bool(i),
                _ => !a[0].bool(i),
            })
        }),
        Kind::Special => match op {
            Op::Select => build(base, rows, |i, out| {
                out.copy(if a[0].bool(i) { a[1] } else { a[2] }, i)
            }),
            Op::Coalesce => build(base, rows, |i, out| {
                out.copy(if a[0].present(i) { a[0] } else { a[1] }, i)
            }),
            Op::IsMissing => build(Base::Bool, rows, |i, out| out.bool(!a[0].present(i))),
            Op::Length => build(base, rows, |i, out| out.float(ops::length(a[0].floats(i)))),
            Op::Normalize => build(base, rows, |i, out| {
                ops::normalize(a[0].floats(i), out.lanes())
            }),
            Op::Dot => build(base, rows, |i, out| {
                out.float(ops::dot(a[0].floats(i), a[1].floats(i)))
            }),
            Op::Cross => build(base, rows, |i, out| {
                ops::cross(a[0].floats(i), a[1].floats(i), out.lanes())
            }),
            Op::Combine => build(base, rows, |i, out| {
                for (o, v) in out.lanes().iter_mut().zip(a) {
                    *o = v.float(i);
                }
            }),
            Op::Extract(lane) => build(base, rows, |i, out| {
                out.float(a[0].floats(i)[*lane as usize])
            }),
            Op::BoolToFloat => build(base, rows, |i, out| {
                out.float(if a[0].bool(i) { 1.0 } else { 0.0 })
            }),
            Op::IntToFloat => build(base, rows, |i, out| out.float(a[0].int(i) as f64 + 0.0)),
            _ => unreachable!("{} is a leaf", op.name()),
        },
    };
    let valid = missing.then(|| {
        let mut bits = BitSet::new(rows);
        for i in 0..rows {
            bits.set(i, present(op, a, i));
        }
        bits
    });
    Column { data, valid }
}

/// Whether row `i` of `op`'s result is present: every operand present, except
/// that `select` needs its condition and the operand it chose, and `coalesce`
/// either operand.
fn present(op: &Op, a: &[&Val], i: usize) -> bool {
    match op {
        Op::Select => {
            a[0].present(i)
                && if a[0].bool(i) {
                    a[1].present(i)
                } else {
                    a[2].present(i)
                }
        }
        Op::Coalesce => a[0].present(i) || a[1].present(i),
        Op::IsMissing => true,
        _ => a.iter().all(|v| v.present(i)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::table::NO_STRING;
    use crate::types::Ty;

    fn floats(c: &Column) -> &[f64] {
        match &c.data {
            ColumnData::Float { values, .. } => values,
            _ => panic!("not floats"),
        }
    }

    fn bools(c: &Column) -> Vec<bool> {
        match &c.data {
            ColumnData::Bool(b) => (0..b.len()).map(|i| b.get(i)).collect(),
            _ => panic!("not bools"),
        }
    }

    #[test]
    fn evaluates_by_column_and_shares_uniform_nodes() {
        let mut t = Tree::new();
        let h = t.column("height", Ty::float()).unwrap();
        let k = t.literal(Value::float(10.0), None).unwrap();
        let s = t.uniform("scale", Ty::float()).unwrap();
        let ks = t.op(Op::Mul, &[k, s]).unwrap();
        let show = t.op(Op::Gt, &[h, ks]).unwrap();
        t.output("show", show).unwrap();
        t.output("limit", ks).unwrap();
        let table = FeatureTable::new(3).with("height", Column::floats(vec![5.0, 25.0, 20.0]));
        let out = evaluate(&t, &table, &[("scale", Value::float(2.0))], &[]).unwrap();
        assert_eq!(bools(&out[0]), vec![false, true, false]);
        assert_eq!(floats(&out[1]), &[20.0, 20.0, 20.0]);
    }

    #[test]
    fn compares_strings_as_ids_in_the_table() {
        let mut t = Tree::new();
        let kind = t.column("kind", Ty::string()).unwrap();
        let tower = t.literal(Value::Str("tower".into()), None).unwrap();
        let other = t.literal(Value::Str("bridge".into()), None).unwrap();
        let is_tower = t.op(Op::Eq, &[kind, tower]).unwrap();
        let is_bridge = t.op(Op::Eq, &[kind, other]).unwrap();
        t.output("tower", is_tower).unwrap();
        t.output("bridge", is_bridge).unwrap();
        let mut table = FeatureTable::new(3);
        let (a, b) = (table.intern("house"), table.intern("tower"));
        let table = table.with("kind", Column::strings(vec![a, b, a]));
        assert_eq!(table.string_id("bridge"), NO_STRING);
        let out = evaluate(&t, &table, &[], &[]).unwrap();
        assert_eq!(bools(&out[0]), vec![false, true, false]);
        assert_eq!(bools(&out[1]), vec![false, false, false]);
    }

    #[test]
    fn carries_missing_values_through_ops() {
        let mut t = Tree::new();
        let h = t.column("height", Ty::float().maybe_missing()).unwrap();
        let one = t.number(1.0);
        let sum = t.op(Op::Add, &[h, one]).unwrap();
        let zero = t.number(0.0);
        let safe = t.op(Op::Coalesce, &[sum, zero]).unwrap();
        let gone = t.op(Op::IsMissing, &[h]).unwrap();
        t.output("sum", sum).unwrap();
        t.output("safe", safe).unwrap();
        t.output("gone", gone).unwrap();
        let table = FeatureTable::new(3).with(
            "height",
            Column::floats(vec![1.0, 0.0, 3.0]).with_validity(&[true, false, true]),
        );
        let out = evaluate(&t, &table, &[], &[]).unwrap();
        let valid = out[0].valid.as_ref().unwrap();
        assert_eq!(
            (valid.get(0), valid.get(1), valid.get(2)),
            (true, false, true)
        );
        assert_eq!(floats(&out[1]), &[2.0, 0.0, 4.0]);
        assert!(out[1].valid.is_none());
        assert_eq!(bools(&out[2]), vec![false, true, false]);
    }

    #[test]
    fn refuses_what_the_cpu_cannot_evaluate_by_name() {
        let mut t = Tree::new();
        let uv = t.input("uv", Ty::floatn(2), Rate::Fragment).unwrap();
        let l = t.op(Op::Length, &[uv]).unwrap();
        t.output("glow", l).unwrap();
        let err = evaluate(&t, &FeatureTable::new(1), &[], &[]).unwrap_err();
        assert!(
            err.0.contains("'uv'") && err.0.contains("fragment"),
            "{err}"
        );

        let mut t = Tree::new();
        let h = t.column("height", Ty::float()).unwrap();
        t.output("h", h).unwrap();
        let err = evaluate(&t, &FeatureTable::new(1), &[], &[]).unwrap_err();
        assert!(err.0.contains("no column 'height'"), "{err}");
        let table = FeatureTable::new(1).with("height", Column::ints(vec![1]));
        assert!(
            evaluate(&t, &table, &[], &[])
                .unwrap_err()
                .0
                .contains("isn't a float")
        );
        assert!(
            evaluate(&t, &table, &[], &["nope"])
                .unwrap_err()
                .0
                .contains("'nope'")
        );
    }

    #[test]
    fn agrees_with_folding_bit_for_bit() {
        // The same expression, once over a column and once folded.
        let xs = [0.1, 1.0, 2.5, 10.0, 123.456];
        let mut t = Tree::new();
        let x = t.column("x", Ty::float()).unwrap();
        let s = t.op(Op::Sin, &[x]).unwrap();
        let e = t.op(Op::Exp, &[s]).unwrap();
        let p = t.op(Op::Pow, &[e, x]).unwrap();
        t.output("p", p).unwrap();
        let table = FeatureTable::new(xs.len()).with("x", Column::floats(xs.to_vec()));
        let out = evaluate(&t, &table, &[], &[]).unwrap();
        for (i, &xv) in xs.iter().enumerate() {
            let mut f = Tree::new();
            let c = f.number(xv);
            let s = f.op(Op::Sin, &[c]).unwrap();
            let e = f.op(Op::Exp, &[s]).unwrap();
            let p = f.op(Op::Pow, &[e, c]).unwrap();
            match &f.node(p).op {
                Op::Const(Value::Float(v)) => {
                    assert_eq!(v[0].to_bits(), floats(&out[0])[i].to_bits())
                }
                other => panic!("not folded: {other:?}"),
            }
        }
    }

    #[test]
    fn evaluates_vectors_lane_by_lane() {
        let mut t = Tree::new();
        let p = t.column("p", Ty::floatn(3)).unwrap();
        let n = t.op(Op::Normalize, &[p]).unwrap();
        let y = t.op(Op::Extract(1), &[n]).unwrap();
        let l = t.op(Op::Length, &[p]).unwrap();
        let c = t.op(Op::Cross, &[p, n]).unwrap();
        t.output("y", y).unwrap();
        t.output("l", l).unwrap();
        t.output("c", c).unwrap();
        let table =
            FeatureTable::new(2).with("p", Column::vectors(3, vec![0.0, 3.0, 4.0, 0.0, 0.0, 0.0]));
        let out = evaluate(&t, &table, &[], &[]).unwrap();
        assert_eq!(floats(&out[0]), &[0.6, 0.0]);
        assert_eq!(floats(&out[1]), &[5.0, 0.0]);
        assert_eq!(floats(&out[2]).len(), 6);
    }
}
