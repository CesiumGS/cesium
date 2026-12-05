//! Where a source's positions go in a decoded tile: float32 offsets, in
//! EPSG:4978 meters, from the tile's float64 origin. The ellipsoid math is
//! the math crate's (CS-1825); this module writes none of its own.
//!
//! **Precision.** An offset is rounded once, to float32: by at most half a
//! float32 step at its magnitude: at most 0.25 mm for offsets under 8,192 m,
//! 0.5 mm under 16,384 m and 1 mm under 32,768 m. That is the rounding
//! of the stored number only; the accuracy of a position is its source's.
//! A viewer that needs the source's own float64 coordinates reads the
//! tile's `_SOURCE_POSITION` column.

use cesium_math::{Cartographic, Ellipsoid};

use crate::limits::Refusal;

/// A tile's origin on an ellipsoid, and the offsets of positions from it.
#[derive(Clone, Copy, Debug)]
pub struct Placement {
    ellipsoid: Ellipsoid,
    origin: [f64; 3],
}

/// A geodetic position in degrees (longitude, latitude) and meters, or a
/// refusal when it isn't finite or its latitude is past ±90°.
fn cartographic(position: [f64; 3]) -> Result<Cartographic, Refusal> {
    let [longitude, latitude, height] = position;
    if !position.iter().all(|c| c.is_finite()) {
        return Err(Refusal("a source position that isn't finite"));
    }
    if latitude.abs() > 90.0 {
        return Err(Refusal("a source position past 90 degrees of latitude"));
    }
    Ok(Cartographic {
        longitude: longitude.to_radians(),
        latitude: latitude.to_radians(),
        height,
    })
}

impl Placement {
    /// A placement whose origin is the Earth-fixed position of `at`:
    /// longitude and latitude in degrees and height in meters (EPSG:4979's
    /// x, y and z on WGS84, as 2.0's `FeatureBatch` orders them).
    pub fn at_degrees(ellipsoid: Ellipsoid, at: [f64; 3]) -> Result<Placement, Refusal> {
        let origin = ellipsoid.cartographic_to_cartesian(&cartographic(at)?);
        Ok(Placement { ellipsoid, origin })
    }

    /// The origin, in EPSG:4978 meters.
    pub fn origin(&self) -> [f64; 3] {
        self.origin
    }

    /// The float32 offset from the origin of a geodetic position in degrees
    /// and meters.
    pub fn offset_degrees(&self, position: [f64; 3]) -> Result<[f32; 3], Refusal> {
        let fixed = self
            .ellipsoid
            .cartographic_to_cartesian(&cartographic(position)?);
        Ok([
            (fixed[0] - self.origin[0]) as f32,
            (fixed[1] - self.origin[1]) as f32,
            (fixed[2] - self.origin[2]) as f32,
        ])
    }
}
