//! The shared styling runtime (docs/design/styling-runtime.md in Cesium
//! 2.0's repository). It plans and compiles; a viewer executes: its CPU
//! work runs as jobs on the viewer's job system, a pure function of a
//! payload whose columns are transferred in and out.
//!
//! It holds the styling pipeline's stage catalog (CS-1907;
//! `docs/design/styling-pipeline.md`, section 3.3): each stage's meaning,
//! data layouts, CPU form and reference vectors. This crate's README is the
//! catalog's text. The CPU forms are the reference every GPU executor is
//! checked against, and the CPU path's fallback:
//!
//! - [`formats`]: the attribute formats `evaluate` writes.
//! - [`records`]: the billboard and decal records, and the shape buffer.
//! - [`inputs`]: a set's tangent frame and a view.
//! - [`terrain`]: the per-tick terrain input's form.
//! - [`ramp`]: the ramp table, the one stage function a viewer runs.
//! - [`stages`]: `evaluate`, the warp step, `generate`, `aggregate` and
//!   `emit` (`collide` is CS-1328's).
//! - [`vectors`]: the reference vectors, written to `vectors/stages.json`.
//! - [`version`]: each layout's version kind.
//!
//! And one trivial job, `scale_column`, which proves the path into a
//! viewer's job system end to end (CS-1324).
//!
//! And the text jobs (CS-1326): shaping labels, their candidates and line
//! windows, and a font's glyph table, as packets of plain columns
//! (`packet`, `text_jobs`). Collision comes next (CS-1327, CS-1328).

pub mod packet;
pub mod text_jobs;

pub mod formats;
pub mod inputs;
pub mod ramp;
pub mod records;
pub mod stages;
pub mod terrain;
pub mod vectors;
pub mod version;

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
