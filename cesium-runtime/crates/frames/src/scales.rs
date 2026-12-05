//! The time scales: TT, TAI, UTC and TDB, ported from `@cesium/time`'s
//! `Instant` (`packages/time/src/Instant.ts` in Cesium 2.0) operation for
//! operation.
//!
//! A time is TT seconds past J2000 (JD 2451545.0 TT), one binary64, as 2.0's
//! `Instant` holds it and as it crosses into the runtime. UTC is milliseconds
//! since 1970, as JavaScript holds it. TAI and TDB are seconds past J2000 on
//! their own scales; TDB is SPICE's ephemeris time (ET). SPICE's own TDB − TT
//! is a short two-term formula, which differs from Fairhead and Bretagnon's
//! series (used here) at about the 10-microsecond level, so SPICE's `str2et`
//! won't match this bit for bit.
//!
//! Only `+ - * /`, `floor` and comparisons, except TDB: TDB − TT is ERFA's
//! series of sines ([`crate::erfa::tdb_minus_tt`]), and [`tt_from_tdb`] takes
//! a base-2 logarithm, both through the math crate (pxfm). 2.0 takes those
//! from JavaScript's `Math`, so its TDB agrees with this one within a stated
//! bound, and the rest bit for bit (2.0's `test/runtimeTimeRecord.test.ts`).
//!
//! UT1 needs Earth orientation's UT1 − UTC, which CS-1828 brings to this
//! crate.

use crate::erfa::tdb_minus_tt;
use crate::leap_seconds::LeapSeconds;
use cesium_math::elementary::log2;

/// UTC milliseconds since 1970 of 2000-01-01T12:00:00, J2000 read as if TT
/// were labeled UTC.
pub const J2000_UNIX_MS: f64 = 946_728_000_000.0;
/// TT − TAI in seconds, fixed by definition.
pub const TT_MINUS_TAI: f64 = 32.184;
/// The Julian date of J2000.0.
pub const JD_J2000: f64 = 2_451_545.0;
const DAY_MS: f64 = 86_400_000.0;

/// TT from UTC milliseconds since 1970. The subtraction of the epoch comes
/// first, so its large offset costs no precision.
pub fn tt_from_utc(utc_ms: f64, leap: &LeapSeconds) -> f64 {
    (utc_ms - J2000_UNIX_MS) / 1000.0 + leap.tai_minus_utc(utc_ms) + TT_MINUS_TAI
}

/// TT from TAI seconds past J2000.
pub fn tt_from_tai(tai: f64) -> f64 {
    tai + TT_MINUS_TAI
}

/// TAI seconds past J2000 from TT (TT − 32.184 s).
pub fn tai_from_tt(tt: f64) -> f64 {
    tt - TT_MINUS_TAI
}

/// The two-part Julian date (TT) that ERFA's routines take:
/// `[2451545.0, days past J2000]`.
pub fn jd_tt(tt: f64) -> [f64; 2] {
    [JD_J2000, tt / 86_400.0]
}

/// TDB seconds past J2000 (SPICE's ET) from TT. TDB − TT is ERFA's
/// geocentric series, about 1.7 ms at most, stated good to ±3 ns over 1950 to
/// 2050 only; outside that range its accuracy isn't stated, though the record
/// spans ±1,000 years. SPICE's own TDB − TT is a short two-term formula that
/// differs at about the 10-microsecond level, so `str2et` won't match bit for
/// bit.
pub fn tdb_from_tt(tt: f64) -> f64 {
    let [jd1, jd2] = jd_tt(tt);
    tt + tdb_minus_tt(jd1, jd2)
}

/// TT from TDB seconds past J2000 (SPICE's ET), inverting [`tdb_from_tt`]:
/// three Newton steps on TT (TDB − TT is below 2 ms and its rate below
/// 10⁻⁹, so three converge), then a search of the binary64 neighbors of TT
/// for the one whose TDB is nearest `et`. The result's TDB is `et` exactly or
/// within a unit in the last place: TT and TDB share a binade nearly
/// everywhere, but not every TDB is reachable from some TT.
pub fn tt_from_tdb(et: f64) -> f64 {
    let mut tt = et;
    for _ in 0..3 {
        tt += et - tdb_from_tt(tt);
    }
    if !tt.is_finite() {
        return tt;
    }
    let magnitude = if tt == 0.0 { 1.0 } else { tt.abs() };
    let ulp = power_of_two(log2(magnitude).floor() - 52.0);
    let mut best = tt;
    let mut best_error = (tdb_from_tt(tt) - et).abs();
    let mut k = -4.0;
    while k <= 4.0 && best_error > 0.0 {
        let candidate = tt + k * ulp;
        let error = (tdb_from_tt(candidate) - et).abs();
        if error < best_error {
            best = candidate;
            best_error = error;
        }
        k += 1.0;
    }
    best
}

