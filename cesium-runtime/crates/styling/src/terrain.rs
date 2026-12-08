//! The per-tick terrain input's form (the stage catalog's section 4, in this
//! crate's README): one terrain sample per item slot, which `emit` reads to
//! clamp an anchor to the ground and to tilt a `ground` billboard.
//!
//! The samples are a column in item slot order, made from the items
//! `generate` or `aggregate` wrote: re-made whenever those items change and
//! whenever terrain tiles change (the tick inputs' `terrain_epoch` counts
//! those). They are made by a CPU job or by a sampling kernel over the
//! host's borrowed height textures (`docs/design/styling-pipeline.md`,
//! section 4.5). Which of those samples real terrain is a later item; this
//! module fixes what they write, and gives the reference for one source: a
//! regular height grid in the set's tangent frame.

use crate::inputs::SetFrame;
use crate::records::ShapeBuffer;
use crate::version::Version;

/// The terrain sample's version kind.
pub const TERRAIN_SAMPLE_LAYOUT: &str = "cesium-runtime:terrain-sample";
/// The terrain sample's version.
pub const TERRAIN_SAMPLE_VERSION: Version = Version { major: 0, minor: 1 };
/// Words in a terrain sample at version 0.1.
pub const TERRAIN_SAMPLE_WORDS: usize = 4;
/// Words in a terrain sample column's header: the count, then the stride in
/// words. A reader takes the stride from the header, so a reader built for
/// 0.1 reads the words it knows of each sample of a later 0.n.
pub const TERRAIN_HEADER_WORDS: usize = 2;
/// The most samples a height grid has along either axis.
pub const MAX_GRID_SIDE: usize = 4096;

/// One item's terrain, at version 0.1. Words:
///
/// | Word | Field |
/// | --- | --- |
/// | 0 | height delta: `float32`, meters along the set's `up`, from the item's anchor to the terrain under it |
/// | 1 | slope toward east: `float32`, meters per meter |
/// | 2 | slope toward north: `float32`, meters per meter |
/// | 3 | bit 0 set when the sample is valid (terrain is resident under the item); bits 1–31 zero |
///
/// An invalid sample's other words are zero, and `emit` leaves its item
/// where it is, flat.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TerrainSample {
    pub height_delta: f32,
    pub slope_east: f32,
    pub slope_north: f32,
    pub valid: bool,
}

impl TerrainSample {
    /// No terrain under the item.
    pub const NONE: TerrainSample = TerrainSample {
        height_delta: 0.0,
        slope_east: 0.0,
        slope_north: 0.0,
        valid: false,
    };

    pub fn to_words(&self) -> [u32; TERRAIN_SAMPLE_WORDS] {
        [
            self.height_delta.to_bits(),
            self.slope_east.to_bits(),
            self.slope_north.to_bits(),
            self.valid as u32,
        ]
    }

    pub fn from_words(w: &[u32]) -> Result<TerrainSample, String> {
        if w.len() < TERRAIN_SAMPLE_WORDS {
            return Err(format!(
                "a terrain sample is {TERRAIN_SAMPLE_WORDS} words at version {TERRAIN_SAMPLE_VERSION}, not {}",
                w.len()
            ));
        }
        Ok(TerrainSample {
            height_delta: f32::from_bits(w[0]),
            slope_east: f32::from_bits(w[1]),
            slope_north: f32::from_bits(w[2]),
            valid: w[3] & 1 != 0,
        })
    }
}

/// A regular grid of heights in a set's tangent frame: `heights[j × cols +
/// i]` is the height, in meters along `up` from the set's origin, at east
/// `origin[0] + i × spacing[0]` and north `origin[1] + j × spacing[1]`.
///
/// The tangent plane departs from a curved body: over a distance d from the
/// set's origin, by about d² / 2R (on WGS84, 7.8 cm at 1 km and 7.8 m at
/// 10 km). A grid in this form is already in the set's frame, so whatever
/// makes it from real terrain owns that difference.
#[derive(Clone, Debug, PartialEq)]
pub struct HeightGrid {
    pub cols: usize,
    pub rows: usize,
    pub origin: [f64; 2],
    pub spacing: [f64; 2],
    pub heights: Vec<f32>,
}

