//! The readback cases: trees over feature tables, each with its CPU answer
//! (the column evaluator, binary64) and its WGSL writer's kernel. Cesium
//! 2.0's browser suite runs each kernel on WebGPU and compares its float32
//! answers with the CPU's within the case's stated tolerance (`dyno lab
//! runtimeTree`).
//!
//! The cases are written to two files beside this crate, which a test keeps
//! current (`readback/cases.json`, `readback/modules.wgsl`; set
//! `CESIUM_RUNTIME_WRITE_FIXTURES=1` to rewrite them). The shader module's
//! tests read `modules.wgsl` and run every module through naga and the
//! checks a writer's output must pass.
//!
//! TOLERANCES, as 2.0's TypeScript cases state them (`wgslCases.ts`): a GPU
//! result agrees when |gpu − cpu| ≤ abs + rel |cpu|. Inputs are float32
//! values, so the difference is float32 arithmetic and the GPU's built-ins.
//! A CPU result that is NaN, infinite or past float32's range isn't compared
//! (WebGPU lets a compiler assume neither occurs). The GPU is free (CS-1414):
//! these are claims about an approximation, never bit for bit.
// 3.1415927 in the cases is an input value near π, written as float32 rounds
// it, not π itself.
#![allow(clippy::approx_constant)]

use std::fmt::Write as _;

use crate::eval::evaluate;
use crate::ops::Op;
use crate::table::{Column, ColumnData, FeatureTable};
use crate::tree::Tree;
use crate::types::{Base, Rate, Ty, Value};
use crate::wgsl::{self, TableData, gpu_id, pack_tables, pack_uniforms, write_wgsl};
use crate::write::{TableKind, WriteOptions};

/// |gpu − cpu| ≤ abs + rel |cpu|.
#[derive(Clone, Copy, Debug)]
pub struct Tolerance {
    pub abs: f64,
    pub rel: f64,
}

const EXACT: Tolerance = Tolerance { abs: 0.0, rel: 0.0 };
const TINY: f64 = 1e-37;
const ARITH: Tolerance = Tolerance {
    abs: TINY,
    rel: 3e-7,
};

const fn tol(abs: f64, rel: f64) -> Tolerance {
    Tolerance { abs, rel }
}

