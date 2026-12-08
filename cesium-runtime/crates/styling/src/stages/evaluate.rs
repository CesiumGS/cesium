//! `evaluate`: runs a compiled style over a set's elements and writes its
//! attribute columns (the catalog's section 1.3).
//!
//! The CPU form is the style tree's column evaluator, in binary64, then each
//! output rounded into its attribute's format. The GPU form is the
//! interpreter (CS-1908's program, CS-1911's kernel), which computes in
//! float32 and rounds the same way.
//!
//! What it reads: the set's columns (the content's properties and the
//! per-feature state, CS-1108), and the tick inputs as the tree's uniform
//! inputs. A tick input that CS-1206 declares as `camera.viewportSize` is
//! the tree's uniform `camera_viewportSize`: the tree's names have no dots.
//!
//! What it writes: one attribute column per output the style names, in the
//! order of `formats::ATTRIBUTES`. An output's name is its attribute's, and
//! its type is fixed per attribute: `show` a bool, `color` a float4 with no
//! unit, `opacity` a float with no unit, `size` a float in `px`, `mm` or `m`,
//! `offset` a float3 in `m`, `ramp` a float in any unit.

use cesium_style_tree::eval::Uniforms;
use cesium_style_tree::{Base, Column, ColumnData, FeatureTable, Tree};

use super::{StageError, refuse};
use crate::formats::{Attribute, AttributeColumn, AttributeValue, SizeUnit};

/// The attribute columns a style writes over `table`, at the tick inputs
/// `inputs`. Refused, naming it: an output that is no attribute, an output
/// of another type or unit than its attribute's, and whatever the tree's
/// evaluator refuses (a column the table lacks, a uniform without a value).
pub fn evaluate(
    tree: &Tree,
    table: &FeatureTable,
    inputs: Uniforms,
) -> Result<Vec<AttributeColumn>, StageError> {
    let mut wanted: Vec<(Attribute, Option<SizeUnit>, &str)> = Vec::new();
    for (name, id) in tree.outputs() {
        let Some(attribute) = Attribute::from_name(name) else {
            return refuse(format!(
                "the style's output '{name}' is no attribute: show, color, opacity, size, offset or ramp"
            ));
        };
        let ty = &tree.node(*id).ty;
        let unit = ty.unit.as_deref();
        let size_unit = match attribute {
            Attribute::Size => match unit.and_then(SizeUnit::from_tree_unit) {
                Some(u) => Some(u),
                None => {
                    return refuse(format!(
                        "the style's size is {ty}: a size is in px, mm or m"
                    ));
                }
            },
            _ => None,
        };
        let fits = match attribute {
            Attribute::Show => ty.base == Base::Bool,
            Attribute::Color => ty.base == Base::Float(4) && unit.is_none(),
            Attribute::Opacity => ty.base == Base::Float(1) && unit.is_none(),
            Attribute::Size | Attribute::Ramp => ty.base == Base::Float(1),
            Attribute::Offset => ty.base == Base::Float(3) && unit == Some("m"),
        };
        if !fits {
            return refuse(format!(
                "the style's {name} is {ty}, which isn't the {name} attribute's type"
            ));
        }
        wanted.push((attribute, size_unit, name));
    }
    wanted.sort_by_key(|(a, _, _)| a.code());
    let names: Vec<&str> = wanted.iter().map(|(_, _, n)| *n).collect();
    let columns =
        cesium_style_tree::evaluate(tree, table, inputs, &names).map_err(|e| StageError(e.0))?;
    let mut out = Vec::with_capacity(columns.len());
    for ((attribute, unit, _), column) in wanted.iter().zip(&columns) {
        let mut values = Vec::with_capacity(table.rows);
        for i in 0..table.rows {
            values.push(element_value(*attribute, column, i));
        }
        out.push(AttributeColumn::write(*attribute, *unit, &values).map_err(StageError)?);
    }
    Ok(out)
}

