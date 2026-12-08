//! What the stages read besides a set's columns (the stage catalog's
//! section 1.2, in this crate's README): a set's tangent frame, and a view.
//!
//! Large values are reduced on the CPU in binary64 before a GPU sees them
//! (`docs/design/styling-pipeline.md`, section 6.5): a set's origin relative
//! to a view's render origin is a `float32` offset, and positions are
//! `float32` relative to their set's origin.

/// A set's tangent frame: east, north and up at its origin, unit vectors in
/// the set's axes. The session fixes it when the set is made; `generate`
/// measures headings in it, `aggregate` bins ground cells in it, and `emit`
/// places offsets and terrain in it. Over a set that spans an angle θ of arc
/// at the body's center, the frame differs from the local one at an element
/// by up to about θ.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SetFrame {
    pub east: [f64; 3],
    pub north: [f64; 3],
    pub up: [f64; 3],
}

impl SetFrame {
    /// The set's axes are east, north and up already.
    pub const LOCAL: SetFrame = SetFrame {
        east: [1.0, 0.0, 0.0],
        north: [0.0, 1.0, 0.0],
        up: [0.0, 0.0, 1.0],
    };

    /// A point's east, north and up coordinates.
    pub fn enu(&self, p: [f64; 3]) -> [f64; 3] {
        [dot(p, self.east), dot(p, self.north), dot(p, self.up)]
    }

    /// The point `east`, `north`, `up` meters from `p` in this frame.
    pub fn offset(&self, p: [f64; 3], enu: [f64; 3]) -> [f64; 3] {
        let mut out = p;
        for (k, o) in out.iter_mut().enumerate() {
            *o += self.east[k] * enu[0] + self.north[k] * enu[1] + self.up[k] * enu[2];
        }
        out
    }
}

/// One view, as `aggregate`'s screen cells read it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct View {
    /// The view-projection relative to the view's render origin,
    /// column-major, to WebGPU's clip space (depth 0 to 1). The GPU holds it
    /// as `float32`; the vectors use values `float32` holds exactly, so both
    /// sides start from the same matrix.
    pub view_projection: [f64; 16],
    /// The set's origin minus the view's render origin, in meters, reduced
    /// in binary64 on the CPU. The GPU takes it as `float32`.
    pub set_offset: [f64; 3],
    /// The viewport's width and height in pixels.
    pub viewport: [f64; 2],
}

impl View {
    /// `p` (relative to the set's origin) in pixels from the viewport's top
    /// left corner, and its depth, or `None` when it is behind the eye or
    /// outside the view's clip volume.
    pub fn to_pixels(&self, p: [f64; 3]) -> Option<[f64; 3]> {
        let q = [
            p[0] + self.set_offset[0],
            p[1] + self.set_offset[1],
            p[2] + self.set_offset[2],
            1.0,
        ];
        let m = &self.view_projection;
        let mut clip = [0.0; 4];
        for (row, c) in clip.iter_mut().enumerate() {
            *c = m[row] * q[0] + m[4 + row] * q[1] + m[8 + row] * q[2] + m[12 + row] * q[3];
        }
        let w = clip[3];
        if w <= 0.0 {
            return None;
        }
        let ndc = [clip[0] / w, clip[1] / w, clip[2] / w];
        if !(-1.0..=1.0).contains(&ndc[0])
            || !(-1.0..=1.0).contains(&ndc[1])
            || !(0.0..=1.0).contains(&ndc[2])
        {
            return None;
        }
        Some([
            (ndc[0] + 1.0) * 0.5 * self.viewport[0],
            (1.0 - ndc[1]) * 0.5 * self.viewport[1],
            ndc[2],
        ])
    }
}

pub(crate) fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

pub(crate) fn widen(p: [f32; 3]) -> [f64; 3] {
    [p[0] as f64, p[1] as f64, p[2] as f64]
}

pub(crate) fn narrow(p: [f64; 3]) -> [f32; 3] {
    [p[0] as f32, p[1] as f32, p[2] as f32]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn projects_to_pixels_from_the_top_left() {
        // An orthographic view: x and y in [-100, 100] meters, depth z in [0, 1].
        let s = 1.0 / 100.0;
        let view = View {
            view_projection: [
                s, 0.0, 0.0, 0.0, 0.0, s, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0,
            ],
            set_offset: [50.0, 0.0, 0.0],
            viewport: [200.0, 100.0],
        };
        assert_eq!(view.to_pixels([0.0, 0.0, 0.5]), Some([150.0, 50.0, 0.5]));
        assert_eq!(view.to_pixels([-150.0, 100.0, 0.0]), Some([0.0, 0.0, 0.0]));
        assert_eq!(view.to_pixels([60.0, 0.0, 0.0]), None);
        assert_eq!(view.to_pixels([0.0, 0.0, -0.5]), None);
    }

    #[test]
    fn a_frame_measures_and_offsets() {
        let f = SetFrame {
            east: [0.0, 1.0, 0.0],
            north: [0.0, 0.0, 1.0],
            up: [1.0, 0.0, 0.0],
        };
        assert_eq!(f.enu([3.0, 1.0, 2.0]), [1.0, 2.0, 3.0]);
        assert_eq!(f.offset([0.0; 3], [1.0, 2.0, 3.0]), [3.0, 1.0, 2.0]);
    }
}
