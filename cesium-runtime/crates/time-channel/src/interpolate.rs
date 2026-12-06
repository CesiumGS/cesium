//! CZML's three interpolation algorithms and the unit quaternion's
//! conversion, ported operation for operation from CesiumJS 1.x (the
//! pinned 1.147: `@cesium/core` 0.1.1's `LinearApproximation`,
//! `LagrangePolynomialApproximation`, `HermitePolynomialApproximation` and
//! `Quaternion`), so that where both use only `+ - * /` and `sqrt` the
//! answers are the same bits. 2.0's `test/runtimeTimeChannelRecord.test.ts`
//! checks that against 1.x itself.
//!
//! Two differences here are deliberate (the third of the three from 1.x is
//! forward `HOLD`'s, in `evaluate.rs`), and the record holds a case of each:
//!
//! - 1.x's Hermite without derivatives (`interpolateOrderZero`) keeps one
//!   "highest nonzero order" for all of a value's components, set by the
//!   last component whose divided differences of some order are all zero: a
//!   position whose z stays 0 (an equatorial orbit) drops the top-order term
//!   of x and y too. Here every component keeps all its terms, which is the
//!   polynomial CZML names.
//! - 1.x's Hermite with derivatives (`interpolate`) starts its highest order
//!   at -1 (`fillCoefficientList`'s `highestNonZero`), so when every
//!   divided difference past order 0 is zero (a stationary position with
//!   zero velocity) it sums no term and gives (0, 0, 0) between samples.
//!   Here the order-0 term always counts, so it gives the position.
//!
//! Every function takes times relative to the window's last sample (`xs`,
//! and `x` for the time asked), as 1.x's `SampledProperty` builds its
//! tables, and writes `out.len()` components.

/// 1.x's `LinearApproximation.interpolateOrderZero`: two samples. `stride`
/// is the numbers per sample in `ys`.
pub fn linear(x: f64, xs: &[f64], ys: &[f64], stride: usize, out: &mut [f64]) {
    let (x0, x1) = (xs[0], xs[1]);
    for (i, slot) in out.iter_mut().enumerate() {
        let y0 = ys[i];
        let y1 = ys[i + stride];
        *slot = ((y1 - y0) * x + x1 * y0 - x0 * y1) / (x1 - x0);
    }
}

/// 1.x's `LagrangePolynomialApproximation.interpolateOrderZero`.
pub fn lagrange(x: f64, xs: &[f64], ys: &[f64], stride: usize, out: &mut [f64]) {
    out.fill(0.0);
    let n = xs.len();
    for i in 0..n {
        let mut coefficient = 1.0;
        for j in 0..n {
            if j != i {
                let diff = xs[i] - xs[j];
                coefficient *= (x - xs[j]) / diff;
            }
        }
        for (c, slot) in out.iter_mut().enumerate() {
            *slot += coefficient * ys[i * stride + c];
        }
    }
}

/// Room for Hermite's divided differences, reused across a job's values.
#[derive(Default)]
pub struct HermiteScratch {
    nodes: Vec<f64>,
    column: Vec<f64>,
    newton: Vec<f64>,
}

/// `n!` for the small orders Hermite asks (at most `MAX_DERIVATIVES`), as
/// 1.x's `CesiumMath.factorial`: exact.
fn factorial(n: usize) -> f64 {
    (1..=n).fold(1.0, |acc, k| acc * k as f64)
}

/// 1.x's `HermitePolynomialApproximation`: `interpolate` when the samples
/// carry `derivatives` derivatives (each sample is its value, then each
/// derivative, `out.len()` numbers apiece), and `interpolateOrderZero` when
/// they carry none (see the module's note on the two differences).
///
/// Newton's divided differences on the nodes, each sample's time repeated
/// once per derivative it carries; across a repeated node the difference of
/// order `k` is the sample's `k`-th derivative over `k!`. Then the sum of
/// each coefficient times the product of `(x - node)` over the nodes before
/// it, in 1.x's order.
pub fn hermite(
    x: f64,
    xs: &[f64],
    ys: &[f64],
    derivatives: usize,
    out: &mut [f64],
    scratch: &mut HermiteScratch,
) {
    let components = out.len();
    let repeat = derivatives + 1;
    let per = components * repeat;
    let m = xs.len() * repeat;
    let node = |k: usize| k / repeat;

    scratch.nodes.clear();
    scratch.nodes.extend((0..m).map(|k| xs[node(k)]));
    scratch.newton.clear();
    scratch.newton.resize(components * m, 0.0);
    scratch.column.clear();
    scratch.column.resize(m, 0.0);

    // 1.x's `interpolate` sums up to the highest order whose numerators
    // aren't all zero, over every component, from -1 (no term at all); here
    // from 0, so a constant keeps its value (see the module's note). Its
    // `interpolateOrderZero` (no derivatives) sums every order here.
    let mut highest = if derivatives == 0 { m - 1 } else { 0 };
    for s in 0..components {
        let column = &mut scratch.column;
        for (j, slot) in column.iter_mut().enumerate() {
            *slot = ys[node(j) * per + s];
        }
        scratch.newton[s * m] = column[0];
        for i in 1..m {
            let mut nonzero = false;
            for j in 0..m - i {
                let zj = scratch.nodes[j];
                let zn = scratch.nodes[j + i];
                let (numerator, coefficient) = if zn - zj <= 0.0 {
                    let derivative = ys[node(j) * per + components * i + s];
                    (derivative, derivative / factorial(i))
                } else {
                    let difference = column[j + 1] - column[j];
                    (difference, difference / (zn - zj))
                };
                column[j] = coefficient;
                nonzero = nonzero || numerator != 0.0;
            }
            scratch.newton[s * m + i] = column[0];
            if derivatives > 0 && nonzero {
                highest = highest.max(i);
            }
        }
    }

    out.fill(0.0);
    let mut term = 1.0;
    for i in 0..=highest {
        if i > 0 {
            term *= x - scratch.nodes[i - 1];
        }
        for (s, slot) in out.iter_mut().enumerate() {
            *slot += scratch.newton[s * m + i] * term;
        }
    }
}

