//! The shared styling runtime (docs/design/styling-runtime.md in Cesium
//! 2.0's repository). It plans and compiles; a viewer executes: its CPU
//! work runs as jobs on the viewer's job system, a pure function of a
//! payload whose columns are transferred in and out.
//!
//! Today it holds one trivial job, `scale_column`, which proves that path
//! end to end (CS-1324). Shaping, candidates and collision come next
//! (CS-1326, CS-1327).

// The runtime reads the private style tree; its types come with the first front end.
use cesium_style_tree as _;

/// Multiplies every value of a column by `factor`, in place.
///
/// The trivial job: a column in, the same column out. IEEE 754
/// single-precision products, so a `NaN` stays `NaN`.
pub fn scale_column(values: &mut [f32], factor: f32) {
    for value in values.iter_mut() {
        *value *= factor;
    }
}

#[cfg(test)]
mod tests {
    use super::scale_column;

    #[test]
    fn scales_each_value() {
        let mut values = [1.0, 2.0, -4.5, 0.0];
        scale_column(&mut values, 2.0);
        assert_eq!(values, [2.0, 4.0, -9.0, 0.0]);
    }

    #[test]
    fn keeps_nan_and_an_empty_column() {
        let mut values = [f32::NAN];
        scale_column(&mut values, 3.0);
        assert!(values[0].is_nan());
        let mut empty: [f32; 0] = [];
        scale_column(&mut empty, 3.0);
    }
}
