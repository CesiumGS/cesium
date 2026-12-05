//! Ellipsoids: geodetic and Earth-fixed coordinates, surface normals and the
//! foot of a point (CS-1825; `docs/design/cesium-runtime-shared-math.md`,
//! section 4, in Cesium 2.0's repository).
//!
//! **A port of 2.0's `packages/core/src/math/ellipsoid.ts`, operation for
//! operation.** 2.0 keeps its TypeScript for per-call use (CS-1821 A), and
//! `vectors/geodetic.txt`, which this crate writes, checks the two against
//! each other. Every `+ - * /` and `sqrt` here is the TypeScript's, in the
//! same order, so where a result uses only those it has the TypeScript's bits.
//! The transcendentals go through [`crate::elementary`] (pxfm), where 2.0
//! calls JavaScript's `Math`, so a result that uses one (a longitude, a
//! latitude, anything from a geodetic position) can differ from the
//! TypeScript's in its last bits. The record says which results are which.
//!
//! The algorithm is CesiumJS 1.x's: Newton's method onto the surface along the
//! geodetic normal, stopping when the surface equation's residual is under
//! 10⁻¹². To it, 2.0 adds a height correction (below, in
//! [`Ellipsoid::cartesian_to_cartographic`]), so its heights differ from
//! 1.x's by up to a few micrometers, by design. Two differences from the
//! TypeScript, both on inputs the record doesn't hold: the iteration stops
//! after [`MAX_NEWTON_STEPS`] and refuses the point (jobs run on untrusted
//! input), and radii are checked when an ellipsoid is made from them.
//!
//! Units: radii, positions and heights in meters; longitudes and latitudes in
//! radians. Positions are Earth-fixed (centered on the body, its z axis the
//! rotation axis), in whatever datum the radii are; the named ellipsoids say
//! theirs.

use crate::elementary;

/// The surface equation's residual at which the Newton iteration stops, as
/// 2.0's and 1.x's `EPSILON12`.
pub const EPSILON12: f64 = 1e-12;
/// Below this in all three coordinates (meters), a point is the center, as
/// 2.0's `EPSILON14`.
pub const EPSILON14: f64 = 1e-14;
/// Inside this squared scaled distance from the center, the foot of a point is
/// its radial projection, as 1.x's `centerToleranceSquared`.
const CENTER_TOLERANCE_SQUARED: f64 = 0.1;
/// How many Newton steps the foot of a point may take before it is refused.
/// 2.0's TypeScript and 1.x have no cap. Over every point in
/// `vectors/geodetic.txt` the iteration takes at most a handful of steps
/// (`tests/geodetic_vectors.rs` checks that none comes near this).
pub const MAX_NEWTON_STEPS: u32 = 64;

/// Geodetic coordinates: longitude and latitude in radians, height in meters
/// above the ellipsoid along its normal.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cartographic {
    pub longitude: f64,
    pub latitude: f64,
    pub height: f64,
}

/// Why a point has no geodetic answer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The point is at or too near the ellipsoid's center, where the normal
    /// is undefined. 2.0's TypeScript returns `undefined` here too.
    AtCenter,
    /// The Newton iteration didn't reach its tolerance in
    /// [`MAX_NEWTON_STEPS`] steps (a finite but extreme input, such as a point
    /// 10³⁰ m out on a very flat ellipsoid). A non-finite input is not
    /// refused: its residual is NaN, which ends the iteration as 2.0's
    /// TypeScript does, and the call returns `Ok` with NaN in its outputs.
    /// Callers that take untrusted input check it is finite first.
    NoConvergence,
}

/// A triaxial ellipsoid, centered on the origin, with its axes on x, y and z.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ellipsoid {
    radii: [f64; 3],
    radii_squared: [f64; 3],
    one_over_radii: [f64; 3],
    one_over_radii_squared: [f64; 3],
}

/// `a · b`, summed left to right, as 2.0's `vec3.dot`.
fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// `a` over its length, by multiplying with the length's reciprocal; the
/// zero vector stays zero. As 2.0's `vec3.normalize`.
pub(crate) fn normalize(a: [f64; 3]) -> [f64; 3] {
    let len = dot(a, a).sqrt();
    let s = if len > 0.0 { 1.0 / len } else { 0.0 };
    [a[0] * s, a[1] * s, a[2] * s]
}