/// A quaternion as `[x, y, z, w]`.
pub type Quaternion = [f64; 4];

/// 1.x's `Quaternion.multiply(left, right)`.
pub fn multiply(l: Quaternion, r: Quaternion) -> Quaternion {
    let [lx, ly, lz, lw] = l;
    let [rx, ry, rz, rw] = r;
    [
        lw * rx + lx * rw + ly * rz - lz * ry,
        lw * ry - lx * rz + ly * rw + lz * rx,
        lw * rz + lx * ry - ly * rx + lz * rw,
        lw * rw - lx * rx - ly * ry - lz * rz,
    ]
}

/// 1.x's `CesiumMath.EPSILON6`.
const EPSILON6: f64 = 0.000001;

/// 1.x's `Quaternion.convertPackedArrayForInterpolation`: each sample in
/// the window as a rotation vector (axis times angle) relative to the
/// window's last sample, taking the shorter way round.
pub fn rotation_vector(q: Quaternion, last_conjugate: Quaternion) -> [f64; 3] {
    let mut t = multiply(q, last_conjugate);
    if t[3] < 0.0 {
        t = [-t[0], -t[1], -t[2], -t[3]];
    }
    let w = t[3];
    // `computeAxis`.
    let axis = if (w - 1.0).abs() < EPSILON6 || (w + 1.0).abs() < EPSILON6 {
        [1.0, 0.0, 0.0]
    } else {
        let scalar = 1.0 / (1.0 - w * w).sqrt();
        [t[0] * scalar, t[1] * scalar, t[2] * scalar]
    };
    // `computeAngle`.
    let angle = if (w - 1.0).abs() < EPSILON6 {
        0.0
    } else {
        2.0 * cesium_math::elementary::acos(w)
    };
    [axis[0] * angle, axis[1] * angle, axis[2] * angle]
}

/// 1.x's `Quaternion.unpackInterpolationResult`: the interpolated rotation
/// vector applied to the window's last sample.
pub fn from_rotation_vector(r: [f64; 3], last: Quaternion) -> Quaternion {
    let magnitude = (r[0] * r[0] + r[1] * r[1] + r[2] * r[2]).sqrt();
    let rotation = if magnitude == 0.0 {
        [0.0, 0.0, 0.0, 1.0]
    } else {
        // `fromAxisAngle`, which normalizes its axis first.
        let length = (r[0] * r[0] + r[1] * r[1] + r[2] * r[2]).sqrt();
        let axis = [r[0] / length, r[1] / length, r[2] / length];
        let half = magnitude / 2.0;
        let s = cesium_math::elementary::sin(half);
        [
            axis[0] * s,
            axis[1] * s,
            axis[2] * s,
            cesium_math::elementary::cos(half),
        ]
    };
    multiply(rotation, last)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn linear_and_lagrange_reproduce_a_line_and_a_cubic() {
        let xs = [-3.0, -2.0, -1.0, 0.0];
        let ys: Vec<f64> = xs.iter().map(|&x| x * x * x - 2.0 * x + 1.0).collect();
        let mut out = [0.0];
        lagrange(-1.5, &xs, &ys, 1, &mut out);
        assert!((out[0] - (-3.375 + 3.0 + 1.0)).abs() < 1e-12);
        linear(-0.5, &xs[2..], &ys[2..], 1, &mut out);
        assert_eq!(out[0], (ys[2] + ys[3]) / 2.0);
    }

    #[test]
    fn hermite_with_velocities_fits_a_cubic_through_two_samples() {
        // y = x^3, y' = 3x^2, at x = -1 and 0: the cubic itself.
        let xs = [-1.0, 0.0];
        let ys = [-1.0, 3.0, 0.0, 0.0];
        let mut out = [0.0];
        let mut scratch = HermiteScratch::default();
        hermite(-0.5, &xs, &ys, 1, &mut out, &mut scratch);
        assert_eq!(out[0], -0.125);
        // Without derivatives it is the interpolating polynomial: here a line.
        hermite(-0.5, &xs, &[-1.0, 0.0], 0, &mut out, &mut scratch);
        assert_eq!(out[0], -0.5);
    }

    #[test]
    fn a_rotation_vector_round_trips() {
        let half = 0.3f64;
        let q = [0.0, 0.0, half.sin(), half.cos()];
        let identity = [0.0, 0.0, 0.0, 1.0];
        let r = rotation_vector(q, identity);
        assert!((r[2] - 0.6).abs() < 1e-15);
        let back = from_rotation_vector(r, identity);
        for k in 0..4 {
            assert!((back[k] - q[k]).abs() < 1e-15);
        }
        assert_eq!(from_rotation_vector([0.0; 3], q), q);
    }
}
