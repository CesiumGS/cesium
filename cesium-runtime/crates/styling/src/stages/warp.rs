//! The warp step (the catalog's section 1.4): for content under a
//! curvilinear node, a route's warp maps a set's positions before
//! `generate`, `aggregate`, `collide` and `emit` read them, so a label sits
//! on its feature as the viewer draws it and clusters bin in the cells the
//! viewer shows (`docs/design/application-curvilinear-functions.md`,
//! section 10.2, CS-1935's note).
//!
//! A warp is a style tree: one feature-rate input, `position` (a float3 in
//! `m`, never missing), uniform inputs for the route's parameters (tick
//! inputs, such as a strength slider), and one output, `position` (the same
//! type). Both positions are relative to the set's origin, in the set's
//! axes, as `generate` reads them: the set's origin is the center. A route
//! whose warp needs another point (its own anchor, say) takes it as a
//! uniform input, relative to the set's origin in the set's axes, which the
//! CPU reduces in binary64 and the GPU takes as `float32`. On the CPU the
//! tree's evaluator runs it in binary64 over the set's positions; on the GPU
//! the interpreter runs it as a program in `float32`. Whether a route's
//! warps lower to the tree is CS-1935's decision 13.1; this step is where
//! one runs, whichever way that is answered.

use cesium_style_tree::eval::Uniforms;
use cesium_style_tree::{Base, Column, ColumnData, FeatureTable, Rate, Tree};

use super::{MAX_ELEMENTS, StageError, check_finite, refuse};

/// The warp's input and output name.
pub const POSITION: &str = "position";

/// The positions `warp` maps `positions` to at the route's parameters
/// `inputs`, rounded to `float32`. Refused, naming it: a tree whose only
/// output isn't a never-missing `position` float3 in `m`, a feature-rate
/// input other than that, more than `MAX_ELEMENTS` positions, a position in
/// or out that isn't finite, and what the evaluator refuses.
pub fn warp(
    tree: &Tree,
    positions: &[[f32; 3]],
    inputs: Uniforms,
) -> Result<Vec<[f32; 3]>, StageError> {
    if positions.len() > MAX_ELEMENTS {
        return refuse(format!(
            "a warp of {} positions is past the {MAX_ELEMENTS} a stage takes",
            positions.len()
        ));
    }
    check_finite(positions)?;
    let fits = |ty: &cesium_style_tree::Ty| {
        ty.base == Base::Float(3) && ty.unit.as_deref() == Some("m") && !ty.missing
    };
    match tree.outputs() {
        [(name, id)] if name == POSITION && fits(&tree.node(*id).ty) => {}
        _ => {
            return refuse(
                "a warp has one output, 'position', a float3 in m that is never missing".to_owned(),
            );
        }
    }
    for input in tree.inputs() {
        if input.rate == Rate::Uniform {
            continue;
        }
        if input.name != POSITION || !fits(&input.ty) {
            return refuse(format!(
                "a warp reads one column, 'position', a float3 in m, not '{}' ({} at the {} rate)",
                input.name, input.ty, input.rate
            ));
        }
    }
    let mut lanes = Vec::with_capacity(positions.len() * 3);
    for p in positions {
        lanes.extend([p[0] as f64, p[1] as f64, p[2] as f64]);
    }
    let table = FeatureTable::new(positions.len()).with(POSITION, Column::vectors(3, lanes));
    let out = cesium_style_tree::evaluate(tree, &table, inputs, &[POSITION])
        .map_err(|e| StageError(e.0))?;
    let ColumnData::Float { values, .. } = &out[0].data else {
        return refuse("a warp's output isn't a float column".to_owned());
    };
    let mut out = Vec::with_capacity(positions.len());
    for e in 0..positions.len() {
        out.push(round_invocation(values, e));
    }
    check_finite(&out).map_err(|e| StageError(format!("the warp's output: {e}")))?;
    Ok(out)
}

// invocation: begin
/// Element `e`'s warped position, rounded to `float32`: what one invocation
/// of the interpreter stores after the tree's ops.
fn round_invocation(values: &[f64], e: usize) -> [f32; 3] {
    [
        values[e * 3] as f32,
        values[e * 3 + 1] as f32,
        values[e * 3 + 2] as f32,
    ]
}
// invocation: end

#[cfg(test)]
mod tests {
    use super::*;
    use cesium_style_tree::{Op, Ty, Value};

    #[test]
    fn maps_positions_through_the_tree() {
        let mut t = Tree::new();
        let p = t.column(POSITION, Ty::floatn(3).in_unit("m")).unwrap();
        let shift = t
            .uniform("route_shift", Ty::floatn(3).in_unit("m"))
            .unwrap();
        let moved = t.op(Op::Add, &[p, shift]).unwrap();
        t.output(POSITION, moved).unwrap();
        let inputs = [("route_shift", Value::Float(vec![1.0, -2.0, 0.5]))];
        assert_eq!(
            warp(&t, &[[0.0, 0.0, 0.0], [10.0, 20.0, 30.0]], &inputs).unwrap(),
            vec![[1.0, -2.0, 0.5], [11.0, 18.0, 30.5]]
        );
    }

    #[test]
    fn refuses_another_shape() {
        let mut t = Tree::new();
        let p = t.column(POSITION, Ty::floatn(3)).unwrap();
        t.output(POSITION, p).unwrap();
        let e = warp(&t, &[], &[]).unwrap_err();
        assert!(e.0.contains("one output, 'position'"), "{e}");

        let mut t = Tree::new();
        let p = t.column(POSITION, Ty::floatn(3).in_unit("m")).unwrap();
        let k = t.column("k", Ty::floatn(3).in_unit("m")).unwrap();
        let s = t.op(Op::Add, &[p, k]).unwrap();
        t.output(POSITION, s).unwrap();
        let e = warp(&t, &[], &[]).unwrap_err();
        assert!(e.0.contains("not 'k'"), "{e}");
    }
}
