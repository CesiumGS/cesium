//! The WGSL writer (`docs/design/wgsl-input.md`, section 6.3): one function
//! per output, non-uniform inputs as parameters the engine's glue fills,
//! literals as a uniform array of `vec4f` slots, and per-feature reads
//! through the declared tables, each clamped to its table.
//!
//! It writes no loop, and every index is constant or clamped where it is
//! written, so its output passes section 4.2's checks 4 and 5; the shader
//! module's tests run every readback case's module through naga and those
//! checks (`crates/shader/tests/style_tree_output.rs`), and CS-58 runs them
//! again at run time (CS-1686 A).

use std::fmt::Write as _;

use crate::eval::EvalError;
use crate::table::{BitSet, ColumnData, FeatureTable, NO_STRING};
use crate::tree::{Tree, TreeError};
use crate::types::{Base, Rate, Ty, Value};
use crate::write::{self, SlotSource, TableKind, WriteOptions, Written};

/// WGSL for `tree`: the uniform block, the tables, and one function per
/// output (`<prefix>out_<name>`, and `<prefix>out_<name>_present` for an
/// output that may be missing).
pub fn write_wgsl(tree: &Tree, options: &WriteOptions) -> Result<Written, TreeError> {
    write::write(tree, options)
}

/// The uniform block's contents for `written`: four float32 lanes per slot.
/// A uniform input's value comes from `uniforms`; a literal's from the tree.
/// A bool is 0 or 1, an int its value, and a string its id in `table` (−1
/// when the table has no such string).
pub fn pack_uniforms(
    tree: &Tree,
    written: &Written,
    table: &FeatureTable,
    uniforms: &[(&str, Value)],
) -> Result<Vec<f32>, EvalError> {
    let mut out = vec![0.0f32; written.uniforms.len() * 4];
    for slot in &written.uniforms {
        let value = match &slot.source {
            SlotSource::Literal(i) => tree.literals()[*i as usize].clone(),
            SlotSource::Input(name) => uniforms
                .iter()
                .find(|(n, _)| n == name)
                .map(|(_, v)| v.clone())
                .ok_or_else(|| EvalError(format!("uniform '{name}' has no value")))?,
        };
        let lanes: Vec<f32> = match value {
            Value::Bool(b) => vec![if b { 1.0 } else { 0.0 }],
            Value::Int(i) => vec![i as f32],
            Value::Float(v) => v.iter().map(|&x| x as f32).collect(),
            Value::Str(s) => vec![gpu_id(table.string_id(&s)) as f32],
            Value::Missing => return Err(EvalError("a uniform slot can't be missing".into())),
        };
        let at = slot.index as usize * 4;
        out[at..at + lanes.len()].copy_from_slice(&lanes);
    }
    Ok(out)
}

/// A string id as the GPU holds it: an `i32`, with −1 for no string.
pub fn gpu_id(id: u32) -> i32 {
    if id == NO_STRING { -1 } else { id as i32 }
}

/// One storage buffer's contents.
#[derive(Clone, Debug, PartialEq)]
pub enum TableData {
    F32(Vec<f32>),
    I32(Vec<i32>),
    U32(Vec<u32>),
}

/// Each table binding's contents from `table`, in `written.tables`' order.
/// A buffer has at least one element (an empty binding isn't allowed).
pub fn pack_tables(written: &Written, table: &FeatureTable) -> Result<Vec<TableData>, EvalError> {
    written
        .tables
        .iter()
        .map(|t| {
            let column = table.column(&t.column).ok_or_else(|| {
                EvalError(format!("the feature table has no column '{}'", t.column))
            })?;
            if t.validity {
                let bits = column
                    .valid
                    .clone()
                    .unwrap_or_else(|| BitSet::full(table.rows));
                return Ok(TableData::U32(bits.to_u32_words()));
            }
            Ok(match (&column.data, t.kind) {
                (ColumnData::Float { values, .. }, TableKind::Floats(_)) => {
                    let mut v: Vec<f32> = values.iter().map(|&x| x as f32).collect();
                    if v.is_empty() {
                        v.push(0.0);
                    }
                    TableData::F32(v)
                }
                (ColumnData::Int(v), TableKind::Ints) => {
                    TableData::I32(if v.is_empty() { vec![0] } else { v.clone() })
                }
                (ColumnData::Str(v), TableKind::Ints) => {
                    let mut ids: Vec<i32> = v.iter().map(|&id| gpu_id(id)).collect();
                    if ids.is_empty() {
                        ids.push(-1);
                    }
                    TableData::I32(ids)
                }
                (ColumnData::Bool(b), TableKind::Bits) => TableData::U32(b.to_u32_words()),
                _ => {
                    return Err(EvalError(format!(
                        "column '{}' doesn't match its binding",
                        t.column
                    )));
                }
            })
        })
        .collect()
}

