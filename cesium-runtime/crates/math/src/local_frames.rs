//! Local reference frames at a point: east-north-up (CS-1825;
//! `docs/design/cesium-runtime-shared-math.md`, section 6.1, in Cesium 2.0's
//! repository).
//!
//! **A port of 2.0's `eastNorthUpToFixedFrame`**
//! (`packages/core/src/math/transforms.ts`), operation for operation, with
//! its special cases at the center and on the polar axis, which 2.0 matches to
//! CesiumJS 1.x's. It uses only `+ - * /` and `sqrt`, so `vectors/geodetic.txt`
//! holds the TypeScript's bits for it. Matrices are 4×4, column-major, as 2.0's
//! `mat4` and glTF's: the columns are east, north, up and the origin, in the
//! ellipsoid's Earth-fixed axes, in meters.
//!
//! The other local frames 1.x has (north-east-down, north-west-up and the
//! rest, and heading-pitch-roll) come when a runtime job needs one; 2.0 has
//! none of them, so the record couldn't check them against its TypeScript.

use crate::ellipsoid::{EPSILON14, Ellipsoid, js_sign, normalize};

/// True when `x` and `y` are both within 10⁻¹⁴ m of zero: the point is on the
/// polar axis, as 2.0's `isOnPolarAxis`.
pub fn is_on_polar_axis(x: f64, y: f64) -> bool {
    x.abs() <= EPSILON14 && y.abs() <= EPSILON14
}

/// `a × b`, as 2.0's `vec3.cross`.
fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

/// The east-north-up reference frame at the Earth-fixed point `origin`, as a 4×4
/// column-major matrix from the local reference frame to the Earth-fixed one. At the
/// center, east is +y, north −x and up +z; on the polar axis, east is +y and
/// north and up follow the side of the pole.
pub fn east_north_up_to_fixed(origin: [f64; 3], ellipsoid: &Ellipsoid) -> [f64; 16] {
    let [x, y, z] = origin;
    let near_zero = |v: f64| v.abs() <= EPSILON14;
    let (east, north, up) = if near_zero(x) && near_zero(y) && near_zero(z) {
        ([0.0, 1.0, 0.0], [-1.0, 0.0, 0.0], [0.0, 0.0, 1.0])
    } else if is_on_polar_axis(x, y) {
        // `z` isn't near zero here, so its sign is ±1 (or NaN for a NaN,
        // as JavaScript's `Math.sign` gives).
        let sign = js_sign(z);
        ([0.0, 1.0, 0.0], [-sign, 0.0, 0.0], [0.0, 0.0, sign])
    } else {
        let up = ellipsoid
            .geodetic_surface_normal(origin)
            .expect("a point off the polar axis isn't the center");
        let east = normalize([-y, x, 0.0]);
        (east, cross(up, east), up)
    };
    [
        east[0], east[1], east[2], 0.0, //
        north[0], north[1], north[2], 0.0, //
        up[0], up[1], up[2], 0.0, //
        x, y, z, 1.0,
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_a_rotation_with_the_origin_as_its_translation() {
        let e = Ellipsoid::WGS84;
        let p = [1_215_000.0, -4_736_000.0, 4_081_000.0];
        let m = east_north_up_to_fixed(p, &e);
        for a in 0..3 {
            for b in 0..3 {
                let d: f64 = (0..3).map(|i| m[a * 4 + i] * m[b * 4 + i]).sum();
                let want = if a == b { 1.0 } else { 0.0 };
                assert!((d - want).abs() < 1e-15, "columns {a} and {b}: {d}");
            }
        }
        assert_eq!(&m[12..], &[p[0], p[1], p[2], 1.0]);
        // East is horizontal.
        assert_eq!(m[2], 0.0);
    }

    #[test]
    fn takes_the_special_cases_at_the_center_and_the_poles() {
        let e = Ellipsoid::WGS84;
        let center = east_north_up_to_fixed([0.0; 3], &e);
        assert_eq!(
            &center[..12],
            &[0.0, 1.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0]
        );
        let south = east_north_up_to_fixed([0.0, 0.0, -6_356_752.0], &e);
        assert_eq!(
            &south[..12],
            &[0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, -1.0, 0.0]
        );
    }
}