impl HeightGrid {
    /// Refused, naming it: fewer than two samples or more than
    /// `MAX_GRID_SIDE` along an axis, a spacing that isn't positive and
    /// finite, or a height count that isn't `cols × rows`.
    pub fn new(
        cols: usize,
        rows: usize,
        origin: [f64; 2],
        spacing: [f64; 2],
        heights: Vec<f32>,
    ) -> Result<HeightGrid, String> {
        if !(2..=MAX_GRID_SIDE).contains(&cols) || !(2..=MAX_GRID_SIDE).contains(&rows) {
            return Err(format!(
                "a height grid has 2 to {MAX_GRID_SIDE} samples along each axis, not {cols} by {rows}"
            ));
        }
        if !spacing.iter().all(|s| s.is_finite() && *s > 0.0) {
            return Err(format!(
                "a height grid's spacing {spacing:?} isn't positive and finite"
            ));
        }
        if heights.len() != cols * rows {
            return Err(format!(
                "a height grid of {cols} by {rows} has {} heights, not {}",
                heights.len(),
                cols * rows
            ));
        }
        Ok(HeightGrid {
            cols,
            rows,
            origin,
            spacing,
            heights,
        })
    }

    /// The sample under `anchor` (relative to the set's origin): the
    /// bilinear height at its east and north, minus its own height along
    /// `up`, and the bilinear patch's slopes. Valid on the grid's edges and
    /// inside them; invalid outside, and at an anchor that isn't finite.
    pub fn sample(&self, frame: &SetFrame, anchor: [f32; 3]) -> TerrainSample {
        let p = frame.enu([anchor[0] as f64, anchor[1] as f64, anchor[2] as f64]);
        let fx = (p[0] - self.origin[0]) / self.spacing[0];
        let fy = (p[1] - self.origin[1]) / self.spacing[1];
        let (last_x, last_y) = ((self.cols - 1) as f64, (self.rows - 1) as f64);
        if !(0.0..=last_x).contains(&fx) || !(0.0..=last_y).contains(&fy) {
            return TerrainSample::NONE;
        }
        // The cell's lower corner, so that the far edge belongs to the last cell.
        let i = (fx.floor() as usize).min(self.cols - 2);
        let j = (fy.floor() as usize).min(self.rows - 2);
        let (tx, ty) = (fx - i as f64, fy - j as f64);
        let h = |i: usize, j: usize| self.heights[j * self.cols + i] as f64;
        let (h00, h10, h01, h11) = (h(i, j), h(i + 1, j), h(i, j + 1), h(i + 1, j + 1));
        let height = h00 * (1.0 - tx) * (1.0 - ty)
            + h10 * tx * (1.0 - ty)
            + h01 * (1.0 - tx) * ty
            + h11 * tx * ty;
        let slope_east = ((h10 - h00) * (1.0 - ty) + (h11 - h01) * ty) / self.spacing[0];
        let slope_north = ((h01 - h00) * (1.0 - tx) + (h11 - h10) * tx) / self.spacing[1];
        TerrainSample {
            height_delta: (height - p[2]) as f32,
            slope_east: slope_east as f32,
            slope_north: slope_north as f32,
            valid: true,
        }
    }
}

/// One sample per item slot of `items`, in slot order, at each item's
/// anchor (a billboard's anchor or a decal's center: both are words 0 to 2):
/// what the samples are made from, each time the items or the terrain
/// change.
pub fn sample_items(
    grid: &HeightGrid,
    frame: &SetFrame,
    items: &ShapeBuffer,
) -> Vec<TerrainSample> {
    (0..items.count as usize)
        .map(|i| {
            let w = items.record(i);
            grid.sample(
                frame,
                [
                    f32::from_bits(w[0]),
                    f32::from_bits(w[1]),
                    f32::from_bits(w[2]),
                ],
            )
        })
        .collect()
}

/// A sample column as a viewer reads it: the count, the stride in words,
/// then the samples.
pub fn column_words(samples: &[TerrainSample]) -> Vec<u32> {
    let mut out = vec![samples.len() as u32, TERRAIN_SAMPLE_WORDS as u32];
    for s in samples {
        out.extend_from_slice(&s.to_words());
    }
    out
}