/// UTC milliseconds since 1970 from TT, rounded to the millisecond. TAI − UTC
/// is read at the TAI time itself ([`LeapSeconds::tai_minus_utc_at_tai`]), so
/// the result is exact and never decreases. TAI is rounded to the
/// millisecond first: TAI − UTC is whole seconds, so that rounds UTC the same
/// way, and the step test below is then exact. UTC milliseconds can't name
/// the inserted second 23:59:60, so inside it the result holds at
/// 23:59:59.999, the last millisecond before the step.
pub fn utc_from_tt(tt: f64, leap: &LeapSeconds) -> f64 {
    let tai_ms = js_round(J2000_UNIX_MS + tai_from_tt(tt) * 1000.0);
    let dat = leap.tai_minus_utc_at_tai(tai_ms);
    let utc = tai_ms - 1000.0 * dat;
    if leap.tai_minus_utc(utc) != dat {
        // Inside an inserted second: `utc` already reads the next day. Leap
        // seconds end a UTC day, so the step is at the day boundary.
        return (utc / DAY_MS).floor() * DAY_MS - 1.0;
    }
    utc
}

/// JavaScript's `Math.round`: to the nearest integer, a half toward positive
/// infinity, with the sign of zero kept for −0.5 to −0.
fn js_round(x: f64) -> f64 {
    if !x.is_finite() || x == x.trunc() {
        return x;
    }
    let f = x.floor();
    let r = if x - f >= 0.5 { f + 1.0 } else { f };
    if r == 0.0 && x < 0.0 { -0.0 } else { r }
}

/// 2 to an integer power `e` (an integer-valued binary64), exactly: 0 below
/// the smallest subnormal, infinity above the largest finite power.
fn power_of_two(e: f64) -> f64 {
    if e > 1023.0 {
        f64::INFINITY
    } else if e >= -1022.0 {
        f64::from_bits(((e as i64 + 1023) as u64) << 52)
    } else if e >= -1074.0 {
        f64::from_bits(1u64 << (e as i64 + 1074))
    } else {
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn js_round_matches_javascript() {
        let cases = [
            (0.5, 1.0),
            (1.5, 2.0),
            (2.5, 3.0),
            (-0.5, -0.0),
            (-1.5, -1.0),
            (-2.5, -2.0),
            (-0.2, -0.0),
            (0.49999999999999994, 0.0),
            (4_503_599_627_370_495.5, 4_503_599_627_370_496.0),
        ];
        for (x, want) in cases {
            let got = js_round(x);
            assert_eq!(got.to_bits(), f64::to_bits(want), "Math.round({x})");
        }
        assert!(js_round(f64::NAN).is_nan());
        assert_eq!(js_round(f64::INFINITY), f64::INFINITY);
    }

    #[test]
    fn power_of_two_is_exact() {
        assert_eq!(power_of_two(0.0), 1.0);
        assert_eq!(power_of_two(-52.0), f64::EPSILON);
        assert_eq!(power_of_two(-1074.0), f64::from_bits(1));
        assert_eq!(power_of_two(-1075.0), 0.0);
        assert_eq!(power_of_two(1023.0), 2f64.powi(1023));
        assert_eq!(power_of_two(1024.0), f64::INFINITY);
    }

    #[test]
    fn j2000_and_tai() {
        let leap = LeapSeconds::built_in();
        // 2000-01-01T11:58:55.816 UTC is J2000 TT: TAI − UTC was 32 s.
        assert_eq!(tt_from_utc(J2000_UNIX_MS - 64_184.0, leap), 0.0);
        assert_eq!(tai_from_tt(0.0), -32.184);
        assert_eq!(tt_from_tai(-32.184), 0.0);
        assert_eq!(jd_tt(86_400.0), [JD_J2000, 1.0]);
    }

    #[test]
    fn utc_round_trips_and_holds_inside_a_leap_second() {
        let leap = LeapSeconds::built_in();
        let step = 1_483_228_800_000.0; // 2017-01-01T00:00:00 UTC
        for utc in [
            step - 1000.0,
            step - 1.0,
            step,
            step + 1.0,
            1_700_000_000_123.0,
        ] {
            assert_eq!(utc_from_tt(tt_from_utc(utc, leap), leap), utc);
        }
        // 2016-12-31T23:59:60.5: TT of 23:59:59 + 1.5 s.
        let inside = tt_from_utc(step - 1000.0, leap) + 1.5;
        assert_eq!(utc_from_tt(inside, leap), step - 1.0);
    }

    #[test]
    fn tdb_inverts() {
        for tt in [0.0, 1.0e8, -3.2e9, 7.9e8 + 0.123] {
            let et = tdb_from_tt(tt);
            assert_eq!(tdb_from_tt(tt_from_tdb(et)), et, "{tt}");
        }
        assert!(tt_from_tdb(f64::NAN).is_nan());
    }
}