/// JavaScript's `Math.sign`: ±1, or the value itself for ±0 and NaN.
/// (`f64::signum` gives ±1 for ±0, so it isn't this.)
pub(crate) fn js_sign(x: f64) -> f64 {
    if x > 0.0 {
        1.0
    } else if x < 0.0 {
        -1.0
    } else {
        x
    }
}

impl Ellipsoid {
    /// WGS84: semi-major axis 6,378,137 m, semi-minor 6,356,752.3142451793 m,
    /// the literals 2.0, 1.x and Cesium Native all use. (The semi-minor
    /// axis's last digits are past binary64's precision; it is written as
    /// they write it, and is the same number.)
    #[allow(clippy::excessive_precision)]
    pub const WGS84: Ellipsoid = Ellipsoid::new_unchecked(6378137.0, 6378137.0, 6356752.3142451793);
    /// The Moon as a sphere of 1,737,400 m, as 2.0's `Ellipsoid.MOON`.
    pub const MOON: Ellipsoid = Ellipsoid::new_unchecked(1737400.0, 1737400.0, 1737400.0);

    const fn new_unchecked(x: f64, y: f64, z: f64) -> Ellipsoid {
        Ellipsoid {
            radii: [x, y, z],
            radii_squared: [x * x, y * y, z * z],
            one_over_radii: [1.0 / x, 1.0 / y, 1.0 / z],
            one_over_radii_squared: [1.0 / (x * x), 1.0 / (y * y), 1.0 / (z * z)],
        }
    }

    /// An ellipsoid with these radii in meters, or `None` unless each is
    /// finite and positive and the reciprocal of its square is finite (a
    /// radius from untrusted input must not make an infinite or NaN
    /// reciprocal; radii near 1e-158 m square to a subnormal whose reciprocal
    /// overflows).
    pub fn from_radii(x: f64, y: f64, z: f64) -> Option<Ellipsoid> {
        let ok =
            |r: f64| r.is_finite() && r > 0.0 && (r * r).is_finite() && (1.0 / (r * r)).is_finite();
        (ok(x) && ok(y) && ok(z)).then(|| Ellipsoid::new_unchecked(x, y, z))
    }

    /// The radii along x, y and z, in meters.
    pub fn radii(&self) -> [f64; 3] {
        self.radii
    }

    /// The unit normal to the surface at a geodetic position, as 2.0's
    /// `geodeticSurfaceNormalCartographic`. Its height is ignored.
    pub fn geodetic_surface_normal_cartographic(&self, c: &Cartographic) -> [f64; 3] {
        let cos_lat = elementary::cos(c.latitude);
        normalize([
            cos_lat * elementary::cos(c.longitude),
            cos_lat * elementary::sin(c.longitude),
            elementary::sin(c.latitude),
        ])
    }

    /// The unit normal to the surface through the Earth-fixed point `p`, as
    /// 2.0's `geodeticSurfaceNormal`, or a refusal at the center. For a point
    /// off the surface it is the normal of the ellipsoid scaled through `p`,
    /// not the normal at `p`'s foot.
    pub fn geodetic_surface_normal(&self, p: [f64; 3]) -> Result<[f64; 3], Refusal> {
        if p[0].abs() < EPSILON14 && p[1].abs() < EPSILON14 && p[2].abs() < EPSILON14 {
            return Err(Refusal::AtCenter);
        }
        let o = self.one_over_radii_squared;
        Ok(normalize([p[0] * o[0], p[1] * o[1], p[2] * o[2]]))
    }

    /// The Earth-fixed position of a geodetic one, as 2.0's
    /// `cartographicToCartesian`.
    pub fn cartographic_to_cartesian(&self, c: &Cartographic) -> [f64; 3] {
        let n = self.geodetic_surface_normal_cartographic(c);
        let r2 = self.radii_squared;
        let k = [r2[0] * n[0], r2[1] * n[1], r2[2] * n[2]];
        let gamma = dot(n, k).sqrt();
        let s = 1.0 / gamma;
        let k = [k[0] * s, k[1] * s, k[2] * s];
        [
            k[0] + n[0] * c.height,
            k[1] + n[1] * c.height,
            k[2] + n[2] * c.height,
        ]
    }

