//! Chebyshev evaluation of SPICE type-2 records, ported from `@cesium/frames`'
//! `packages/frames/src/ephemeris/chebyshev.ts` operation for operation: only
//! `+ - * /` and `floor`, in 2.0's order, so the two agree bit for bit.

/// The most coefficients per axis this crate evaluates, the size of its
/// fixed buffers. DE440's segments have at most 14 and the lunar PCK's 10.
/// A segment with more is refused when read ([`super::daf::Refusal::TooManyCoefficients`]).
pub const MAX_COEFFICIENTS: usize = 64;

/// Evaluate one segment's type-2 records at `t`.
///
/// `records` is the segment's records back to back, each
/// `[MID, RADIUS, c0..cn for x, c0..cn for y, c0..cn for z]`, with
/// `record_size = 2 + 3 * (n + 1)`. The record is
/// `floor((t - init) / interval)` clamped to the first and last record, so an
/// exact boundary takes the later record (jplephem's rule) and times outside
/// the segment extrapolate the end records; the caller checks the span.
///
/// Returns `[x, y, z, vx, vy, vz]`: position in the record's unit (km for an
/// SPK, radians for a PCK's Euler angles), and velocity per second (the
/// derivative scaled by `1 / RADIUS`). A NaN `t`, no records, a record size
/// that isn't `2 + 3n` or more than [`MAX_COEFFICIENTS`] per axis give NaN.
pub fn evaluate(records: &[f64], record_size: usize, init: f64, interval: f64, t: f64) -> [f64; 6] {
    const NAN: [f64; 6] = [f64::NAN; 6];
    if record_size < 5 || !(record_size - 2).is_multiple_of(3) {
        return NAN;
    }
    let n = (record_size - 2) / 3; // coefficients per axis
    let count = records.len() / record_size;
    if count == 0 || n > MAX_COEFFICIENTS {
        return NAN;
    }
    let index = ((t - init) / interval).floor();
    if index.is_nan() {
        return NAN;
    }
    let index = index.max(0.0).min((count - 1) as f64) as usize;
    let base = index * record_size;
    let Some(record) = records.get(base..base + record_size) else {
        return NAN;
    };
    let mid = record[0];
    let radius = record[1];
    let x = (t - mid) / radius;

    // T_k(x) and dT_k/dx by recurrence, once for all three axes.
    let mut tk = [0.0f64; MAX_COEFFICIENTS];
    let mut dtk = [0.0f64; MAX_COEFFICIENTS];
    tk[0] = 1.0;
    if n > 1 {
        tk[1] = x;
        dtk[1] = 1.0;
    }
    for k in 2..n {
        tk[k] = 2.0 * x * tk[k - 1] - tk[k - 2];
        dtk[k] = 2.0 * tk[k - 1] + 2.0 * x * dtk[k - 1] - dtk[k - 2];
    }

    let mut out = [0.0f64; 6];
    for axis in 0..3 {
        let c = &record[2 + axis * n..2 + (axis + 1) * n];
        let mut p = 0.0;
        let mut v = 0.0;
        // Smallest terms first, so the large c0 (a PCK angle runs to
        // thousands of radians) is rounded once, by the last addition.
        for k in (0..n).rev() {
            p += c[k] * tk[k];
            v += c[k] * dtk[k];
        }
        out[axis] = p;
        out[3 + axis] = v / radius;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evaluates_a_line_and_its_rate() {
        // One record, two coefficients per axis: x = 5 + 2 * s, with
        // s = (t - 10) / 4, so dx/dt = 0.5.
        let records = [10.0, 4.0, 5.0, 2.0, 0.0, 1.0, -1.0, 0.0];
        let out = evaluate(&records, 8, 6.0, 8.0, 12.0);
        assert_eq!(out, [6.0, 0.5, -1.0, 0.5, 0.25, 0.0]);
    }

    #[test]
    fn nan_where_it_cannot_answer() {
        let records = [10.0, 4.0, 5.0, 2.0, 0.0, 1.0, -1.0, 0.0];
        assert!(evaluate(&records, 8, 6.0, 8.0, f64::NAN)[0].is_nan());
        assert!(evaluate(&records, 7, 6.0, 8.0, 0.0)[0].is_nan());
        assert!(evaluate(&[], 8, 6.0, 8.0, 0.0)[0].is_nan());
        let big = vec![1.0; 2 + 3 * (MAX_COEFFICIENTS + 1)];
        assert!(evaluate(&big, big.len(), 0.0, 1.0, 0.0)[0].is_nan());
        // Far outside clamps to an end record rather than failing.
        assert!(evaluate(&records, 8, 6.0, 8.0, 1e300)[0].is_finite());
    }
}
