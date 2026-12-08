//! The stage catalog's reference vectors (the catalog's section 6, in this
//! crate's README): fixed inputs for every stage, the formats, the terrain
//! sample and the ramp table, with this crate's CPU forms' answers.
//!
//! `record()` writes them as JSON, to `vectors/stages.json`, which
//! `tests/stage_vectors.rs` keeps current (`CESIUM_RUNTIME_WRITE_FIXTURES=1`
//! rewrites it). They are what the GPU interpreter (CS-1911), the stage
//! kernels and 2.0's binding (CS-1912) check against, within the record's
//! stated tolerances. A Rust consumer builds the same cases from this module;
//! a style's tree is private (CS-1458 A), so the record carries its listing
//! for people, and a consumer outside the runtime takes the programs the
//! session compiles from it.
//!
//! Positions, matrices, grids, spacings and the stage cases' inputs are
//! values `float32` holds exactly, and every stage case keeps its elements at
//! least a thousandth of a cell, band or spacing away from an edge, or
//! exactly on one where `float32` computes the position exactly, and off
//! rounding ties, so `float32` and binary64 make the same discrete choices.
//! The format cases test rounding itself: their names say which values are
//! ties and which `float32` doesn't hold exactly. Agreement at these vectors
//! is a sample, not a property.

use cesium_style_tree::{Column, FeatureTable, Op, Tree, Ty, Value};

use crate::formats::{Attribute, AttributeColumn, AttributeValue, SizeUnit, f16_value};
use crate::inputs::{SetFrame, View};
use crate::ramp::{RampFilter, RampOutside, RampTable, RampVarying};
use crate::records::{Billboard, Decal, Fill, Orientation, Picture, ShapeBuffer, ShapeKind};
use crate::stages::aggregate::{Binning, aggregate};
use crate::stages::emit::{
    BillboardStyle, CollisionResult, DecalStyle, EmitInputs, HeightReference, Style, emit,
};
use crate::stages::evaluate::evaluate;
use crate::stages::generate::{
    ElementCount, GenerateParams, Generator, count_items, generate, write_items,
};
use crate::stages::warp::{POSITION, warp};
use crate::stages::{Elements, StageError};
use crate::terrain::{HeightGrid, TerrainSample, column_words, sample_items};
use crate::version::LAYOUTS;