/// Lanes one output takes in a readback row: its value's lanes, and one more
/// for its presence when it may be missing.
pub fn readback_lanes(ty: &Ty) -> usize {
    ty.lanes() + usize::from(ty.missing)
}

/// A compute module for the readback suite around `write_wgsl`'s functions:
/// one invocation per feature, every output's lanes written row by row into
/// one `array<f32>` (bools and presences as 0 or 1, ints and string ids as
/// their value), at the binding after the tables. Refused for a tree with
/// vertex or fragment inputs: a readback compares with the CPU, which has
/// neither.
pub fn readback_kernel(
    tree: &Tree,
    options: &WriteOptions,
) -> Result<(Written, String, u32, usize), TreeError> {
    if let Some(input) = tree
        .inputs()
        .iter()
        .find(|i| matches!(i.rate, Rate::Vertex | Rate::Fragment))
    {
        return Err(TreeError(format!(
            "the readback kernel has no {} input for '{}'",
            input.rate, input.name
        )));
    }
    let written = write_wgsl(tree, options)?;
    let p = &options.prefix;
    let out = format!("{p}k_out");
    let out_binding = written.tables.last().map_or(
        options.first_binding + u32::from(!written.uniforms.is_empty()),
        |t| t.binding + 1,
    );
    let stride: usize = written
        .functions
        .iter()
        .map(|f| readback_lanes(&f.ty))
        .sum();
    let mut code = written.code.clone();
    let _ = writeln!(
        code,
        "@group({}) @binding({out_binding}) var<storage, read_write> {out}: array<f32>;",
        options.group
    );
    let _ = writeln!(
        code,
        "@compute @workgroup_size(64) fn {p}k_main(@builtin(global_invocation_id) gid: vec3u) {{"
    );
    let _ = writeln!(code, "  let i = gid.x;");
    let _ = writeln!(
        code,
        "  if (i >= arrayLength(&{out}) / {stride}u) {{ return; }}"
    );
    let mut lane = 0usize;
    let store = |code: &mut String, lane: usize, value: String| {
        let _ = writeln!(
            code,
            "  {out}[min(i * {stride}u + {lane}u, arrayLength(&{out}) - 1u)] = {value};"
        );
    };
    for (n, f) in written.functions.iter().enumerate() {
        let args: Vec<&str> = f.params.iter().map(|_| "i").collect();
        let _ = writeln!(code, "  let r{n} = {}({});", f.function, args.join(", "));
        match f.ty.base {
            Base::Float(1) => store(&mut code, lane, format!("r{n}")),
            Base::Float(k) => {
                for j in 0..k as usize {
                    store(&mut code, lane + j, format!("r{n}.{}", &"xyzw"[j..j + 1]));
                }
            }
            Base::Bool => store(&mut code, lane, format!("select(0.0, 1.0, r{n})")),
            Base::Int | Base::Str => store(&mut code, lane, format!("f32(r{n})")),
        }
        lane += f.ty.lanes();
        if let Some(presence) = &f.presence {
            store(
                &mut code,
                lane,
                format!("select(0.0, 1.0, {presence}({}))", args.join(", ")),
            );
            lane += 1;
        }
    }
    code.push_str("}\n");
    Ok((written, code, out_binding, stride))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ops::Op;
    use crate::table::Column;

    fn style() -> Tree {
        let mut t = Tree::new();
        let h = t
            .column("height", Ty::float().in_unit("m").maybe_missing())
            .unwrap();
        let k = t.literal(Value::float(10.0), Some("m")).unwrap();
        let tall = t.op(Op::Gt, &[h, k]).unwrap();
        let kind = t.column("kind", Ty::string()).unwrap();
        let tower = t.literal(Value::Str("tower".into()), None).unwrap();
        let is_tower = t.op(Op::Eq, &[kind, tower]).unwrap();
        let show = t.op(Op::Or, &[tall, is_tower]).unwrap();
        t.output("show", show).unwrap();
        let c = t.column("color", Ty::floatn(3)).unwrap();
        let half = t.literal(Value::float(0.5), None).unwrap();
        let v = t.op(Op::Combine, &[half, half, half]).unwrap();
        let mixed = t.op(Op::Mul, &[c, v]).unwrap();
        t.output("color", mixed).unwrap();
        t
    }

    #[test]
    fn writes_one_function_per_output_with_clamped_reads() {
        let w = write_wgsl(&style(), &WriteOptions::default()).unwrap();
        let names: Vec<&str> = w.functions.iter().map(|f| f.function.as_str()).collect();
        assert_eq!(names, ["style_out_show", "style_out_color"]);
        assert_eq!(
            w.functions[0].presence.as_deref(),
            Some("style_out_show_present")
        );
        assert!(
            w.code
                .contains("fn style_out_show(style_feature: u32) -> bool {"),
            "{}",
            w.code
        );
        assert!(
            w.code
                .contains("style_t_height[min(style_feature, arrayLength(&style_t_height) - 1u)]")
        );
        assert!(w.code.contains(
            "style_t_color[min(style_feature * 3u + 2u, arrayLength(&style_t_color) - 1u)]"
        ));
        assert!(
            w.code
                .contains("struct style_Uniforms { k: array<vec4f, 3> }")
        );
        assert!(!w.code.contains("loop") && !w.code.contains("for ") && !w.code.contains("while"));
        let bindings: Vec<(u32, &str, bool)> = w
            .tables
            .iter()
            .map(|t| (t.binding, t.column.as_str(), t.validity))
            .collect();
        assert_eq!(
            bindings,
            [
                (1, "height", false),
                (2, "height", true),
                (3, "kind", false),
                (4, "color", false)
            ]
        );
    }

    #[test]
    fn packs_uniforms_and_tables() {
        let tree = style();
        let w = write_wgsl(&tree, &WriteOptions::default()).unwrap();
        let mut table = FeatureTable::new(2);
        let tower = table.intern("tower");
        let table = table
            .with(
                "height",
                Column::floats(vec![1.0, 20.0]).with_validity(&[true, false]),
            )
            .with("kind", Column::strings(vec![tower, tower]))
            .with(
                "color",
                Column::vectors(3, vec![1.0, 0.5, 0.25, 0.0, 0.0, 0.0]),
            );
        let u = pack_uniforms(&tree, &w, &table, &[]).unwrap();
        assert_eq!(&u[0..1], &[10.0]);
        assert_eq!(&u[4..5], &[tower as f32]);
        assert_eq!(&u[8..9], &[0.5]);
        let t = pack_tables(&w, &table).unwrap();
        assert_eq!(t[1], TableData::U32(vec![1]));
        assert_eq!(t[2], TableData::I32(vec![0, 0]));
        let mut other = FeatureTable::new(0);
        other.intern("house");
        assert_eq!(pack_uniforms(&tree, &w, &other, &[]).unwrap()[4], -1.0);
    }

    #[test]
    fn refuses_a_constant_wgsl_cannot_write() {
        let mut t = Tree::new();
        let zero = t.number(0.0);
        let inf = t.op(Op::Log, &[zero]).unwrap();
        let x = t.column("x", Ty::float()).unwrap();
        let y = t.op(Op::Add, &[x, inf]).unwrap();
        t.output("y", y).unwrap();
        let err = write_wgsl(&t, &WriteOptions::default()).unwrap_err();
        assert!(
            err.0.contains("output 'y'") && err.0.contains("-inf"),
            "{err}"
        );
    }

    #[test]
    fn writes_the_kernel_with_a_clamped_store_per_lane() {
        let (w, code, binding, stride) =
            readback_kernel(&style(), &WriteOptions::default()).unwrap();
        assert_eq!(binding, 5);
        assert_eq!(stride, 2 + 3);
        assert_eq!(w.functions.len(), 2);
        assert_eq!(code.matches("arrayLength(&style_k_out) - 1u)]").count(), 5);
        let mut t = Tree::new();
        let uv = t.input("uv", Ty::floatn(2), Rate::Fragment).unwrap();
        t.output("uv", uv).unwrap();
        assert!(
            readback_kernel(&t, &WriteOptions::default())
                .unwrap_err()
                .0
                .contains("'uv'")
        );
    }
}
