//! The geodetic functions by name, for the vector record
//! (`vectors/geodetic.txt`) and its checks: the native test
//! (`tests/geodetic_vectors.rs`), the WebAssembly one
//! (`scripts/math-vectors.mjs`, through `examples/math_wasm.rs`) and 2.0's
//! TypeScript one (`test/runtimeMathRecord.test.ts` in Cesium 2.0's
//! repository). Each takes an ellipsoid's radii and three numbers, and gives
//! its outputs as a flat list, or a refusal.

use crate::ellipsoid::{Cartographic, Ellipsoid, Refusal};
use crate::local_frames;

/// The functions the record holds, in a fixed order (the WebAssembly check's
/// ids). Each takes three numbers:
///
/// - `geodetic_surface_normal_cartographic`, `cartographic_to_cartesian`:
///   longitude and latitude in radians and height in meters; they give a unit
///   normal, or an Earth-fixed position in meters.
/// - `cartesian_to_cartographic`: an Earth-fixed position in meters; it gives
///   longitude, latitude (radians) and height (meters).
/// - `scale_to_geodetic_surface`, `geodetic_surface_normal`: an Earth-fixed
///   position; they give its foot on the surface, or the unit normal.
/// - `east_north_up_to_fixed`: an Earth-fixed position; it gives the 4×4
///   column-major matrix, 16 numbers.
pub const NAMES: [&str; 6] = [
    "geodetic_surface_normal_cartographic",
    "cartographic_to_cartesian",
    "cartesian_to_cartographic",
    "scale_to_geodetic_surface",
    "geodetic_surface_normal",
    "east_north_up_to_fixed",
];

/// `name` on `ellipsoid` at `input`, or `None` for a name not in [`NAMES`].
pub fn evaluate(
    name: &str,
    ellipsoid: &Ellipsoid,
    input: [f64; 3],
) -> Option<Result<Vec<f64>, Refusal>> {
    let geodetic = Cartographic {
        longitude: input[0],
        latitude: input[1],
        height: input[2],
    };
    Some(match name {
        "geodetic_surface_normal_cartographic" => Ok(ellipsoid
            .geodetic_surface_normal_cartographic(&geodetic)
            .to_vec()),
        "cartographic_to_cartesian" => Ok(ellipsoid.cartographic_to_cartesian(&geodetic).to_vec()),
        "cartesian_to_cartographic" => ellipsoid
            .cartesian_to_cartographic(input)
            .map(|c| vec![c.longitude, c.latitude, c.height]),
        "scale_to_geodetic_surface" => ellipsoid
            .scale_to_geodetic_surface(input)
            .map(|p| p.to_vec()),
        "geodetic_surface_normal" => ellipsoid.geodetic_surface_normal(input).map(|p| p.to_vec()),
        "east_north_up_to_fixed" => {
            Ok(local_frames::east_north_up_to_fixed(input, ellipsoid).to_vec())
        }
        _ => return None,
    })
}

/// A refusal's word in the record.
pub fn refusal_word(refusal: Refusal) -> &'static str {
    match refusal {
        Refusal::AtCenter => "at-center",
        Refusal::NoConvergence => "no-convergence",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_name_evaluates() {
        for name in NAMES {
            assert!(
                evaluate(name, &Ellipsoid::WGS84, [0.1, 0.2, 7e6]).is_some(),
                "{name}"
            );
        }
        assert!(evaluate("geodesic", &Ellipsoid::WGS84, [0.0; 3]).is_none());
    }
}