/// A JSON value, written in a fixed form.
#[derive(Clone, Debug)]
pub enum J {
    Null,
    Bool(bool),
    /// A number as written.
    Num(String),
    Str(String),
    Arr(Vec<J>),
    Obj(Vec<(&'static str, J)>),
}

fn n64(x: f64) -> J {
    assert!(
        x.is_finite(),
        "the record holds finite numbers only, not {x}"
    );
    J::Num(format!("{x:?}"))
}
fn n32(x: f32) -> J {
    assert!(
        x.is_finite(),
        "the record holds finite numbers only, not {x}"
    );
    J::Num(format!("{x:?}"))
}
fn int(x: impl Into<i64>) -> J {
    J::Num(x.into().to_string())
}
fn s(x: &str) -> J {
    J::Str(x.to_owned())
}
fn arr<T>(xs: impl IntoIterator<Item = T>, f: impl Fn(T) -> J) -> J {
    J::Arr(xs.into_iter().map(f).collect())
}
fn hex(bytes: &[u8]) -> J {
    J::Str(bytes.iter().map(|b| format!("{b:02x}")).collect())
}
fn words(w: &[u32]) -> J {
    arr(w.iter().copied(), int)
}

impl J {
    fn scalar(&self) -> bool {
        !matches!(self, J::Arr(_) | J::Obj(_))
    }
    fn write(&self, out: &mut String, indent: usize) {
        let pad = "  ".repeat(indent + 1);
        match self {
            J::Null => out.push_str("null"),
            J::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
            J::Num(n) => out.push_str(n),
            J::Str(x) => {
                out.push('"');
                for c in x.chars() {
                    match c {
                        '"' => out.push_str("\\\""),
                        '\\' => out.push_str("\\\\"),
                        '\n' => out.push_str("\\n"),
                        c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
                        c => out.push(c),
                    }
                }
                out.push('"');
            }
            J::Arr(xs) if xs.iter().all(J::scalar) => {
                out.push('[');
                for (i, x) in xs.iter().enumerate() {
                    if i > 0 {
                        out.push_str(", ");
                    }
                    x.write(out, indent);
                }
                out.push(']');
            }
            J::Arr(xs) => {
                out.push_str("[\n");
                for (i, x) in xs.iter().enumerate() {
                    out.push_str(&pad);
                    x.write(out, indent + 1);
                    out.push_str(if i + 1 < xs.len() { ",\n" } else { "\n" });
                }
                out.push_str(&"  ".repeat(indent));
                out.push(']');
            }
            J::Obj(fields) => {
                out.push_str("{\n");
                for (i, (k, v)) in fields.iter().enumerate() {
                    out.push_str(&pad);
                    J::Str((*k).to_owned()).write(out, indent + 1);
                    out.push_str(": ");
                    v.write(out, indent + 1);
                    out.push_str(if i + 1 < fields.len() { ",\n" } else { "\n" });
                }
                out.push_str(&"  ".repeat(indent));
                out.push('}');
            }
        }
    }
}

/// The record, as `vectors/stages.json` holds it.
pub fn record() -> String {
    let mut out = String::new();
    J::Obj(vec![
        ("about", s(ABOUT)),
        (
            "versions",
            J::Obj(
                LAYOUTS
                    .iter()
                    .map(|(n, v)| (*n, s(&v.to_string())))
                    .collect(),
            ),
        ),
        ("tolerances", tolerances()),
        ("formats", J::Arr(format_cases())),
        ("evaluate", J::Arr(evaluate_cases())),
        ("warp", J::Arr(vec![warp_case()])),
        ("generate", J::Arr(generate_cases())),
        ("aggregate", J::Arr(aggregate_cases())),
        ("emit", J::Arr(emit_cases())),
        ("terrain", J::Arr(vec![terrain_case()])),
        ("ramp", J::Arr(ramp_cases())),
        ("pipeline", J::Arr(vec![pipeline_case()])),
    ])
    .write(&mut out, 0);
    out.push('\n');
    out
}

const ABOUT: &str = "cesium-runtime's styling stage catalog's reference vectors (CS-1907): crates/styling/README.md is the catalog. Written by crates/styling/tests/stage_vectors.rs (CESIUM_RUNTIME_WRITE_FIXTURES=1) from fixed inputs in src/vectors.rs; that test fails when this file isn't what the build writes. float32 values are written in their shortest form: read them with Math.fround. Words are uint32, little-endian in memory. Bytes are hex. Every executor reproduces these within the tolerances below; the CPU forms here are the reference.";

fn tolerances() -> J {
    J::Obj(vec![
        (
            "exact",
            s(
                "counts, dropped, pass 1's per-element counts, capacities, strides, set ids, feature rows, show and visible bits, units, modes, pictures, fill kinds, orders, candidates, cells and representatives",
            ),
        ),
        (
            "unorm8",
            s("1 unit, per lane: color, opacity, ramp entries"),
        ),
        ("float16", s("1 unit in the last place: size, offset")),
        (
            "float32 positions",
            s(
                "|gpu - cpu| <= 1e-6 (1 + |the case's largest coordinate|) meters, per lane: anchors and centers; in the pipeline case, plus the warp's tolerance",
            ),
        ),
        (
            "float32 warped positions",
            s(
                "|gpu - cpu| <= 1e-37 + 3e-7 (1 + |the case's largest coordinate in or out|) meters per lane, per op the warp's program runs",
            ),
        ),
        (
            "float32 headings",
            s(
                "compared around the circle (pi and -pi are one heading): |gpu - cpu| <= 4096 ulp of float32 at |cpu| + 1e-6 radians, WGSL's atan2 bound (about 1e-3 radians near pi), for east and north both nonzero; on the axes the kernel's rule is exact: east 0 and north 0 gives 0, east 0 gives 0 for north > 0 and pi for north < 0, north 0 gives +pi/2 or -pi/2 by the sign of east; for an item within the position tolerance of a vertex, either segment's heading conforms, and any heading conforms where a segment's horizontal length is under 1e-3 of its length",
            ),
        ),
        (
            "float32 terrain",
            s(
                "|gpu - cpu| <= 1e-6 (1 + |the grid's largest height|) meters for a height delta, and 1e-6 (1 + |slope|) for a slope",
            ),
        ),
        ("ramp samples", s("|gpu - cpu| <= 1/255 + 1e-6, per lane")),
        (
            "ramp fragments",
            s(
                "a fragment whose interpolated validity is within 1e-6 of 1/2 may give the no-data color or a value's; the vectors hold none there",
            ),
        ),
        (
            "float32 ramp attribute",
            s(
                "|gpu - cpu| <= 1e-37 + 3e-7 |cpu| per op the program runs, as the style tree's readback tolerances state an op's",
            ),
        ),
    ])
}

fn decode_value(v: &AttributeValue) -> J {
    match v {
        AttributeValue::Show(b) => b.map_or(J::Null, J::Bool),
        AttributeValue::Color(c) => c.map_or(J::Null, |c| arr(c, n64)),
        AttributeValue::Opacity(x) | AttributeValue::Size(x) | AttributeValue::Ramp(x) => {
            x.map_or(J::Null, n64)
        }
        AttributeValue::Offset(o) => o.map_or(J::Null, |o| arr(o, n64)),
    }
}

fn column_json(c: &AttributeColumn) -> J {
    J::Obj(vec![
        ("attribute", s(c.attribute.name())),
        ("unit", c.unit.map_or(J::Null, |u| s(u.tree_unit()))),
        ("rows", int(c.rows as i64)),
        ("bytes", hex(&c.bytes)),
        (
            "reads",
            J::Arr((0..c.rows).map(|i| decode_value(&c.read(i))).collect()),
        ),
    ])
}

fn format_case(
    name: &str,
    attribute: Attribute,
    unit: Option<SizeUnit>,
    values: Vec<AttributeValue>,
) -> J {
    let column = AttributeColumn::write(attribute, unit, &values).expect("a format case writes");
    J::Obj(vec![
        ("name", s(name)),
        ("values", J::Arr(values.iter().map(decode_value).collect())),
        ("column", column_json(&column)),
    ])
}

fn format_cases() -> Vec<J> {
    let tie = 2f64.powi(-11);
    vec![
        format_case(
            "show: 35 elements across two words, one missing (shown)",
            Attribute::Show,
            None,
            (0..35)
                .map(|i| AttributeValue::Show(if i == 1 { None } else { Some(i % 3 == 0) }))
                .collect(),
        ),
        format_case(
            "color: ends, a middle with a tie (0.5, up to 128), clamping, a value below a half step (0.25/255, inexact in float32) and one on it (0.5/255, inexact in float32), and a missing value (opaque white)",
            Attribute::Color,
            None,
            vec![
                AttributeValue::Color(Some([0.0; 4])),
                AttributeValue::Color(Some([1.0; 4])),
                AttributeValue::Color(Some([0.5, 0.25, 0.75, 1.0])),
                AttributeValue::Color(Some([-1.0, 2.0, 0.5 / 255.0, 0.25 / 255.0])),
                AttributeValue::Color(None),
            ],
        ),
        format_case(
            "opacity: ends, a middle (0.2, inexact in float32), a missing value (1) and a tie (0.5, up to 128)",
            Attribute::Opacity,
            None,
            vec![
                AttributeValue::Opacity(Some(0.0)),
                AttributeValue::Opacity(Some(1.0)),
                AttributeValue::Opacity(Some(0.2)),
                AttributeValue::Opacity(None),
                AttributeValue::Opacity(Some(0.5)),
            ],
        ),
        format_case(
            "size in px: ties to even, saturation, below zero, the least subnormal and a missing value",
            Attribute::Size,
            Some(SizeUnit::Pixels),
            vec![
                AttributeValue::Size(Some(0.0)),
                AttributeValue::Size(Some(1.0 + tie)),
                AttributeValue::Size(Some(1.0 + 3.0 * tie)),
                AttributeValue::Size(Some(65504.0)),
                AttributeValue::Size(Some(1.0e6)),
                AttributeValue::Size(Some(-5.0)),
                AttributeValue::Size(Some(2f64.powi(-24))),
                AttributeValue::Size(None),
                AttributeValue::Size(Some(12.5)),
            ],
        ),
        format_case(
            "size in m",
            Attribute::Size,
            Some(SizeUnit::GroundMeters),
            vec![AttributeValue::Size(Some(250.0))],
        ),
        format_case(
            "offset in m: rounding, saturation and a missing value (zero)",
            Attribute::Offset,
            None,
            vec![
                AttributeValue::Offset(Some([0.0, 0.0, 0.0])),
                AttributeValue::Offset(Some([1.5, -2.25, 1000.125])),
                AttributeValue::Offset(Some([70000.0, -70000.0, 0.1])),
                AttributeValue::Offset(None),
            ],
        ),
        format_case(
            "ramp: float32 rounding (0.1 and -1e30, both inexact in float32) and a missing value (no value)",
            Attribute::Ramp,
            None,
            vec![
                AttributeValue::Ramp(Some(0.1)),
                AttributeValue::Ramp(Some(-1.0e30)),
                AttributeValue::Ramp(None),
            ],
        ),
    ]
}

/// One evaluate case: its name, tree, table and the values it sets.
pub type EvaluateInput = (&'static str, Tree, FeatureTable, Vec<(&'static str, Value)>);

/// The tree and table of each evaluate case, by name.
pub fn evaluate_inputs() -> Vec<EvaluateInput> {
    let mut out = Vec::new();

    // Bands by height: show, color, opacity, size and ramp; a missing height.
    let mut t = Tree::new();
    let h = t
        .column("height", Ty::float().in_unit("m").maybe_missing())
        .unwrap();
    let ten = t.literal(Value::float(10.0), Some("m")).unwrap();
    let hundred = t.literal(Value::float(100.0), Some("m")).unwrap();
    let span = t.literal(Value::float(200.0), Some("m")).unwrap();
    let tall = t.op(Op::Gt, &[h, ten]).unwrap();
    let very = t.op(Op::Gt, &[h, hundred]).unwrap();
    let red = t
        .constant(Value::Float(vec![1.0, 0.0, 0.0, 1.0]), Ty::floatn(4))
        .unwrap();
    let blue = t
        .constant(Value::Float(vec![0.0, 0.25, 1.0, 0.5]), Ty::floatn(4))
        .unwrap();
    let color = t.op(Op::Select, &[very, red, blue]).unwrap();
    let frac = t.op(Op::Div, &[h, span]).unwrap();
    let zero = t.number(0.0);
    let one = t.number(1.0);
    let opacity = t.op(Op::Clamp, &[frac, zero, one]).unwrap();
    let big = t.literal(Value::float(16.0), Some("px")).unwrap();
    let small = t.literal(Value::float(8.0), Some("px")).unwrap();
    let size = t.op(Op::Select, &[tall, big, small]).unwrap();
    t.output("show", tall).unwrap();
    t.output("color", color).unwrap();
    t.output("opacity", opacity).unwrap();
    t.output("size", size).unwrap();
    t.output("ramp", h).unwrap();
    let table = FeatureTable::new(4).with(
        "height",
        Column::floats(vec![5.0, 22.0, 120.0, 0.0]).with_validity(&[true, true, true, false]),
    );
    out.push(("bands by height", t, table, vec![]));

    // A tick input: size in paper millimeters from the view's scale, and an
    // offset up by half the height.
    let mut t = Tree::new();
    let h = t.column("height", Ty::float().in_unit("m")).unwrap();
    let scale = t.uniform("view_scaleDenominator", Ty::float()).unwrap();
    let per = t.literal(Value::float(1.0 / 1024.0), Some("mm")).unwrap();
    let size = t.op(Op::Mul, &[per, scale]).unwrap();
    let half = t.number(0.5);
    let up = t.op(Op::Mul, &[h, half]).unwrap();
    let zero_m = t.literal(Value::float(0.0), Some("m")).unwrap();
    let offset = t.op(Op::Combine, &[zero_m, zero_m, up]).unwrap();
    t.output("size", size).unwrap();
    t.output("offset", offset).unwrap();
    let table = FeatureTable::new(2).with("height", Column::floats(vec![3.0, 41.5]));
    out.push((
        "a tick input and an offset",
        t,
        table,
        vec![("view_scaleDenominator", Value::float(24000.0))],
    ));
    out
}

fn evaluate_cases() -> Vec<J> {
    evaluate_inputs()
        .into_iter()
        .map(|(name, tree, table, inputs)| {
            let columns = evaluate(&tree, &table, &inputs).expect("an evaluate case runs");
            J::Obj(vec![
                ("name", s(name)),
                ("listing", s(&tree.listing())),
                ("table", table_json(&table)),
                (
                    "inputs",
                    J::Obj(inputs.iter().map(|(n, v)| (*n, value_json(v))).collect()),
                ),
                ("columns", J::Arr(columns.iter().map(column_json).collect())),
            ])
        })
        .collect()
}

fn value_json(v: &Value) -> J {
    match v {
        Value::Float(x) if x.len() == 1 => n64(x[0]),
        Value::Float(x) => arr(x.iter().copied(), n64),
        Value::Int(i) => int(*i),
        Value::Bool(b) => J::Bool(*b),
        Value::Str(x) => s(x),
        Value::Missing => J::Null,
    }
}

fn table_json(t: &FeatureTable) -> J {
    J::Obj(vec![
        ("rows", int(t.rows as i64)),
        (
            "columns",
            J::Arr(
                t.columns
                    .iter()
                    .map(|(name, c)| {
                        let values = match &c.data {
                            cesium_style_tree::ColumnData::Float { lanes: 1, values } => values
                                .iter()
                                .enumerate()
                                .map(|(i, v)| if c.present(i) { n64(*v) } else { J::Null })
                                .collect(),
                            _ => panic!("the vectors' tables hold one-lane float columns only"),
                        };
                        J::Obj(vec![("name", s(name)), ("values", J::Arr(values))])
                    })
                    .collect(),
            ),
        ),
    ])
}

/// The warp case's tree: scales east and north by a route's `strength` and
/// shifts up by a constant, as a stand-in for a route's warp.
pub fn warp_tree() -> Tree {
    let mut t = Tree::new();
    let p = t.column(POSITION, Ty::floatn(3).in_unit("m")).unwrap();
    let k = t.uniform("route_strength", Ty::float()).unwrap();
    let z = t.op(Op::Extract(2), &[p]).unwrap();
    let x = t.op(Op::Extract(0), &[p]).unwrap();
    let y = t.op(Op::Extract(1), &[p]).unwrap();
    let kx = t.op(Op::Mul, &[x, k]).unwrap();
    let ky = t.op(Op::Mul, &[y, k]).unwrap();
    let lift = t.literal(Value::float(2.5), Some("m")).unwrap();
    let kz = t.op(Op::Add, &[z, lift]).unwrap();
    let out = t.op(Op::Combine, &[kx, ky, kz]).unwrap();
    t.output(POSITION, out).unwrap();
    t
}

fn warp_case() -> J {
    let tree = warp_tree();
    let positions = [[0.0, 0.0, 0.0], [10.0, -4.0, 1.0], [1000.5, 2000.25, -3.0]];
    let inputs = [("route_strength", Value::float(1.5))];
    let out = warp(&tree, &positions, &inputs).expect("the warp case runs");
    J::Obj(vec![
        (
            "name",
            s("a route's warp stand-in: east and north scaled by its strength, lifted 2.5 m"),
        ),
        ("listing", s(&tree.listing())),
        ("inputs", J::Obj(vec![("route_strength", n64(1.5))])),
        ("positions", arr(positions, |p| arr(p, n32))),
        ("warped", arr(out, |p| arr(p, n32))),
    ])
}

fn frame_json(f: &SetFrame) -> J {
    J::Obj(vec![
        ("east", arr(f.east, n64)),
        ("north", arr(f.north, n64)),
        ("up", arr(f.up, n64)),
    ])
}

/// A tangent frame turned 90 degrees about up: east is the set's +y, north
/// its −x. Every component is 0 or ±1, so both sides use it exactly.
pub const TURNED: SetFrame = SetFrame {
    east: [0.0, 1.0, 0.0],
    north: [-1.0, 0.0, 0.0],
    up: [0.0, 0.0, 1.0],
};

fn billboard_json(b: &Billboard) -> J {
    J::Obj(vec![
        ("anchor", arr(b.anchor, n32)),
        ("set", int(b.set)),
        ("row", int(b.row)),
        (
            "size",
            if b.size == crate::formats::F16_NONE {
                J::Null
            } else {
                n64(f16_value(b.size))
            },
        ),
        ("unit", s(b.unit.tree_unit())),
        ("mode", int(b.mode)),
        ("angles", arr(b.angles, n32)),
        ("pivot", arr(b.pivot, int)),
        ("color", arr(b.color, int)),
        (
            "picture",
            match b.picture {
                Picture::Image(i) => J::Obj(vec![("image", int(i))]),
                Picture::GlyphRun(i) => J::Obj(vec![("glyph_run", int(i))]),
            },
        ),
        ("opacity", int(b.opacity)),
        ("visible", J::Bool(b.visible)),
        ("candidate", int(b.candidate)),
    ])
}

fn decal_json(d: &Decal) -> J {
    J::Obj(vec![
        ("center", arr(d.center, n32)),
        ("set", int(d.set)),
        ("row", int(d.row)),
        ("half_extents", arr(d.half_extents, n32)),
        ("heading", n32(d.heading)),
        (
            "fill",
            match d.fill {
                Fill::Color(c) => J::Obj(vec![("color", arr(c, int))]),
                Fill::Pattern(i) => J::Obj(vec![("pattern", int(i))]),
            },
        ),
        ("opacity", int(d.opacity)),
        ("visible", J::Bool(d.visible)),
        ("order", int(d.order)),
    ])
}

fn buffer_json(b: &ShapeBuffer) -> J {
    let records = (0..b.count as usize)
        .map(|i| match b.kind {
            ShapeKind::Billboard => billboard_json(&Billboard::from_words(b.record(i)).unwrap()),
            ShapeKind::Decal => decal_json(&Decal::from_words(b.record(i)).unwrap()),
        })
        .collect();
    J::Obj(vec![
        ("kind", s(b.kind.name())),
        ("words", words(&b.to_words())),
        ("records", J::Arr(records)),
    ])
}

fn elements_json(e: &Elements) -> J {
    match e {
        Elements::Points { positions, rows } => J::Obj(vec![
            ("points", arr(positions.iter(), |p| arr(*p, n32))),
            ("rows", words(rows)),
        ]),
        Elements::Lines {
            positions,
            starts,
            rows,
        } => J::Obj(vec![
            ("lines", arr(positions.iter(), |p| arr(*p, n32))),
            ("starts", words(starts)),
            ("rows", words(rows)),
        ]),
    }
}

fn generator_json(g: &Generator) -> J {
    match g {
        Generator::AtPoint => J::Obj(vec![("at_point", J::Bool(true))]),
        Generator::LineMiddle => J::Obj(vec![("line_middle", J::Bool(true))]),
        Generator::AlongLine { spacing, start } => J::Obj(vec![(
            "along_line",
            J::Obj(vec![("spacing", n64(*spacing)), ("start", n64(*start))]),
        )]),
    }
}

fn counts_json(counts: &[ElementCount]) -> J {
    J::Arr(
        counts
            .iter()
            .map(|c| J::Obj(vec![("written", int(c.written)), ("beyond", int(c.beyond))]))
            .collect(),
    )
}

fn generate_case(name: &str, params: GenerateParams, elements: Elements, frame: &SetFrame) -> J {
    let counts = count_items(&params, elements).expect("a generate case counts");
    let out = generate(&params, elements, frame).expect("a generate case runs");
    J::Obj(vec![
        ("name", s(name)),
        ("generator", generator_json(&params.generator)),
        ("kind", s(params.kind.name())),
        ("capacity", int(params.capacity)),
        ("set", int(params.set)),
        ("frame", frame_json(frame)),
        ("elements", elements_json(&elements)),
        ("counts", counts_json(&counts)),
        ("items", buffer_json(&out)),
    ])
}

/// A case of passes 2 and 3 alone, from the counts given: what a kernel's
/// third pass writes when another pass 1 counted more than the line holds.
fn write_items_case(
    name: &str,
    params: GenerateParams,
    elements: Elements,
    frame: &SetFrame,
    counts: &[ElementCount],
) -> J {
    let out = write_items(&params, elements, frame, counts).expect("a write_items case runs");
    J::Obj(vec![
        ("name", s(name)),
        ("generator", generator_json(&params.generator)),
        ("kind", s(params.kind.name())),
        ("capacity", int(params.capacity)),
        ("set", int(params.set)),
        ("frame", frame_json(frame)),
        ("elements", elements_json(&elements)),
        ("counts_given", counts_json(counts)),
        ("items", buffer_json(&out)),
    ])
}

fn generate_cases() -> Vec<J> {
    let points = [[1.5, -2.0, 0.25], [100.0, 200.0, 300.0], [-7.0, 0.0, 1.0e5]];
    // A bent line (off the axes, so no heading sits on atan2's branch cut),
    // a short one, and one of a single vertex.
    let lines = [
        [0.0, 0.0, 0.0],
        [30.0, 4.0, 0.0],
        [30.0, 24.0, 5.0],
        [-5.0, -5.0, 0.0],
        [-5.0, -1.0, 0.0],
        [9.0, 9.0, 9.0],
    ];
    let line_elements = Elements::Lines {
        positions: &lines,
        starts: &[0, 3, 5, 6],
        rows: &[3, 4, 5],
    };
    let along = Generator::AlongLine {
        spacing: 7.5,
        start: 2.25,
    };
    vec![
        generate_case(
            "a billboard at each point",
            GenerateParams {
                generator: Generator::AtPoint,
                kind: ShapeKind::Billboard,
                capacity: 4,
                set: 2,
            },
            Elements::Points {
                positions: &points,
                rows: &[10, 11, 12],
            },
            &SetFrame::LOCAL,
        ),
        generate_case(
            "billboards along lines, headings in a turned frame",
            GenerateParams {
                generator: along,
                kind: ShapeKind::Billboard,
                capacity: 16,
                set: 1,
            },
            line_elements,
            &TURNED,
        ),
        generate_case(
            "decals along lines, past the capacity",
            GenerateParams {
                generator: along,
                kind: ShapeKind::Decal,
                capacity: 4,
                set: 1,
            },
            line_elements,
            &SetFrame::LOCAL,
        ),
        generate_case(
            "a label anchor at each line's middle",
            GenerateParams {
                generator: Generator::LineMiddle,
                kind: ShapeKind::Billboard,
                capacity: 4,
                set: 1,
            },
            line_elements,
            &SetFrame::LOCAL,
        ),
        generate_case(
            "zero-length segments stepped over (first, middle and last), an item on a vertex (the segment before it), a vertical segment (heading 0) and one due south (heading pi)",
            GenerateParams {
                generator: Generator::AlongLine {
                    spacing: 5.0,
                    start: 0.0,
                },
                kind: ShapeKind::Billboard,
                capacity: 8,
                set: 1,
            },
            Elements::Lines {
                positions: &STEPPED,
                starts: &[0, 7],
                rows: &[8],
            },
            &SetFrame::LOCAL,
        ),
        generate_case(
            "the 64-item cap: line 0 makes 100 items, writes 64 and counts 36 beyond; line 1 writes its 3 after them",
            GenerateParams {
                generator: Generator::AlongLine {
                    spacing: 1.0,
                    start: 0.5,
                },
                kind: ShapeKind::Billboard,
                capacity: 70,
                set: 1,
            },
            Elements::Lines {
                positions: &CAPPED,
                starts: &[0, 2, 4],
                rows: &[0, 1],
            },
            &SetFrame::LOCAL,
        ),
        write_items_case(
            "passes 2 and 3 given a count one past what the line holds: the item past the end sits at the end, with the last nonzero segment's heading",
            GenerateParams {
                generator: Generator::AlongLine {
                    spacing: 4.0,
                    start: 0.0,
                },
                kind: ShapeKind::Decal,
                capacity: 8,
                set: 1,
            },
            Elements::Lines {
                positions: &PAST_END,
                starts: &[0, 4],
                rows: &[9],
            },
            &TURNED,
            &[ElementCount {
                written: 5,
                beyond: 0,
            }],
        ),
    ]
}

/// A line with zero-length segments first, in the middle and last: east
/// 10 m, straight up 6 m, then south 8 m along the set's −y. Items every
/// 5 m from 0 land at 0 and 5 (east), 10 (on the vertex: east), 15 (up) and
/// 20 (south).
const STEPPED: [[f32; 3]; 7] = [
    [0.0, 0.0, 0.0],
    [0.0, 0.0, 0.0],
    [10.0, 0.0, 0.0],
    [10.0, 0.0, 0.0],
    [10.0, 0.0, 6.0],
    [10.0, -8.0, 6.0],
    [10.0, -8.0, 6.0],
];

/// Two lines: 100 m east, and 3 m north.
const CAPPED: [[f32; 3]; 4] = [
    [0.0, 0.0, 0.0],
    [100.0, 0.0, 0.0],
    [0.0, 5.0, 0.0],
    [0.0, 8.0, 0.0],
];

/// 6 m along the set's +x, then 6 m along its +y, then a zero-length
/// segment: 12 m, so items every 4 m from 0 are four (0, 4, 8, 12); a fifth
/// given sits at the end.
const PAST_END: [[f32; 3]; 4] = [
    [0.0, 0.0, 0.0],
    [6.0, 0.0, 0.0],
    [6.0, 6.0, 0.0],
    [6.0, 6.0, 0.0],
];

fn aggregate_case(
    name: &str,
    binning: Binning,
    positions: &[[f32; 3]],
    rows: &[u32],
    capacity: u32,
) -> J {
    let a = aggregate(&binning, positions, rows, &SetFrame::LOCAL, 6, capacity)
        .expect("an aggregate case runs");
    let binning_json = match binning {
        Binning::Screen { view, cell } => J::Obj(vec![(
            "screen",
            J::Obj(vec![
                ("view_projection", arr(view.view_projection, n64)),
                ("set_offset", arr(view.set_offset, n64)),
                ("viewport", arr(view.viewport, n64)),
                ("cell", n64(cell)),
            ]),
        )]),
        Binning::Ground {
            origin,
            cell,
            cols,
            rows,
        } => J::Obj(vec![(
            "ground",
            J::Obj(vec![
                ("origin", arr(origin, n64)),
                ("cell", n64(cell)),
                ("cols", int(cols)),
                ("rows", int(rows)),
            ]),
        )]),
    };
    J::Obj(vec![
        ("name", s(name)),
        ("binning", binning_json),
        ("frame", frame_json(&SetFrame::LOCAL)),
        ("set", int(6)),
        ("capacity", int(capacity)),
        ("points", arr(positions.iter(), |p| arr(*p, n32))),
        ("rows", words(rows)),
        ("cols", int(a.cols)),
        ("grid_rows", int(a.rows)),
        ("counts", words(&a.counts)),
        ("representatives", words(&a.representatives)),
        ("outside", int(a.outside)),
        ("shapes", buffer_json(&a.shapes)),
        ("shape_counts", words(&a.shape_counts)),
    ])
}

/// A perspective view: 90 degrees vertical, aspect 2, near 1 m, far 1000 m,
/// looking down −z from the render origin, in WebGPU's clip space. Its
/// entries are values `float32` holds exactly.
pub fn perspective_view() -> View {
    let (n, f) = (1.0, 1000.0);
    let a = f / (n - f);
    let a = a as f32 as f64;
    let b = (n * f / (n - f)) as f32 as f64;
    View {
        view_projection: [
            0.5, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, a, -1.0, 0.0, 0.0, b, 0.0,
        ],
        set_offset: [0.0, 0.0, -100.0],
        viewport: [400.0, 200.0],
    }
}

fn aggregate_cases() -> Vec<J> {
    let ground = [
        [3.0, 3.0, 0.0],
        [17.0, 4.0, 2.0],
        [5.0, 6.0, 0.0],
        [44.0, 25.0, 0.0],
        [-3.0, 1.0, 0.0],
        [11.0, 2.0, 0.0],
        [8.0, 8.0, 50.0],
        [25.0, 25.0, 0.0],
    ];
    let screen = [
        [0.0, 0.0, 0.0],
        [-150.0, 80.0, 0.0],
        [10.0, 10.0, 0.0],
        [190.0, -95.0, 0.0],
        [0.0, 0.0, 200.0],
        [400.0, 0.0, 0.0],
        [-12.0, -40.0, 50.0],
    ];
    vec![
        aggregate_case(
            "ground cells of 10 m, one point outside, a capacity one short",
            Binning::Ground {
                origin: [0.0, 0.0],
                cell: 10.0,
                cols: 5,
                rows: 3,
            },
            &ground,
            &[20, 21, 22, 23, 24, 25, 26, 27],
            3,
        ),
        aggregate_case(
            "screen cells of 64 px through a perspective view, points behind the eye and outside it",
            Binning::Screen {
                view: perspective_view(),
                cell: 64.0,
            },
            &screen,
            &[30, 31, 32, 33, 34, 35, 36],
            16,
        ),
    ]
}

fn attribute_columns() -> Vec<AttributeColumn> {
    vec![
        AttributeColumn::write(
            Attribute::Show,
            None,
            &[
                AttributeValue::Show(Some(true)),
                AttributeValue::Show(Some(false)),
                AttributeValue::Show(None),
            ],
        )
        .unwrap(),
        AttributeColumn::write(
            Attribute::Color,
            None,
            &[
                AttributeValue::Color(Some([1.0, 0.5, 0.0, 1.0])),
                AttributeValue::Color(Some([0.0, 0.0, 1.0, 0.25])),
                AttributeValue::Color(None),
            ],
        )
        .unwrap(),
        AttributeColumn::write(
            Attribute::Opacity,
            None,
            &[
                AttributeValue::Opacity(Some(0.75)),
                AttributeValue::Opacity(Some(1.0)),
                AttributeValue::Opacity(None),
            ],
        )
        .unwrap(),
        AttributeColumn::write(
            Attribute::Size,
            Some(SizeUnit::PaperMillimeters),
            &[
                AttributeValue::Size(Some(4.5)),
                AttributeValue::Size(None),
                AttributeValue::Size(Some(2.0)),
            ],
        )
        .unwrap(),
        AttributeColumn::write(
            Attribute::Offset,
            None,
            &[
                AttributeValue::Offset(Some([1.0, -1.0, 3.5])),
                AttributeValue::Offset(None),
                AttributeValue::Offset(Some([0.0, 0.0, -0.5])),
            ],
        )
        .unwrap(),
    ]
}

fn emit_items(kind: ShapeKind) -> ShapeBuffer {
    let mut buf = ShapeBuffer::new(kind, 5).unwrap();
    let items = [
        ([10.0, 20.0, 30.0], 0, 0.5f32),
        ([-4.0, 0.0, 2.0], 1, 0.0),
        ([0.0, 0.0, 0.0], 2, -1.25),
        ([7.0, 7.0, 7.0], 9, 3.0),
    ];
    for (anchor, row, heading) in items {
        match kind {
            ShapeKind::Billboard => buf.push(&Billboard::item(anchor, 3, row, heading).to_words()),
            ShapeKind::Decal => buf.push(&Decal::item(anchor, 3, row, heading).to_words()),
        }
    }
    buf.dropped = 2;
    buf
}

fn emit_terrain() -> [TerrainSample; 4] {
    [
        TerrainSample {
            height_delta: -30.0,
            slope_east: 0.125,
            slope_north: -0.5,
            valid: true,
        },
        TerrainSample::NONE,
        TerrainSample {
            height_delta: 12.75,
            slope_east: 0.0,
            slope_north: 1.0,
            valid: true,
        },
        TerrainSample {
            height_delta: 1.0,
            slope_east: 2.0,
            slope_north: 0.0,
            valid: true,
        },
    ]
}

fn emit_collision() -> [u32; 4] {
    [
        CollisionResult {
            shown: true,
            candidate: 1,
            opacity: 255,
        }
        .to_word(),
        CollisionResult {
            shown: true,
            candidate: 0,
            opacity: 128,
        }
        .to_word(),
        CollisionResult {
            shown: false,
            candidate: 3,
            opacity: 64,
        }
        .to_word(),
        CollisionResult {
            shown: true,
            candidate: 0,
            opacity: 200,
        }
        .to_word(),
    ]
}

fn style_json(style: &Style) -> J {
    let height = |h: HeightReference| {
        s(match h {
            HeightReference::Absolute => "absolute",
            HeightReference::ClampToTerrain => "clamp_to_terrain",
        })
    };
    match style {
        Style::Billboard(b) => J::Obj(vec![(
            "billboard",
            J::Obj(vec![
                ("mode", int(b.mode.code())),
                ("angles", arr(b.angles, n64)),
                ("pivot", arr(b.pivot, n64)),
                (
                    "picture",
                    match b.picture {
                        Picture::Image(i) => J::Obj(vec![("image", int(i))]),
                        Picture::GlyphRun(i) => J::Obj(vec![("glyph_run", int(i))]),
                    },
                ),
                ("height", height(b.height)),
            ]),
        )]),
        Style::Decal(d) => J::Obj(vec![(
            "decal",
            J::Obj(vec![
                ("half_extents", arr(d.half_extents, n64)),
                ("heading", n64(d.heading)),
                ("pattern", d.pattern.map_or(J::Null, int)),
                ("order", int(d.order)),
                ("height", height(d.height)),
            ]),
        )]),
    }
}

fn emit_case(name: &str, style: Style, frame: &SetFrame, collision: bool, terrain: bool) -> J {
    let kind = match style {
        Style::Billboard(_) => ShapeKind::Billboard,
        Style::Decal(_) => ShapeKind::Decal,
    };
    let items = emit_items(kind);
    let columns = attribute_columns();
    let c = emit_collision();
    let t = emit_terrain();
    let out = emit(
        &style,
        &EmitInputs {
            items: &items,
            attributes: &columns,
            collision: collision.then_some(&c[..]),
            terrain: terrain.then_some(&t[..]),
            frame,
        },
    )
    .expect("an emit case runs");
    J::Obj(vec![
        ("name", s(name)),
        ("style", style_json(&style)),
        ("frame", frame_json(frame)),
        ("items", buffer_json(&items)),
        (
            "attributes",
            J::Arr(columns.iter().map(column_json).collect()),
        ),
        ("collision", if collision { words(&c) } else { J::Null }),
        (
            "terrain",
            if terrain {
                words(&column_words(&t))
            } else {
                J::Null
            },
        ),
        ("records", buffer_json(&out)),
    ])
}

fn emit_cases() -> Vec<J> {
    let billboard = |mode: Orientation, angles: [f64; 3], height: HeightReference| {
        Style::Billboard(BillboardStyle {
            mode,
            angles,
            pivot: [0.5, 0.0],
            picture: Picture::GlyphRun(40),
            height,
        })
    };
    vec![
        emit_case(
            "screen billboards, rotated, with collision and no terrain",
            billboard(
                Orientation::Screen,
                [0.75, 0.0, 0.0],
                HeightReference::Absolute,
            ),
            &SetFrame::LOCAL,
            true,
            false,
        ),
        emit_case(
            "upright billboards clamped to terrain, in a turned frame",
            billboard(
                Orientation::Upright,
                [0.0; 3],
                HeightReference::ClampToTerrain,
            ),
            &TURNED,
            false,
            true,
        ),
        emit_case(
            "ground billboards: heading added, slopes from terrain",
            billboard(
                Orientation::Ground,
                [0.25, 0.0, 0.0],
                HeightReference::ClampToTerrain,
            ),
            &SetFrame::LOCAL,
            true,
            true,
        ),
        emit_case(
            "fixed billboards: heading, pitch and roll",
            billboard(
                Orientation::Fixed,
                [-0.5, 0.125, 1.5],
                HeightReference::Absolute,
            ),
            &SetFrame::LOCAL,
            false,
            false,
        ),
        emit_case(
            "decals filled with the color attribute, clamped to terrain",
            Style::Decal(DecalStyle {
                half_extents: [25.0, 5.5, 100.0],
                heading: 0.5,
                pattern: None,
                order: 3,
                height: HeightReference::ClampToTerrain,
            }),
            &SetFrame::LOCAL,
            true,
            true,
        ),
        emit_case(
            "decals filled with a pattern",
            Style::Decal(DecalStyle {
                half_extents: [1.0, 1.0, 1.0],
                heading: 0.0,
                pattern: Some(77),
                order: 65535,
                height: HeightReference::Absolute,
            }),
            &TURNED,
            false,
            false,
        ),
    ]
}

/// The terrain case's grid: 4 by 3 samples, 8 m apart, from east −8 m and
/// north −4 m, with heights that aren't a plane.
pub fn terrain_grid() -> HeightGrid {
    let heights = vec![
        10.0, 11.0, 13.0, 16.0, //
        10.5, 12.0, 14.5, 18.0, //
        11.0, 13.5, 17.0, 21.5,
    ];
    HeightGrid::new(4, 3, [-8.0, -4.0], [8.0, 8.0], heights).unwrap()
}

fn terrain_case() -> J {
    let grid = terrain_grid();
    let anchors = [
        [-8.0, -4.0, 0.0],
        [1.0, 1.0, 2.0],
        [13.0, 9.0, 30.0],
        [16.0, 12.0, 0.0],
        [-3.0, 7.5, 12.0],
        [17.0, 0.0, 0.0],
        [0.0, -4.5, 0.0],
    ];
    J::Obj(vec![
        (
            "name",
            s("bilinear samples in a turned frame: corners, inside, the far edge and two outside"),
        ),
        ("frame", frame_json(&TURNED)),
        (
            "grid",
            J::Obj(vec![
                ("cols", int(grid.cols as i64)),
                ("rows", int(grid.rows as i64)),
                ("origin", arr(grid.origin, n64)),
                ("spacing", arr(grid.spacing, n64)),
                ("heights", arr(grid.heights.iter().copied(), n32)),
            ]),
        ),
        (
            "samples",
            J::Arr(
                anchors
                    .iter()
                    .map(|a| {
                        // In the turned frame the set's (x, y) is (−north, east).
                        let anchor = [-a[1], a[0], a[2]];
                        let t = grid.sample(&TURNED, anchor);
                        J::Obj(vec![
                            ("anchor", arr(anchor, n32)),
                            ("words", words(&t.to_words())),
                            ("height_delta", n32(t.height_delta)),
                            ("slope_east", n32(t.slope_east)),
                            ("slope_north", n32(t.slope_north)),
                            ("valid", J::Bool(t.valid)),
                        ])
                    })
                    .collect(),
            ),
        ),
    ])
}

fn varying_json(v: RampVarying) -> J {
    J::Obj(vec![
        ("weighted", n64(v.weighted)),
        ("validity", n64(v.validity)),
    ])
}

fn ramp_case(name: &str, table: RampTable, values: &[f32]) -> J {
    let none = crate::formats::F32_NONE;
    let word = |v: &f32| if v.is_nan() { none } else { v.to_bits() };
    // Triangles of three vertices' words, and barycentric weights in each.
    let (a, b, c) = (word(&values[2]), word(&values[6]), none);
    let triangles: [([u32; 3], [f64; 3]); 4] = [
        ([a, b, c], [0.5, 0.25, 0.25]),
        ([a, b, c], [0.25, 0.125, 0.625]),
        ([a, b, c], [0.375, 0.375, 0.25]),
        ([a, b, word(&values[7])], [0.25, 0.25, 0.5]),
    ];
    J::Obj(vec![
        ("name", s(name)),
        ("words", words(&table.to_words())),
        (
            "samples",
            J::Arr(
                values
                    .iter()
                    .map(|v| {
                        let w = word(v);
                        J::Obj(vec![
                            ("word", int(w)),
                            ("varying", varying_json(RampVarying::of_word(w))),
                            ("color", arr(table.sample_word(w), n64)),
                        ])
                    })
                    .collect(),
            ),
        ),
        (
            "fragments",
            J::Arr(
                triangles
                    .iter()
                    .map(|(w, bary)| {
                        let v = RampVarying::interpolate(w.map(RampVarying::of_word), *bary);
                        J::Obj(vec![
                            ("words", words(w)),
                            ("barycentric", arr(*bary, n64)),
                            ("varying", varying_json(v)),
                            ("color", arr(table.sample_fragment(v), n64)),
                        ])
                    })
                    .collect(),
            ),
        ),
    ])
}

fn ramp_cases() -> Vec<J> {
    let stops = [
        (-10.0, [0.0, 0.0, 0.5, 1.0]),
        (0.0, [0.0, 1.0, 0.0, 1.0]),
        (30.0, [1.0, 1.0, 0.0, 1.0]),
        (50.0, [1.0, 0.0, 0.0, 0.75]),
    ];
    let none = f32::from_bits(crate::formats::F32_NONE);
    // Away from the nearest table's band edges (multiples of 10 from −10).
    let values = [
        -20.0, -10.0, -3.3, 0.5, 7.0, 28.0, 31.0, 41.0, 50.0, 60.0, none,
    ];
    vec![
        ramp_case(
            "linear, clamped outside: four stops resampled to 16 entries; fragments across a triangle with a missing vertex",
            RampTable::from_stops(
                &stops,
                16,
                RampFilter::Linear,
                RampOutside::Clamp,
                [255, 0, 255, 255],
            )
            .unwrap(),
            &values,
        ),
        ramp_case(
            "nearest (6 bands), no data outside; fragments across a triangle with a missing vertex",
            RampTable::from_stops(
                &stops,
                6,
                RampFilter::Nearest,
                RampOutside::NoData,
                [0, 0, 0, 0],
            )
            .unwrap(),
            &values,
        ),
    ]
}

/// The pipeline case: lines warped, items generated along them, terrain
/// sampled at each item's slot, attributes evaluated, and records emitted
/// on the terrain, in the catalog's order.
fn pipeline_case() -> J {
    let run = || -> Result<J, StageError> {
        let lines = [
            [0.0, 0.0, 0.0],
            [40.0, 0.0, 0.0],
            [0.0, 10.0, 0.0],
            [0.0, 30.0, 4.0],
        ];
        let warped = warp(
            &warp_tree(),
            &lines,
            &[("route_strength", Value::float(0.5))],
        )?;
        let elements = Elements::Lines {
            positions: &warped,
            starts: &[0, 2, 4],
            rows: &[0, 1],
        };
        let items = generate(
            &GenerateParams {
                generator: Generator::AlongLine {
                    spacing: 6.0,
                    start: 1.0,
                },
                kind: ShapeKind::Billboard,
                capacity: 8,
                set: 0,
            },
            elements,
            &SetFrame::LOCAL,
        )?;
        let samples = sample_items(&terrain_grid(), &SetFrame::LOCAL, &items);
        let (_, tree, table, inputs) = evaluate_inputs().into_iter().next().unwrap();
        let columns = evaluate(&tree, &table, &inputs)?;
        let records = emit(
            &Style::Billboard(BillboardStyle {
                mode: Orientation::Ground,
                angles: [0.0; 3],
                pivot: [0.5, 0.5],
                picture: Picture::Image(5),
                height: HeightReference::ClampToTerrain,
            }),
            &EmitInputs {
                items: &items,
                attributes: &columns,
                collision: None,
                terrain: Some(&samples),
                frame: &SetFrame::LOCAL,
            },
        )?;
        Ok(J::Obj(vec![
            (
                "name",
                s(
                    "warp, generate along lines, sample the terrain case's grid at each item, evaluate 'bands by height', emit ground billboards clamped to terrain",
                ),
            ),
            ("lines", arr(lines, |p| arr(p, n32))),
            ("warped", arr(warped.iter(), |p| arr(*p, n32))),
            ("items", buffer_json(&items)),
            ("terrain", words(&column_words(&samples))),
            ("records", buffer_json(&records)),
        ]))
    };
    run().expect("the pipeline case runs")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::formats::{ATTRIBUTES_LAYOUT, ATTRIBUTES_VERSION};

    #[test]
    fn the_record_names_every_layout_once() {
        let r = record();
        for (name, _) in LAYOUTS {
            assert_eq!(r.matches(&format!("\"{name}\"")).count(), 1, "{name}");
        }
        assert!(r.contains(&format!(
            "\"{ATTRIBUTES_LAYOUT}\": \"{ATTRIBUTES_VERSION}\""
        )));
    }
}