    /// The geodetic position of an Earth-fixed one, as 2.0's
    /// `cartesianToCartographic`, with its height correction.
    ///
    /// The foot of the point ([`Self::scale_to_geodetic_surface`]) stops on a
    /// test of the step before it, without taking that step, so it can sit up
    /// to 3 micrometers off the ellipsoid along its normal, near the equator,
    /// and the height would be off by as much. The correction adds back the
    /// distance from the foot to the ellipsoid along the normal: the surface
    /// equation's residual over its gradient's length. 2.0's comment states
    /// what it was checked against: over 400 sampled points, heights within
    /// 2 nanometers of an exact reference. This crate inherits that statement
    /// through the record, which holds the TypeScript's height bit for bit;
    /// it hasn't checked accuracy against a reference of its own.
    pub fn cartesian_to_cartographic(&self, p: [f64; 3]) -> Result<Cartographic, Refusal> {
        let surface = self.scale_to_geodetic_surface(p)?;
        let n = self.geodetic_surface_normal(surface)?;
        let hx = p[0] - surface[0];
        let hy = p[1] - surface[1];
        let hz = p[2] - surface[2];
        let sign = js_sign(hx * p[0] + hy * p[1] + hz * p[2]);
        let o = self.one_over_radii_squared;
        let wx = surface[0] * o[0];
        let wy = surface[1] * o[1];
        let wz = surface[2] * o[2];
        let residual = surface[0] * wx + surface[1] * wy + surface[2] * wz - 1.0;
        Ok(Cartographic {
            longitude: elementary::atan2(n[1], n[0]),
            latitude: elementary::asin(n[2]),
            height: sign * (hx * hx + hy * hy + hz * hz).sqrt()
                + residual / (2.0 * (wx * wx + wy * wy + wz * wz).sqrt()),
        })
    }

    /// The foot of `p` on the surface along the geodetic normal: 1.x's Newton
    /// iteration, as 2.0's `scaleToGeodeticSurface`. Near the center (inside
    /// 1.x's tolerance) it is `p`'s radial projection; at the center itself it
    /// is refused. Unlike the TypeScript, the iteration is capped at
    /// [`MAX_NEWTON_STEPS`].
    pub fn scale_to_geodetic_surface(&self, p: [f64; 3]) -> Result<[f64; 3], Refusal> {
        self.foot(p).0
    }

    /// How many Newton steps [`Self::scale_to_geodetic_surface`] takes for
    /// `p` (0 inside the center tolerance), for the record's test of the cap.
    #[doc(hidden)]
    pub fn newton_steps(&self, p: [f64; 3]) -> u32 {
        self.foot(p).1
    }

