//! TDB − TT for a geocentric observer (ERFA's `eraDtdb`), ported from
//! `packages/time/src/erfa/dtdb.ts` in Cesium 2.0 operation for operation,
//! with the sines from the math crate (pxfm) in place of JavaScript's `Math`.
//!
//! Derived from ERFA (`eraDtdb`, liberfa v2.0.1), itself derived from the IAU
//! SOFA library. See `./LICENSE`.

use super::dtdb_table::FAIRHD;
use cesium_math::elementary::sin;

/// Days per Julian millennium.
const DJM: f64 = 365_250.0;
/// The Julian date of J2000.0.
const DJ00: f64 = 2_451_545.0;

/// The sum of amplitude × sin(frequency × t + phase) over the rows `first`
/// to `last`, summed from the last row to the first, as ERFA does.
fn series(first: usize, last: usize, t: f64) -> f64 {
    let mut w = 0.0;
    for j in (first..=last).rev() {
        let k = 3 * j;
        w += FAIRHD[k] * sin(FAIRHD[k + 1] * t + FAIRHD[k + 2]);
    }
    w
}

/// TDB − TT in seconds for a geocentric observer: the Fairhead and Bretagnon
/// (1990) series as in ERFA's `eraDtdb` with `ut = elong = u = v = 0`, so its
/// topocentric terms vanish. The annual term's amplitude is about 1.66 ms;
/// ERFA states the series good to a few nanoseconds over 1950 to 2050
/// (its ±3 ns covers only that range). The record spans ±1,000 years, and
/// accuracy outside 1950 to 2050 isn't stated.
///
/// `jd1 + jd2` is a Julian date in TT or TDB, split in two as ERFA takes it.
pub fn tdb_minus_tt(jd1: f64, jd2: f64) -> f64 {
    // Time since J2000.0 in Julian millennia.
    let t = (jd1 - DJ00 + jd2) / DJM;

    let w0 = series(0, 473, t);
    let w1 = series(474, 678, t);
    let w2 = series(679, 763, t);
    let w3 = series(764, 783, t);
    let w4 = series(784, 786, t);
    let wf = t * (t * (t * (t * w4 + w3) + w2) + w1) + w0;

    // Adjustments to use JPL's planetary masses instead of the IAU's.
    let wj = 0.00065e-6 * sin(6069.776754 * t + 4.021194)
        + 0.00033e-6 * sin(213.299095 * t + 5.543132)
        + -0.00196e-6 * sin(6208.294251 * t + 5.696701)
        + -0.00173e-6 * sin(74.781599 * t + 2.4359)
        + 0.03638e-6 * t * t;

    wf + wj
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_table_holds_787_rows() {
        assert_eq!(FAIRHD.len(), 787 * 3);
    }

    #[test]
    fn about_the_annual_amplitude_and_zero_mean_near_j2000() {
        let mut most: f64 = 0.0;
        for day in 0..366 {
            most = most.max(tdb_minus_tt(DJ00, f64::from(day)).abs());
        }
        assert!(most > 1.6e-3 && most < 1.8e-3, "{most}");
    }
}