// invocation: begin
/// Element `i`'s value of `attribute` from the evaluator's column: what one
/// invocation of the interpreter stores before rounding it into the format.
// Allowed: invocation code stays in the plain subset a shader takes, with no
// iterator adapter (the scan in stages/mod.rs refuses `.map(`), so the
// `match` stays.
#[allow(clippy::manual_map)]
fn element_value(attribute: Attribute, column: &Column, i: usize) -> AttributeValue {
    let present = column.present(i);
    let lanes = |n: usize| -> Option<[f64; 4]> {
        match &column.data {
            ColumnData::Float { lanes, values } if present => {
                let w = *lanes as usize;
                let mut out = [0.0; 4];
                for k in 0..4 {
                    if k >= n {
                        break;
                    }
                    out[k] = values[i * w + k];
                }
                Some(out)
            }
            _ => None,
        }
    };
    match attribute {
        Attribute::Show => AttributeValue::Show(match &column.data {
            ColumnData::Bool(b) if present => Some(b.get(i)),
            _ => None,
        }),
        Attribute::Color => AttributeValue::Color(lanes(4)),
        Attribute::Opacity => AttributeValue::Opacity(first(lanes(1))),
        Attribute::Size => AttributeValue::Size(first(lanes(1))),
        Attribute::Offset => AttributeValue::Offset(match lanes(3) {
            Some(v) => Some([v[0], v[1], v[2]]),
            None => None,
        }),
        Attribute::Ramp => AttributeValue::Ramp(first(lanes(1))),
    }
}

// Allowed: invocation code stays in the plain subset a shader takes, with no
// iterator adapter (the scan in stages/mod.rs refuses `.map(`), so the
// `match` stays.
#[allow(clippy::manual_map)]
fn first(v: Option<[f64; 4]>) -> Option<f64> {
    match v {
        Some(v) => Some(v[0]),
        None => None,
    }
}
// invocation: end

#[cfg(test)]
mod tests {
    use super::*;
    use cesium_style_tree::{Op, Ty, Value};

    #[test]
    fn writes_each_output_into_its_attribute() {
        let mut t = Tree::new();
        let h = t.column("height", Ty::float().in_unit("m")).unwrap();
        let ten = t.literal(Value::float(10.0), Some("m")).unwrap();
        let tall = t.op(Op::Gt, &[h, ten]).unwrap();
        t.output("show", tall).unwrap();
        let mpp = t.uniform("view_metersPerPixel", Ty::float()).unwrap();
        let px = t.literal(Value::float(2.0), Some("px")).unwrap();
        let size = t.op(Op::Mul, &[px, mpp]).unwrap();
        t.output("size", size).unwrap();
        t.output("ramp", h).unwrap();
        let table =
            FeatureTable::new(2).with("height", cesium_style_tree::Column::floats(vec![5.0, 20.0]));
        let out = evaluate(&t, &table, &[("view_metersPerPixel", Value::float(1.5))]).unwrap();
        let attrs: Vec<Attribute> = out.iter().map(|c| c.attribute).collect();
        assert_eq!(
            attrs,
            vec![Attribute::Show, Attribute::Size, Attribute::Ramp]
        );
        assert_eq!(out[0].read(0), AttributeValue::Show(Some(false)));
        assert_eq!(out[0].read(1), AttributeValue::Show(Some(true)));
        assert_eq!(out[1].unit, Some(SizeUnit::Pixels));
        assert_eq!(out[1].read(1), AttributeValue::Size(Some(3.0)));
        assert_eq!(out[2].read(1), AttributeValue::Ramp(Some(20.0)));
    }

    #[test]
    fn refuses_an_output_that_is_no_attribute_or_of_the_wrong_type() {
        let table = FeatureTable::new(1).with("x", cesium_style_tree::Column::floats(vec![1.0]));
        let mut t = Tree::new();
        let x = t.column("x", Ty::float()).unwrap();
        t.output("height", x).unwrap();
        let e = evaluate(&t, &table, &[]).unwrap_err();
        assert!(e.0.contains("'height' is no attribute"), "{e}");

        let mut t = Tree::new();
        let x = t.column("x", Ty::float()).unwrap();
        t.output("size", x).unwrap();
        let e = evaluate(&t, &table, &[]).unwrap_err();
        assert!(e.0.contains("a size is in px, mm or m"), "{e}");

        let mut t = Tree::new();
        let x = t.column("x", Ty::float()).unwrap();
        t.output("color", x).unwrap();
        let e = evaluate(&t, &table, &[]).unwrap_err();
        assert!(e.0.contains("isn't the color attribute's type"), "{e}");
    }
}