    /// The foot of `p`, and the Newton steps it took.
    fn foot(&self, p: [f64; 3]) -> (Result<[f64; 3], Refusal>, u32) {
        let [px, py, pz] = p;
        let [ox, oy, oz] = self.one_over_radii;
        let [osx, osy, osz] = self.one_over_radii_squared;

        let x2 = px * px * ox * ox;
        let y2 = py * py * oy * oy;
        let z2 = pz * pz * oz * oz;
        let squared_norm = x2 + y2 + z2;
        let ratio = (1.0 / squared_norm).sqrt();

        if squared_norm < CENTER_TOLERANCE_SQUARED {
            let foot = if ratio.is_finite() {
                Ok([px * ratio, py * ratio, pz * ratio])
            } else {
                Err(Refusal::AtCenter)
            };
            return (foot, 0);
        }

        let ix = px * ratio;
        let iy = py * ratio;
        let iz = pz * ratio;
        let gx = ix * osx * 2.0;
        let gy = iy * osy * 2.0;
        let gz = iz * osz * 2.0;
        let mut lambda = ((1.0 - ratio) * (px * px + py * py + pz * pz).sqrt())
            / (0.5 * (gx * gx + gy * gy + gz * gz).sqrt());
        let mut correction = 0.0;
        let mut steps = 0u32;
        loop {
            lambda -= correction;
            let xm = 1.0 / (1.0 + lambda * osx);
            let ym = 1.0 / (1.0 + lambda * osy);
            let zm = 1.0 / (1.0 + lambda * osz);
            let xm2 = xm * xm;
            let ym2 = ym * ym;
            let zm2 = zm * zm;
            let func = x2 * xm2 + y2 * ym2 + z2 * zm2 - 1.0;
            let denominator = x2 * xm2 * xm * osx + y2 * ym2 * ym * osy + z2 * zm2 * zm * osz;
            correction = func / (-2.0 * denominator);
            steps += 1;
            // The TypeScript's `while (Math.abs(func) > EPSILON12)` ends on a
            // NaN residual too.
            if func.abs() <= EPSILON12 || func.is_nan() {
                return (Ok([px * xm, py * ym, pz * zm]), steps);
            }
            if steps >= MAX_NEWTON_STEPS {
                return (Err(Refusal::NoConvergence), steps);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_radii_that_would_make_a_bad_reciprocal() {
        assert!(Ellipsoid::from_radii(1.0, 2.0, 3.0).is_some());
        for bad in [0.0, -1.0, f64::NAN, f64::INFINITY, 1e200, 1e-200, 1e-158] {
            assert!(Ellipsoid::from_radii(bad, 1.0, 1.0).is_none(), "{bad}");
            assert!(Ellipsoid::from_radii(1.0, 1.0, bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn round_trips_a_geodetic_position_on_wgs84() {
        let e = Ellipsoid::WGS84;
        let c = Cartographic {
            longitude: -1.3,
            latitude: 0.7,
            height: 1234.5,
        };
        let back = e
            .cartesian_to_cartographic(e.cartographic_to_cartesian(&c))
            .unwrap();
        // A round trip through two different computations; this states
        // their agreement here, not the accuracy of either.
        assert!((back.longitude - c.longitude).abs() < 1e-15);
        assert!((back.latitude - c.latitude).abs() < 1e-15);
        assert!((back.height - c.height).abs() < 1e-8);
    }

    #[test]
    fn refuses_the_center_and_ends_on_a_non_finite_point() {
        let e = Ellipsoid::WGS84;
        assert_eq!(
            e.cartesian_to_cartographic([0.0; 3]),
            Err(Refusal::AtCenter)
        );
        assert_eq!(e.geodetic_surface_normal([0.0; 3]), Err(Refusal::AtCenter));
        // Near the center, the radial projection (to the rounding of 1/r²).
        let near = e.scale_to_geodetic_surface([1.0, 0.0, 0.0]).unwrap();
        assert!((near[0] - 6378137.0).abs() < 1e-8 && near[1] == 0.0 && near[2] == 0.0);
        // A NaN residual ends the loop as the TypeScript's does; an infinite
        // point comes back NaN, not stuck.
        let inf = e.scale_to_geodetic_surface([f64::INFINITY, 0.0, 0.0]);
        assert!(inf.is_err() || inf.unwrap().iter().any(|v| v.is_nan()));
    }

    #[test]
    fn refuses_a_point_the_iteration_cannot_settle_within_the_cap() {
        // Uncapped, this takes 73 steps (checked with a JavaScript copy of
        // the loop); the cap is 64.
        let e = Ellipsoid::from_radii(1e9, 1.0, 1e-3).unwrap();
        assert_eq!(
            e.scale_to_geodetic_surface([1e30; 3]),
            Err(Refusal::NoConvergence)
        );
        assert_eq!(
            e.cartesian_to_cartographic([1e30; 3]),
            Err(Refusal::NoConvergence)
        );
    }

    #[test]
    fn takes_javascript_sign_of_zero() {
        assert_eq!(js_sign(0.0).to_bits(), 0.0f64.to_bits());
        assert_eq!(js_sign(-0.0).to_bits(), (-0.0f64).to_bits());
        assert!(js_sign(f64::NAN).is_nan());
        assert_eq!(js_sign(-3.0), -1.0);
    }
}