/// Reads a sample column, taking the stride from its header. Refused,
/// naming it: a short header, a stride shorter than a 0.1 sample, and
/// samples missing.
pub fn read_column(w: &[u32]) -> Result<Vec<TerrainSample>, String> {
    if w.len() < TERRAIN_HEADER_WORDS {
        return Err(format!(
            "a terrain sample column's header is {TERRAIN_HEADER_WORDS} words"
        ));
    }
    let (count, stride) = (w[0] as u64, w[1] as u64);
    if stride < TERRAIN_SAMPLE_WORDS as u64 {
        return Err(format!(
            "a terrain sample column's stride is {stride} words, shorter than a sample's {TERRAIN_SAMPLE_WORDS}"
        ));
    }
    let body = (w.len() - TERRAIN_HEADER_WORDS) as u64;
    if body < count * stride {
        return Err(format!(
            "a terrain sample column of {count} samples holds {body} words, not {}",
            count * stride
        ));
    }
    let body = &w[TERRAIN_HEADER_WORDS..];
    let stride = stride as usize;
    (0..count as usize)
        .map(|i| TerrainSample::from_words(&body[i * stride..(i + 1) * stride]))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grid() -> HeightGrid {
        // 3 by 2 samples, 10 m apart, from (−10, 0): a plane rising 0.5 m per
        // meter east and 0.25 m per meter north, from 100 m.
        let mut heights = Vec::new();
        for j in 0..2 {
            for i in 0..3 {
                heights.push(100.0 + 0.5 * (10.0 * i as f32 - 10.0) + 0.25 * 10.0 * j as f32);
            }
        }
        HeightGrid::new(3, 2, [-10.0, 0.0], [10.0, 10.0], heights).unwrap()
    }

    #[test]
    fn samples_a_plane_exactly() {
        let s = grid().sample(&SetFrame::LOCAL, [2.0, 4.0, 1.0]);
        assert_eq!(
            s,
            TerrainSample {
                height_delta: 100.0 + 1.0 + 1.0 - 1.0,
                slope_east: 0.5,
                slope_north: 0.25,
                valid: true
            }
        );
        // The far corner belongs to the last cell.
        let s = grid().sample(&SetFrame::LOCAL, [10.0, 10.0, 0.0]);
        assert_eq!((s.height_delta, s.valid), (107.5, true));
        assert_eq!(
            grid().sample(&SetFrame::LOCAL, [10.5, 0.0, 0.0]),
            TerrainSample::NONE
        );
        assert_eq!(
            grid().sample(&SetFrame::LOCAL, [0.0, -0.01, 0.0]),
            TerrainSample::NONE
        );
        // The near edges are valid too.
        let s = grid().sample(&SetFrame::LOCAL, [-10.0, 0.0, 0.0]);
        assert_eq!((s.height_delta, s.valid), (95.0, true));
        assert_eq!(
            grid().sample(&SetFrame::LOCAL, [f32::NAN, 0.0, 0.0]),
            TerrainSample::NONE
        );
    }

    #[test]
    fn samples_follow_the_items_slots_and_a_column_round_trips() {
        use crate::records::{Billboard, ShapeKind};
        let mut items = ShapeBuffer::new(ShapeKind::Billboard, 4).unwrap();
        items.push(&Billboard::item([2.0, 4.0, 1.0], 0, 7, 0.0).to_words());
        items.push(&Billboard::item([50.0, 0.0, 0.0], 0, 7, 0.0).to_words());
        let samples = sample_items(&grid(), &SetFrame::LOCAL, &items);
        assert_eq!(samples.len(), 2);
        assert_eq!(samples[0], grid().sample(&SetFrame::LOCAL, [2.0, 4.0, 1.0]));
        assert_eq!(samples[1], TerrainSample::NONE);
        let w = column_words(&samples);
        assert_eq!(&w[..2], &[2, 4]);
        assert_eq!(read_column(&w).unwrap(), samples);
        // A later 0.n's longer samples: the stride says where each starts.
        let mut longer = vec![2, 5];
        for s in &samples {
            longer.extend_from_slice(&s.to_words());
            longer.push(0xffff_ffff);
        }
        assert_eq!(read_column(&longer).unwrap(), samples);
        let e = read_column(&[1, 3, 0, 0, 0]).unwrap_err();
        assert!(e.contains("stride is 3 words"), "{e}");
        let e = read_column(&w[..9]).unwrap_err();
        assert!(e.contains("holds 7 words, not 8"), "{e}");
    }

    #[test]
    fn a_sample_round_trips_and_a_bad_grid_is_refused() {
        let s = grid().sample(&SetFrame::LOCAL, [2.0, 4.0, 1.0]);
        assert_eq!(TerrainSample::from_words(&s.to_words()).unwrap(), s);
        assert_eq!(TerrainSample::NONE.to_words(), [0; 4]);
        let e = HeightGrid::new(1, 2, [0.0; 2], [1.0; 2], vec![0.0; 2]).unwrap_err();
        assert!(e.contains("not 1 by 2"), "{e}");
        let e = HeightGrid::new(2, 2, [0.0; 2], [0.0, 1.0], vec![0.0; 4]).unwrap_err();
        assert!(e.contains("spacing"), "{e}");
        let e = HeightGrid::new(2, 2, [0.0; 2], [1.0; 2], vec![0.0; 3]).unwrap_err();
        assert!(e.contains("has 3 heights, not 4"), "{e}");
    }
}