/// One readback case.
pub struct Case {
    pub name: String,
    pub note: String,
    pub tree: Tree,
    pub table: FeatureTable,
    pub uniforms: Vec<(&'static str, Value)>,
    pub tolerance: Tolerance,
}

fn f32s(xs: &[f64]) -> Vec<f64> {
    xs.iter().map(|&x| x as f32 as f64).collect()
}

const GENERAL: [f64; 24] = [
    0.0,
    -0.0,
    1.0,
    -1.0,
    0.5,
    -0.5,
    1.5,
    -1.5,
    2.5,
    -2.5,
    0.49999997,
    -0.49999997,
    1e-7,
    -1e-7,
    3.1415927,
    -3.1415927,
    123.456,
    -123.456,
    1e6,
    -1e6,
    0.1,
    7.0,
    -7.25,
    16777216.0,
];
const POSITIVE: [f64; 12] = [
    0.0, 1e-30, 1e-7, 0.1, 0.5, 1.0, 2.0, 3.1415927, 10.0, 123.456, 1e6, 1e30,
];
const UNIT: [f64; 10] = [-1.0, -0.999, -0.5, -1e-7, -0.0, 0.0, 1e-7, 0.5, 0.999, 1.0];
const SMALL: [f64; 14] = [
    -10.0, -3.1415927, -2.0, -1.0, -0.5, -1e-7, -0.0, 0.0, 1e-7, 0.5, 1.0, 2.0, 3.1415927, 10.0,
];
const TRIPLES: [[f64; 3]; 13] = [
    [0.25, 0.75, 0.5],
    [-3.0, 5.0, 0.0],
    [-3.0, 5.0, 1.0],
    [2.0, -2.0, 0.3],
    [5.0, 1.0, 3.0],
    [5.0, 1.0, -2.0],
    [0.0, 1.0, 0.5],
    [1.0, 0.0, 0.5],
    [0.5, 0.5, 0.5],
    [-1e-7, 1e-7, 0.25],
    [0.0, 10.0, 1.5],
    [10.0, 0.0, 1.5],
    [-4.5, 3.5, 100.0],
];
const V3: [[[f64; 3]; 3]; 6] = [
    [[1.0, 2.0, 3.0], [4.0, -5.0, 6.0], [0.5, 0.25, 0.125]],
    [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [1.0, 1.0, 1.0]],
    [[-1.0, 0.0, 1.0], [0.0, 1.0, 0.0], [0.1, 0.2, 0.3]],
    [[3.0, 4.0, 0.0], [0.0, 0.0, 1.0], [2.0, 2.0, 2.0]],
    [[1e-3, -1e-3, 1e-3], [1e3, 1e3, -1e3], [0.0, 0.0, 0.0]],
    [[0.0, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]],
];

/// `op` over float columns named a, b, c (as many as `columns` has).
fn op_case(
    name: &str,
    op: Op,
    ty: Ty,
    columns: Vec<Vec<f64>>,
    tolerance: Tolerance,
    note: &str,
) -> Case {
    let rows = columns[0].len() / ty.lanes();
    let mut tree = Tree::new();
    let mut table = FeatureTable::new(rows);
    let mut args = Vec::new();
    for (i, values) in columns.into_iter().enumerate() {
        let col = ["a", "b", "c"][i];
        args.push(tree.column(col, ty.clone()).unwrap());
        table = table.with(col, Column::vectors(ty.lanes() as u8, f32s(&values)));
    }
    let r = tree.op(op, &args).unwrap();
    tree.output("r", r).unwrap();
    Case {
        name: name.into(),
        note: note.into(),
        tree,
        table,
        uniforms: vec![],
        tolerance,
    }
}

fn unary(op: Op, xs: &[f64], tolerance: Tolerance, note: &str) -> Case {
    op_case(
        &op.name(),
        op,
        Ty::float(),
        vec![xs.to_vec()],
        tolerance,
        note,
    )
}

fn binary(op: Op, xs: &[f64], ys: &[f64], tolerance: Tolerance, note: &str) -> Case {
    let (a, b): (Vec<f64>, Vec<f64>) = xs
        .iter()
        .flat_map(|&x| ys.iter().map(move |&y| (x, y)))
        .unzip();
    op_case(&op.name(), op, Ty::float(), vec![a, b], tolerance, note)
}

fn ternary(op: Op, rows: &[[f64; 3]], tolerance: Tolerance, note: &str) -> Case {
    let col = |j: usize| rows.iter().map(|r| r[j]).collect();
    op_case(
        &op.name(),
        op,
        Ty::float(),
        vec![col(0), col(1), col(2)],
        tolerance,
        note,
    )
}

fn vector(op: Op, arity: usize, tolerance: Tolerance, note: &str) -> Case {
    let col = |j: usize| V3.iter().flat_map(|r| r[j]).collect();
    let columns = (0..arity).map(col).collect();
    op_case(
        &format!("{}:float3", op.name()),
        op,
        Ty::floatn(3),
        columns,
        tolerance,
        note,
    )
}

/// Every case the readback suite runs: each op over its edge values, then
/// whole styles with literals, uniforms, units, strings and missing values.
pub fn cases() -> Vec<Case> {
    let mut out = Vec::new();
    for op in [
        Op::Abs,
        Op::Sign,
        Op::Trunc,
        Op::Floor,
        Op::Ceil,
        Op::Round,
        Op::Neg,
        Op::Saturate,
    ] {
        out.push(unary(
            op,
            &GENERAL,
            EXACT,
            "exact on float32 inputs, including halves and 0.49999997 for round",
        ));
    }
    let positive: Vec<f64> = POSITIVE.iter().copied().filter(|&x| x > 0.0).collect();
    out.extend([
        unary(
            Op::Fract,
            &GENERAL,
            tol(6e-8, 0.0),
            "a − floor(a) rounds once in float32: 2^-24 absolute",
        ),
        unary(Op::Sqrt, &POSITIVE, ARITH, "WGSL: 2.5 ULP"),
        unary(
            Op::Cbrt,
            &GENERAL,
            tol(TINY, 3e-6),
            "sign(x) pow(|x|, 1/3): pow's error times 1/3, plus the rounded 1/3",
        ),
        unary(
            Op::Exp,
            &SMALL,
            tol(TINY, 1e-5),
            "WGSL: 3 + 2|x| ULP, |x| ≤ 10",
        ),
        unary(
            Op::Log,
            &positive,
            tol(1e-6, 1e-6),
            "WGSL: 2^-21 absolute near 1, 3 ULP elsewhere",
        ),
        unary(Op::Log2, &positive, tol(1e-6, 1e-6), "as log"),
        unary(
            Op::Log10,
            &positive,
            tol(1e-6, 2e-6),
            "log(x) times a float32 constant",
        ),
    ]);
    let angle: Vec<f64> = SMALL
        .iter()
        .copied()
        .chain([25.5, -25.5, 50.0, -50.0, 100.0, -100.0])
        .collect();
    // The trig tolerances below are fitted to Apple's Metal (the worst cases
    // there are 0.10 to 0.21 of them), not to a stated accuracy: WGSL states
    // sin and cos only to 2^-11 absolute (about 4.9e-4) inside [-π, π] and
    // nothing outside it, nor anything for tan, asin, acos or atan. A
    // conforming GPU elsewhere could fail them.
    out.extend([
        unary(
            Op::Sin,
            &angle,
            tol(2e-5, 0.0),
            "|x| ≤ 100: float32 argument reduction loses about |x| 2^-24",
        ),
        unary(Op::Cos, &angle, tol(2e-5, 0.0), "as sin"),
        unary(
            Op::Tan,
            &[-1.4, -1.0, -0.5, -1e-7, 0.0, 1e-7, 0.5, 1.0, 1.4],
            tol(1e-6, 1e-4),
            "away from the poles",
        ),
        unary(Op::Asin, &UNIT, tol(2e-6, 0.0), "[-1, 1]"),
        unary(Op::Acos, &UNIT, tol(2e-6, 0.0), "[-1, 1]"),
        unary(Op::Atan, &SMALL, tol(2e-6, 0.0), "|x| ≤ 10"),
        unary(
            Op::Sinh,
            &SMALL,
            tol(TINY, 1e-5),
            "|x| ≤ 10; a series below 0.5",
        ),
        unary(Op::Cosh, &SMALL, tol(TINY, 1e-5), "|x| ≤ 10"),
        unary(
            Op::Tanh,
            &SMALL,
            tol(2e-6, 0.0),
            "|x| ≤ 10; a series below 0.1",
        ),
    ]);
    let asinh: Vec<f64> = SMALL
        .iter()
        .copied()
        .chain([0.75, -0.75, 1e3, -1e3, 1e6, -1e6, 1e15, 1e20, -1e30, 1e-30])
        .collect();
    out.extend([
        unary(
            Op::Asinh,
            &asinh,
            tol(2e-6, 3e-6),
            "the float32 form: series below 0.5, log beyond, log(2|x|) above 1e18",
        ),
        unary(
            Op::Acosh,
            &[
                1.0, 1.0000001, 1.001, 1.1, 1.4999999, 1.5, 2.0, 10.0, 123.456, 1e6, 1e15, 1e20,
                1e30,
            ],
            tol(1e-7, 3e-6),
            "x ≥ 1; series in x − 1 below 1.5",
        ),
        unary(
            Op::Atanh,
            &[
                -0.9999, -0.999, -0.9, -0.5, -0.34, -0.33, -1e-7, -0.0, 0.0, 1e-7, 0.33, 0.34, 0.5,
                0.9, 0.999, 0.9999,
            ],
            tol(1e-6, 3e-6),
            "|x| < 1; series below 1/3",
        ),
        unary(
            Op::Expm1,
            &SMALL
                .iter()
                .copied()
                .chain([
                    0.49999997,
                    -0.49999997,
                    0.50000006,
                    -0.50000006,
                    20.0,
                    -20.0,
                ])
                .collect::<Vec<_>>(),
            tol(TINY, 1e-5),
            "|x| ≤ 20; series below 0.5",
        ),
        unary(
            Op::Log1p,
            &[
                -0.999, -0.5, -0.4999999, -0.3, -1e-7, -0.0, 0.0, 1e-7, 0.3, 0.5, 0.9999999, 1.0,
                1.0000001, 2.0, 10.0, 1e3, 1e6, 1e30,
            ],
            tol(TINY, 2e-6),
            "x > −1; series on (−0.5, 1)",
        ),
    ]);
    let g16 = &GENERAL[..16];
    out.extend([
        binary(Op::Add, g16, g16, ARITH, "one rounding"),
        binary(Op::Sub, g16, g16, ARITH, "one rounding"),
        binary(Op::Mul, g16, g16, ARITH, "one rounding"),
        binary(Op::Div, g16, &GENERAL[2..16], ARITH, "WGSL: 2.5 ULP; no zero divisor"),
        binary(
            Op::Rem,
            &[5.5, -5.5, 5.0, -5.0, 0.3, 100.0, 1234.5],
            &[2.0, -2.0, 0.7, 3.0, 0.25],
            tol(2e-4, 1e-6),
            "truncated; x / y rounds in float32, so the claim holds for |x / y| < 1e4 away from integers",
        ),
        binary(
            Op::Hypot,
            &[0.0, -0.0, 3.0, -3.0, 1e-20, 123.456, -1e6, 1e19, 1e30],
            &[0.0, 4.0, -4.0, 1e-30, 0.001, -123.456, 3e18],
            tol(TINY, 1e-6),
            "the float32 form: no overflow of the squares",
        ),
        binary(Op::Min, g16, g16, EXACT, "exact; the sign of a zero tie compares equal"),
        binary(Op::Max, g16, g16, EXACT, "exact"),
    ]);
    let ys: Vec<f64> = SMALL
        .iter()
        .copied()
        .filter(|y| !(y == &0.0 && y.is_sign_negative()))
        .collect();
    let xs: Vec<f64> = SMALL.iter().copied().filter(|&x| x != 0.0).collect();
    out.push(binary(
        Op::Atan2,
        &ys,
        &xs,
        tol(3e-6, 0.0),
        "|x| ≤ 10, x not zero; y = −0 isn't a row",
    ));
    {
        let mut pow = binary(
            Op::Pow,
            &[0.5, 1.0, 2.0, 3.1415927, 10.0, 100.0],
            &[-3.0, -1.0, -0.5, 0.0, 0.5, 1.0, 2.0, 3.7],
            tol(TINY, 5e-5),
            "exp2(y log2 x) amplifies log's error by |y log x| ≤ 20; negative bases with integer powers only",
        );
        let extra = binary(
            Op::Pow,
            &[-2.0, -3.5, -1.0],
            &[0.0, 1.0, 2.0, 3.0, 4.0],
            EXACT,
            "",
        );
        pow.table = append_rows(&pow.table, &extra.table);
        out.push(pow);
    }
    for op in [Op::Lt, Op::Le, Op::Gt, Op::Ge, Op::Eq, Op::Ne] {
        out.push(binary(
            op,
            &GENERAL[..12],
            &GENERAL[..12],
            EXACT,
            "a comparison of exact float32 values",
        ));
    }
    out.extend([
        ternary(Op::Clamp, &TRIPLES, EXACT, "includes reversed bounds"),
        ternary(
            Op::Mix,
            &TRIPLES,
            tol(4e-6, 3e-7),
            "(1 − t) a + t b: cancellation costs 2^-23 (|a| + |b|)",
        ),
        ternary(
            Op::SmoothStep,
            &TRIPLES
                .iter()
                .copied()
                .filter(|r| r[0] != r[1])
                .collect::<Vec<_>>(),
            tol(2e-6, 0.0),
            "no equal edges; includes reversed edges",
        ),
        vector(Op::Add, 2, ARITH, "componentwise"),
        vector(Op::Clamp, 3, EXACT, "componentwise"),
        vector(
            Op::Length,
            1,
            tol(TINY, 5e-7),
            "sqrt of a float32 sum of squares",
        ),
        vector(
            Op::Dot,
            2,
            tol(1e-3, 3e-7),
            "cancellation in a sum of products of up to 1e3",
        ),
        vector(
            Op::Cross,
            2,
            tol(1e-3, 3e-7),
            "cancellation in a difference of products of up to 1e3",
        ),
        vector(
            Op::Normalize,
            1,
            tol(1e-6, 1e-6),
            "the zero vector gives zeros",
        ),
        vector(Op::Extract(1), 1, EXACT, "component 1"),
        vector(
            Op::Asinh,
            1,
            tol(2e-6, 3e-6),
            "the float32 form on a vector: its picks are componentwise",
        ),
    ]);
    out.push(op_case(
        "pow:float3",
        Op::Pow,
        Ty::floatn(3),
        vec![
            vec![
                1.0, 2.0, 3.0, 0.5, 4.0, 9.0, -2.0, -3.0, -1.0, 10.0, 0.25, 7.0,
            ],
            vec![4.0, -5.0, 0.5, 2.0, 0.0, -1.0, 2.0, 3.0, 4.0, 1.5, 2.0, 0.0],
        ],
        tol(TINY, 5e-5),
        "componentwise; a negative base takes the sign of an odd integer power; no zero base",
    ));
    out.extend([
        logic(),
        selects(),
        conversions(),
        ramp(),
        strings(),
        missing(),
        uniform_input(),
    ]);
    out
}

/// `extra`'s rows after `base`'s, column by column.
fn append_rows(base: &FeatureTable, extra: &FeatureTable) -> FeatureTable {
    let mut t = FeatureTable::new(base.rows + extra.rows);
    for (name, c) in &base.columns {
        let mut values = match &c.data {
            ColumnData::Float { values, .. } => values.clone(),
            _ => unreachable!(),
        };
        if let Some(ColumnData::Float { values: more, .. }) = extra.column(name).map(|c| &c.data) {
            values.extend(more);
        }
        t = t.with(name, Column::floats(values));
    }
    t
}

fn case(name: &str, note: &str, tree: Tree, table: FeatureTable, tolerance: Tolerance) -> Case {
    Case {
        name: name.into(),
        note: note.into(),
        tree,
        table,
        uniforms: vec![],
        tolerance,
    }
}

fn logic() -> Case {
    let mut t = Tree::new();
    let p = t.column("p", Ty::bool()).unwrap();
    let q = t.column("q", Ty::bool()).unwrap();
    let and = t.op(Op::And, &[p, q]).unwrap();
    let or = t.op(Op::Or, &[p, q]).unwrap();
    let not = t.op(Op::Not, &[p]).unwrap();
    let same = t.op(Op::Eq, &[p, q]).unwrap();
    for (name, id) in [("and", and), ("or", or), ("not", not), ("same", same)] {
        t.output(name, id).unwrap();
    }
    let ps = [false, false, true, true];
    let qs = [false, true, false, true];
    let table = FeatureTable::new(4)
        .with("p", Column::bools(&ps))
        .with("q", Column::bools(&qs));
    case(
        "and, or, not, eq on bools",
        "every pair; bools reach the GPU as bits",
        t,
        table,
        EXACT,
    )
}

fn selects() -> Case {
    let mut t = Tree::new();
    let a = t.column("a", Ty::float()).unwrap();
    let b = t.column("b", Ty::float()).unwrap();
    let c = t.column("c", Ty::float()).unwrap();
    let zero = t.number(0.0);
    let cond = t.op(Op::Gt, &[c, zero]).unwrap();
    let r = t.op(Op::Select, &[cond, a, b]).unwrap();
    t.output("r", r).unwrap();
    let col = |j: usize| Column::floats(f32s(&TRIPLES.iter().map(|r| r[j]).collect::<Vec<_>>()));
    let table = FeatureTable::new(TRIPLES.len())
        .with("a", col(0))
        .with("b", col(1))
        .with("c", col(2));
    case(
        "select",
        "WGSL takes (false, true, condition); the writer reorders",
        t,
        table,
        EXACT,
    )
}

fn conversions() -> Case {
    let mut t = Tree::new();
    let n = t.column("n", Ty::int()).unwrap();
    let flag = t.column("flag", Ty::bool()).unwrap();
    let nf = t.op(Op::IntToFloat, &[n]).unwrap();
    let ff = t.op(Op::BoolToFloat, &[flag]).unwrap();
    let both = t.op(Op::Combine, &[nf, ff]).unwrap();
    let three = t.literal(Value::Int(7), None).unwrap();
    let is7 = t.op(Op::Eq, &[n, three]).unwrap();
    t.output("both", both).unwrap();
    t.output("is7", is7).unwrap();
    t.output("n", n).unwrap();
    let table = FeatureTable::new(4)
        .with("n", Column::ints(vec![0, 7, -12, 100000]))
        .with("flag", Column::bools(&[false, true, true, false]));
    case(
        "intToFloat, boolToFloat, an int literal",
        "ints reach the GPU as i32",
        t,
        table,
        EXACT,
    )
}

/// A whole style: a color ramp by height in meters, a show by height or kind.
fn ramp() -> Case {
    let mut t = Tree::new();
    let h = t.column("height", Ty::float().in_unit("m")).unwrap();
    let lo = t.literal(Value::float(10.0), Some("m")).unwrap();
    let hi = t.literal(Value::float(250.0), Some("m")).unwrap();
    let w = t.op(Op::SmoothStep, &[lo, hi, h]).unwrap();
    let low = t.literal(Value::Float(vec![0.1, 0.4, 0.8]), None).unwrap();
    let high = t.literal(Value::Float(vec![1.0, 0.3, 0.05]), None).unwrap();
    let w3 = t.op(Op::Combine, &[w, w, w]).unwrap();
    let color = t.op(Op::Mix, &[low, high, w3]).unwrap();
    let min = t.literal(Value::float(15.0), Some("m")).unwrap();
    let tall = t.op(Op::Ge, &[h, min]).unwrap();
    let ln = t.op(Op::Log1p, &[w]).unwrap();
    let scale = t.literal(Value::float(2.0), None).unwrap();
    let size = t.op(Op::Mul, &[ln, scale]).unwrap();
    t.output("color", color).unwrap();
    t.output("show", tall).unwrap();
    t.output("size", size).unwrap();
    let heights = f32s(&[
        0.0, 5.0, 10.0, 14.999, 15.0, 42.5, 130.0, 249.9, 250.0, 1000.0, -3.0,
    ]);
    let table = FeatureTable::new(heights.len()).with("height", Column::floats(heights));
    case(
        "style: a color ramp by height",
        "smoothStep, mix on float3, log1p's float32 form, literals with units",
        t,
        table,
        tol(1e-6, 2e-6),
    )
}

/// Strings compare as ids; a literal the table lacks equals nothing.
fn strings() -> Case {
    let mut t = Tree::new();
    let kind = t.column("kind", Ty::string()).unwrap();
    let tower = t.literal(Value::Str("tower".into()), None).unwrap();
    let mast = t.literal(Value::Str("mast".into()), None).unwrap();
    let is_tower = t.op(Op::Eq, &[kind, tower]).unwrap();
    let not_mast = t.op(Op::Ne, &[kind, mast]).unwrap();
    let show = t.op(Op::And, &[is_tower, not_mast]).unwrap();
    let one = t.number(1.0);
    let two = t.number(2.0);
    let category = t.op(Op::Select, &[is_tower, one, two]).unwrap();
    t.output("show", show).unwrap();
    t.output("category", category).unwrap();
    t.output("kind", kind).unwrap();
    let mut table = FeatureTable::new(0);
    let ids: Vec<u32> = ["house", "tower", "bridge", "tower", "house"]
        .iter()
        .map(|s| table.intern(s))
        .collect();
    let table = FeatureTable {
        rows: ids.len(),
        ..table
    }
    .with("kind", Column::strings(ids));
    case(
        "style: string ids",
        "'mast' isn't in the dictionary, so its slot holds −1",
        t,
        table,
        EXACT,
    )
}

/// Missing values through ops, coalesce, select and isMissing.
fn missing() -> Case {
    let mut t = Tree::new();
    let h = t.column("height", Ty::float().maybe_missing()).unwrap();
    let floors = t.column("floors", Ty::int().maybe_missing()).unwrap();
    let three = t.number(3.0);
    let per = t.op(Op::IntToFloat, &[floors]).unwrap();
    let guess = t.op(Op::Mul, &[per, three]).unwrap();
    let best = t.op(Op::Coalesce, &[h, guess]).unwrap();
    let zero = t.number(0.0);
    let height = t.op(Op::Coalesce, &[best, zero]).unwrap();
    let doubled = t.op(Op::Add, &[h, h]).unwrap();
    let known = t.op(Op::IsMissing, &[h]).unwrap();
    let big = t.op(Op::Gt, &[h, three]).unwrap();
    let pick = t.op(Op::Select, &[big, h, guess]).unwrap();
    t.output("best", best).unwrap();
    t.output("height", height).unwrap();
    t.output("doubled", doubled).unwrap();
    t.output("unknown", known).unwrap();
    t.output("pick", pick).unwrap();
    let table = FeatureTable::new(6)
        .with(
            "height",
            Column::floats(vec![12.0, 0.0, 2.0, 0.0, 7.5, 1.0])
                .with_validity(&[true, false, true, false, true, true]),
        )
        .with(
            "floors",
            Column::ints(vec![4, 5, 0, 0, 2, 0])
                .with_validity(&[true, true, false, false, true, false]),
        );
    case(
        "style: missing values",
        "the missing value (CS-1142) propagates; coalesce, select and isMissing take it apart",
        t,
        table,
        EXACT,
    )
}

/// A uniform input beside a column, and a float4 literal.
fn uniform_input() -> Case {
    let mut t = Tree::new();
    let time = t.uniform("time", Ty::float()).unwrap();
    let phase = t.column("phase", Ty::float()).unwrap();
    let x = t.op(Op::Add, &[time, phase]).unwrap();
    let s = t.op(Op::Sin, &[x]).unwrap();
    let tint = t
        .literal(Value::Float(vec![0.25, 0.5, 0.75, 1.0]), None)
        .unwrap();
    let alpha = t.op(Op::Extract(3), &[tint]).unwrap();
    let pulse = t.op(Op::Mul, &[s, alpha]).unwrap();
    let flag = t.uniform("enabled", Ty::bool()).unwrap();
    let on = t.op(Op::Select, &[flag, pulse, alpha]).unwrap();
    t.output("pulse", on).unwrap();
    let phases = f32s(&[0.0, 0.5, 1.0, 1.5707964, 3.0, -2.0]);
    let table = FeatureTable::new(phases.len()).with("phase", Column::floats(phases));
    let mut c = case(
        "style: a uniform input",
        "time and a bool flag at the uniform rate, a float4 literal's lane",
        t,
        table,
        tol(2e-6, 0.0),
    );
    c.uniforms = vec![("time", Value::float(0.25)), ("enabled", Value::Bool(true))];
    c
}

/// A style the readback can't run (a fragment input), written for naga only.
fn fragment_style() -> Tree {
    let mut t = Tree::new();
    let uv = t.input("uv", Ty::floatn(2), Rate::Fragment).unwrap();
    let h = t.column("height", Ty::float().maybe_missing()).unwrap();
    let l = t.op(Op::Length, &[uv]).unwrap();
    let edge = t.literal(Value::float(0.5), None).unwrap();
    let glow = t.op(Op::SmoothStep, &[edge, h, l]).unwrap();
    t.output("glow", glow).unwrap();
    t
}

// ---- The fixture files ------------------------------------------------------

fn json_str(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// A number, or null where JSON has none (NaN, ±∞) or float32 has none.
fn json_num(x: f64) -> String {
    if x.is_finite() && x.abs() <= 3e38 {
        format!("{x:?}")
    } else {
        "null".into()
    }
}

fn json_f32s(xs: &[f32]) -> String {
    let parts: Vec<String> = xs.iter().map(|x| format!("{x:?}")).collect();
    format!("[{}]", parts.join(","))
}

fn json_list<T: ToString>(xs: &[T]) -> String {
    let parts: Vec<String> = xs.iter().map(T::to_string).collect();
    format!("[{}]", parts.join(","))
}

/// The CPU's answers, row by row, in the kernels' lanes.
fn expected(c: &Case) -> Vec<Vec<String>> {
    let columns =
        evaluate(&c.tree, &c.table, &c.uniforms, &[]).unwrap_or_else(|e| panic!("{}: {e}", c.name));
    let mut rows = vec![Vec::new(); c.table.rows];
    for ((_, id), col) in c.tree.outputs().iter().zip(&columns) {
        let ty = &c.tree.node(*id).ty;
        for (i, row) in rows.iter_mut().enumerate() {
            let present = col.present(i);
            let lanes: Vec<f64> = match &col.data {
                ColumnData::Float { lanes, values } => {
                    let n = *lanes as usize;
                    values[i * n..(i + 1) * n].to_vec()
                }
                ColumnData::Bool(b) => vec![if b.get(i) { 1.0 } else { 0.0 }],
                ColumnData::Int(v) => vec![v[i] as f64],
                ColumnData::Str(v) => vec![gpu_id(v[i]) as f64],
            };
            for x in lanes {
                row.push(if present { json_num(x) } else { "null".into() });
            }
            if ty.missing {
                row.push(if present { "1" } else { "0" }.into());
            }
        }
    }
    rows
}

/// `cases.json` and `modules.wgsl`, as the fixture test writes them.
pub fn fixture() -> (String, String) {
    let options = WriteOptions::default();
    let mut json = String::from("{\n\"about\": ");
    json.push_str(&json_str(
        "Written by cesium-runtime's style tree (crates/style-tree/src/readback.rs); don't edit. \
         Each case: a tree's CPU answers (binary64) and its WGSL readback kernel.",
    ));
    json.push_str(",\n\"cases\": [\n");
    let mut modules = String::from(
        "// Written by cesium-runtime's style tree (crates/style-tree/src/readback.rs); don't edit.\n\
         // Every readback case's WGSL module, and the writer's output for a style with a fragment input.\n\
         // The shader module's tests run each through naga and the writer-output checks.\n",
    );
    for (n, c) in cases().iter().enumerate() {
        let (written, kernel, out_binding, stride) =
            wgsl::readback_kernel(&c.tree, &options).unwrap_or_else(|e| panic!("{}: {e}", c.name));
        let uniforms = pack_uniforms(&c.tree, &written, &c.table, &c.uniforms).unwrap();
        let tables = pack_tables(&written, &c.table).unwrap();
        let _ = writeln!(modules, "// ==== {}\n{kernel}", c.name);

        let outputs: Vec<String> = written
            .functions
            .iter()
            .map(|f| {
                let kind = match f.ty.base {
                    Base::Float(_) => "float",
                    Base::Bool => "bool",
                    Base::Int | Base::Str => "int",
                };
                format!(
                    "{{\"name\":{},\"lanes\":{},\"kind\":\"{kind}\",\"missing\":{}}}",
                    json_str(&f.output),
                    f.ty.lanes(),
                    f.ty.missing
                )
            })
            .collect();
        let table_json: Vec<String> = written
            .tables
            .iter()
            .zip(&tables)
            .map(|(t, d)| {
                let (kind, data) = match d {
                    TableData::F32(v) => ("f32", json_f32s(v)),
                    TableData::I32(v) => ("i32", json_list(v)),
                    TableData::U32(v) => ("u32", json_list(v)),
                };
                debug_assert!(t.validity || !matches!(t.kind, TableKind::Bits) || kind == "u32");
                format!(
                    "{{\"binding\":{},\"name\":{},\"kind\":\"{kind}\",\"data\":{data}}}",
                    t.binding,
                    json_str(&t.name)
                )
            })
            .collect();
        let rows: Vec<String> = expected(c)
            .iter()
            .map(|r| format!("[{}]", r.join(",")))
            .collect();
        let entry = format!("{}k_main", options.prefix);
        let _ = write!(
            json,
            "{}{{\"name\":{},\"note\":{},\"rows\":{},\"tolerance\":{{\"abs\":{:?},\"rel\":{:?}}},\
             \"stride\":{stride},\"outputs\":[{}],\"uniforms\":{},\"expected\":[{}],\
             \"wgsl\":{{\"code\":{},\"entry\":{},\"uniformBinding\":{},\"outBinding\":{out_binding},\"tables\":[{}]}}}}",
            if n == 0 { "" } else { ",\n" },
            json_str(&c.name),
            json_str(&c.note),
            c.table.rows,
            c.tolerance.abs,
            c.tolerance.rel,
            outputs.join(","),
            json_f32s(&uniforms),
            rows.join(","),
            json_str(&kernel),
            json_str(&entry),
            if written.uniforms.is_empty() {
                "null".into()
            } else {
                options.first_binding.to_string()
            },
            table_json.join(","),
        );
    }
    json.push_str("\n]\n}\n");
    let (scene, _, _) = crate::large_scene::kernel();
    let _ = writeln!(
        modules,
        "// ==== large scene: a feature-rate style that reads time\n{scene}"
    );
    let frag = write_wgsl(&fragment_style(), &options).unwrap();
    let _ = writeln!(
        modules,
        "// ==== writer output: a fragment input\n{}",
        frag.code
    );
    (json, modules)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("readback")
    }

    /// The committed fixture is what this code writes.
    /// `CESIUM_RUNTIME_WRITE_FIXTURES=1 cargo test -p cesium-style-tree` rewrites it.
    #[test]
    fn the_fixture_is_current() {
        let (json, modules) = fixture();
        let (jp, mp) = (dir().join("cases.json"), dir().join("modules.wgsl"));
        if std::env::var_os("CESIUM_RUNTIME_WRITE_FIXTURES").is_some() {
            std::fs::create_dir_all(dir()).unwrap();
            std::fs::write(&jp, &json).unwrap();
            std::fs::write(&mp, &modules).unwrap();
        }
        let have_json = std::fs::read_to_string(&jp).unwrap_or_default();
        let have_modules = std::fs::read_to_string(&mp).unwrap_or_default();
        assert!(
            have_json == json && have_modules == modules,
            "the readback fixture is stale: run CESIUM_RUNTIME_WRITE_FIXTURES=1 cargo test -p cesium-style-tree"
        );
    }

    #[test]
    fn covers_every_op_the_writer_spells() {
        let names: Vec<String> = cases()
            .iter()
            .flat_map(|c| {
                c.tree
                    .nodes()
                    .iter()
                    .map(|n| n.op.name())
                    .collect::<Vec<_>>()
            })
            .collect();
        for op in [
            "abs",
            "sign",
            "trunc",
            "floor",
            "ceil",
            "round",
            "fract",
            "neg",
            "saturate",
            "sqrt",
            "cbrt",
            "exp",
            "log",
            "log2",
            "log10",
            "sin",
            "cos",
            "tan",
            "asin",
            "acos",
            "atan",
            "sinh",
            "cosh",
            "tanh",
            "asinh",
            "acosh",
            "atanh",
            "expm1",
            "log1p",
            "add",
            "sub",
            "mul",
            "div",
            "rem",
            "min",
            "max",
            "pow",
            "atan2",
            "hypot",
            "clamp",
            "mix",
            "smoothStep",
            "eq",
            "ne",
            "lt",
            "le",
            "gt",
            "ge",
            "and",
            "or",
            "not",
            "select",
            "length",
            "normalize",
            "dot",
            "cross",
            "combine",
            "extract.y",
            "boolToFloat",
            "intToFloat",
            "isMissing",
            "coalesce",
            "literal",
            "input",
        ] {
            assert!(names.iter().any(|n| n == op), "no readback case reads {op}");
        }
    }

    #[test]
    fn every_case_evaluates_and_writes() {
        for c in cases() {
            let rows = expected(&c);
            assert_eq!(rows.len(), c.table.rows, "{}", c.name);
            assert!(c.table.rows > 0, "{}", c.name);
        }
    }
}
