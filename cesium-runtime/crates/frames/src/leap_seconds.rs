//! The leap-second table: TAI − UTC as a step function of UTC, ported from
//! `@cesium/time`'s `LeapSeconds` (`packages/time/src/leapSeconds.ts` in
//! Cesium 2.0) operation for operation.
//!
//! [`BUILT_IN`] is the one copy of the built-in table (CS-1927): `@cesium/time`'s
//! `leapTable.ts` and its expiry are checked against it by 2.0's
//! `test/runtimeTimeRecord.test.ts`, through `vectors/time.txt`. A new leap
//! second, or a new IERS Bulletin C that moves the expiry, changes this file
//! first; the record and 2.0's test then name what 2.0 must follow.
//!
//! Times are UTC milliseconds since 1970 as binary64, as JavaScript holds
//! them, so the two sides agree bit for bit. Before the first step (1972) the
//! first step's value applies, 10 s; the rubber seconds before 1972 are out
//! of scope, as in 2.0. That answer is wrong there: TAI − UTC was about 1.4 s
//! in 1961, rose to about 9.9 s by the end of 1971, and is undefined before
//! 1961, so the error is up to about 8.6 s (more before 1961, where no value
//! exists). [`LeapSeconds::before_table`] tells a caller the instant is
//! before the table. The record locks the values, not that status.
//!
//! **Past the table's expiry** a newly announced leap second would be missed.
//! The table still answers there: [`LeapSeconds::is_expired`] says so, and
//! each caller decides. The reference-frame graph keeps 2.0's behavior (it
//! answers and warns, naming the expiry); the time side channel (CS-1828)
//! refuses. Whether the graph should refuse too is the owner's question,
//! raised by CS-1927.

use std::sync::OnceLock;

const DAY_MS: f64 = 86_400_000.0;
/// The modified Julian date of 1970-01-01 (the Unix epoch).
const MJD_OF_UNIX_EPOCH: f64 = 40_587.0;

/// The built-in table: NAIF's `naif0012.tls` (`DELTET/DELTA_AT`, SHA-256
/// `678e32bdb5a744117a467cd9601cd6b373f0e9bc9bbde1371d5eee39600a039b`), as
/// steps of UTC milliseconds since 1970 from which the value applies, and
/// TAI − UTC in seconds.
pub const BUILT_IN: [(f64, f64); 28] = [
    (63_072_000_000.0, 10.0),    // 1972-01-01
    (78_796_800_000.0, 11.0),    // 1972-07-01
    (94_694_400_000.0, 12.0),    // 1973-01-01
    (126_230_400_000.0, 13.0),   // 1974-01-01
    (157_766_400_000.0, 14.0),   // 1975-01-01
    (189_302_400_000.0, 15.0),   // 1976-01-01
    (220_924_800_000.0, 16.0),   // 1977-01-01
    (252_460_800_000.0, 17.0),   // 1978-01-01
    (283_996_800_000.0, 18.0),   // 1979-01-01
    (315_532_800_000.0, 19.0),   // 1980-01-01
    (362_793_600_000.0, 20.0),   // 1981-07-01
    (394_329_600_000.0, 21.0),   // 1982-07-01
    (425_865_600_000.0, 22.0),   // 1983-07-01
    (489_024_000_000.0, 23.0),   // 1985-07-01
    (567_993_600_000.0, 24.0),   // 1988-01-01
    (631_152_000_000.0, 25.0),   // 1990-01-01
    (662_688_000_000.0, 26.0),   // 1991-01-01
    (709_948_800_000.0, 27.0),   // 1992-07-01
    (741_484_800_000.0, 28.0),   // 1993-07-01
    (773_020_800_000.0, 29.0),   // 1994-07-01
    (820_454_400_000.0, 30.0),   // 1996-01-01
    (867_715_200_000.0, 31.0),   // 1997-07-01
    (915_148_800_000.0, 32.0),   // 1999-01-01
    (1_136_073_600_000.0, 33.0), // 2006-01-01
    (1_230_768_000_000.0, 34.0), // 2009-01-01
    (1_341_100_800_000.0, 35.0), // 2012-07-01
    (1_435_708_800_000.0, 36.0), // 2015-07-01
    (1_483_228_800_000.0, 37.0), // 2017-01-01
];

/// The built-in table's expiry, UTC milliseconds since 1970: 28 June 2027.
/// An LSK carries none, so this is the expiry IERS Bulletin C gave when
/// `naif0012.tls` was last checked against it: Bulletin C 72 (July 2026), as
/// the setup store's `Leap_Second.dat` states; that file is dated 2026-12-01,
/// the day it was read. Move it with each new
/// Bulletin C that announces no leap second; add a step to [`BUILT_IN`] when
/// one is announced.
pub const BUILT_IN_EXPIRES: f64 = 1_814_140_800_000.0;

/// The most bytes [`LeapSeconds::from_iers`] reads. IERS's file is about
/// 2 KB; a table a host passes is untrusted bytes.
pub const MAX_IERS_BYTES: usize = 64 * 1024;
/// The most steps a table may hold. There have been 28 since 1972.
pub const MAX_STEPS: usize = 1024;

/// Why [`LeapSeconds::from_iers`] refuses a text.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum IersRefusal {
    /// Longer than [`MAX_IERS_BYTES`].
    TooLong,
    /// More data lines than [`MAX_STEPS`].
    TooManySteps,
    /// No data line.
    NoSteps,
    /// No `#File expires on <day> <Month> <year>` line.
    NoExpiry,
    /// Two steps start at the same time.
    RepeatedStep,
    /// A TAI − UTC value that isn't a whole number of seconds. Since 1972 a
    /// step has been one second; the conversions assume whole seconds.
    FractionalOffset,
    /// A step whose start isn't a whole UTC day (its MJD isn't an integer).
    PartialDayStart,
    /// A step whose TAI start (`start + 1000 × offset`) doesn't come after
    /// the one before it. `utc_from_tt` and the TAI search need it to
    /// increase.
    TaiStartNotIncreasing,
}

/// A leap-second table: the steps of TAI − UTC and the table's expiry.
#[derive(Clone, Debug, PartialEq)]
pub struct LeapSeconds {
    /// UTC milliseconds since 1970 from which each step applies, increasing.
    starts: Vec<f64>,
    /// TAI − UTC in seconds from each step.
    offsets: Vec<f64>,
    /// UTC milliseconds since 1970 at which the table stops being
    /// authoritative.
    expires: f64,
}

impl LeapSeconds {
    /// The built-in table ([`BUILT_IN`], expiring at [`BUILT_IN_EXPIRES`]).
    pub fn built_in() -> &'static LeapSeconds {
        static TABLE: OnceLock<LeapSeconds> = OnceLock::new();
        TABLE.get_or_init(|| LeapSeconds {
            starts: BUILT_IN.iter().map(|s| s.0).collect(),
            offsets: BUILT_IN.iter().map(|s| s.1).collect(),
            expires: BUILT_IN_EXPIRES,
        })
    }

    /// Reads IERS's `Leap_Second.dat` (Bulletin C), as 2.0's
    /// `LeapSeconds.fromIers` does. Data lines are `MJD day month year
    /// TAI-UTC`; a `#File expires on <day> <Month> <year>` comment gives the
    /// expiry. A line that isn't data or that comment is skipped.
    ///
    /// Stricter than 2.0's: it refuses a text longer than
    /// [`MAX_IERS_BYTES`], more than [`MAX_STEPS`] steps and two steps at the
    /// same time, a TAI − UTC that isn't whole seconds, a step that doesn't
    /// start on a whole UTC day and steps whose TAI starts don't increase, and
    /// reads the expiry's day as 1 to 31 and its year as
    /// exactly four digits.
    pub fn from_iers(text: &str) -> Result<LeapSeconds, IersRefusal> {
        if text.len() > MAX_IERS_BYTES {
            return Err(IersRefusal::TooLong);
        }
        let mut rows: Vec<(f64, f64)> = Vec::new();
        let mut expires = None;
        for raw in text.lines() {
            let line = raw.trim();
            if line.starts_with('#') {
                if let Some(at) = expiry_in(line) {
                    expires = Some(at);
                }
                continue;
            }
            let fields: Vec<&str> = line.split_whitespace().collect();
            if fields.len() < 5 {
                continue;
            }
            let (Ok(mjd), Ok(offset)) = (fields[0].parse::<f64>(), fields[4].parse::<f64>()) else {
                continue;
            };
            if !mjd.is_finite() || !offset.is_finite() {
                continue;
            }
            if rows.len() == MAX_STEPS {
                return Err(IersRefusal::TooManySteps);
            }
            if offset.fract() != 0.0 {
                return Err(IersRefusal::FractionalOffset);
            }
            if mjd.fract() != 0.0 {
                return Err(IersRefusal::PartialDayStart);
            }
            rows.push(((mjd - MJD_OF_UNIX_EPOCH) * DAY_MS, offset));
        }
        if rows.is_empty() {
            return Err(IersRefusal::NoSteps);
        }
        let Some(expires) = expires else {
            return Err(IersRefusal::NoExpiry);
        };
        rows.sort_by(|a, b| a.0.total_cmp(&b.0));
        if rows.windows(2).any(|w| w[0].0 == w[1].0) {
            return Err(IersRefusal::RepeatedStep);
        }
        if rows
            .windows(2)
            .any(|w| w[1].0 + w[1].1 * 1000.0 <= w[0].0 + w[0].1 * 1000.0)
        {
            return Err(IersRefusal::TaiStartNotIncreasing);
        }
        Ok(LeapSeconds {
            starts: rows.iter().map(|r| r.0).collect(),
            offsets: rows.iter().map(|r| r.1).collect(),
            expires,
        })
    }

    /// UTC milliseconds since 1970 at which the table stops being
    /// authoritative.
    pub fn expires(&self) -> f64 {
        self.expires
    }

    /// The steps, as (UTC milliseconds since 1970 from which it applies,
    /// TAI − UTC in seconds).
    pub fn steps(&self) -> impl Iterator<Item = (f64, f64)> + '_ {
        self.starts
            .iter()
            .copied()
            .zip(self.offsets.iter().copied())
    }

    /// TAI − UTC in seconds at a UTC time (milliseconds since 1970). Before
    /// the first step it gives the first step's value.
    pub fn tai_minus_utc(&self, utc_ms: f64) -> f64 {
        let s = &self.starts;
        let mut lo = 0;
        let mut hi = s.len() - 1;
        while lo < hi {
            let mid = (lo + hi).div_ceil(2);
            if s[mid] <= utc_ms {
                lo = mid;
            } else {
                hi = mid - 1;
            }
        }
        self.offsets[lo]
    }

    /// TAI − UTC in seconds at a TAI time, given as TAI milliseconds on the
    /// same scale as UTC milliseconds since 1970 (a UTC time plus 1000 ×
    /// TAI − UTC). Unlike [`Self::tai_minus_utc`] it is exact inside a leap
    /// second, where UTC milliseconds can't name the instant: a step applies
    /// from its own TAI start, `start + 1000 × offset`, so the second
    /// 23:59:60 still reads the old value.
    pub fn tai_minus_utc_at_tai(&self, tai_ms: f64) -> f64 {
        let s = &self.starts;
        let o = &self.offsets;
        let mut lo = 0;
        let mut hi = s.len() - 1;
        while lo < hi {
            let mid = (lo + hi).div_ceil(2);
            if s[mid] + o[mid] * 1000.0 <= tai_ms {
                lo = mid;
            } else {
                hi = mid - 1;
            }
        }
        o[lo]
    }

    /// Whether a UTC time (milliseconds since 1970) is before the table's
    /// first step. There [`Self::tai_minus_utc`] gives the first step's value
    /// (10 s for the built-in table), which is wrong: real TAI − UTC was about
    /// 1.4 s in 1961 and about 9.9 s by the end of 1971, and is undefined
    /// before 1961. A NaN is not before.
    pub fn before_table(&self, utc_ms: f64) -> bool {
        utc_ms < self.starts[0]
    }

    /// Whether the table is past its expiry at a UTC time (milliseconds
    /// since 1970).
    pub fn is_expired(&self, utc_ms: f64) -> bool {
        utc_ms > self.expires
    }
}

const MONTHS: [&str; 12] = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
];

/// The expiry in a `#File expires on <day> <Month> <year>` comment, in UTC
/// milliseconds since 1970, or `None` when the line isn't one.
fn expiry_in(line: &str) -> Option<f64> {
    let lower = line.to_ascii_lowercase();
    let words: Vec<&str> = lower.split_whitespace().collect();
    let at = words
        .windows(3)
        .position(|w| w[0].ends_with("file") && w[1] == "expires" && w[2] == "on")?;
    let rest = words.get(at + 3..at + 6)?;
    let day: u32 = rest[0].parse().ok().filter(|d| (1..=31).contains(d))?;
    let month = MONTHS.iter().position(|m| *m == rest[1])?;
    if rest[2].len() != 4 || !rest[2].bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let year: i64 = rest[2].parse().ok()?;
    let days = days_from_civil(year, month as i64 + 1, i64::from(day));
    Some(days as f64 * DAY_MS)
}

/// Days from 1970-01-01 to a date of the proleptic Gregorian calendar
/// (month 1 to 12; a day past the month's end rolls over, as `Date.UTC`'s
/// does). Howard Hinnant's `days_from_civil`.
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "\
#  Value of TAI-UTC in second valid beetween the initial value until
#  the epoch given on the next line. The last line reads that NO
#  leap second was introduced since the corresponding date
#
#  File expires on 28 June 2027
#
#    MJD        Date        TAI-UTC (s)
#           day month year
#    ---    --------------   ------
#
    41317.0    1  1 1972       10
    41499.0    1  7 1972       11
    57754.0    1  1 2017       37
";

    #[test]
    fn the_built_in_table_steps_once_a_second() {
        let t = LeapSeconds::built_in();
        assert_eq!(t.steps().count(), 28);
        assert!(
            t.steps()
                .zip(t.steps().skip(1))
                .all(|(a, b)| a.0 < b.0 && b.1 == a.1 + 1.0)
        );
        assert_eq!(t.tai_minus_utc(0.0), 10.0);
        assert_eq!(t.tai_minus_utc(1_483_228_800_000.0 - 1.0), 36.0);
        assert_eq!(t.tai_minus_utc(1_483_228_800_000.0), 37.0);
        assert_eq!(t.tai_minus_utc(f64::INFINITY), 37.0);
    }

    #[test]
    fn inside_a_leap_second_tai_reads_the_old_value() {
        let t = LeapSeconds::built_in();
        let start = 1_483_228_800_000.0;
        // 2016-12-31T23:59:60.5 UTC is TAI 36.5 s past UTC midnight's
        // TAI-scale name, minus 500 ms.
        assert_eq!(t.tai_minus_utc_at_tai(start + 36_500.0), 36.0);
        assert_eq!(t.tai_minus_utc_at_tai(start + 37_000.0), 37.0);
    }

    #[test]
    fn the_built_in_expiry_is_28_june_2027() {
        assert_eq!(
            days_from_civil(2027, 6, 28) as f64 * DAY_MS,
            BUILT_IN_EXPIRES
        );
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(days_from_civil(1969, 12, 31), -1);
        assert_eq!(days_from_civil(2024, 2, 30), days_from_civil(2024, 3, 1));
        let t = LeapSeconds::built_in();
        assert!(!t.is_expired(BUILT_IN_EXPIRES));
        assert!(t.is_expired(BUILT_IN_EXPIRES + 1.0));
    }

    #[test]
    fn says_when_an_instant_is_before_the_table() {
        let t = LeapSeconds::built_in();
        let first = BUILT_IN[0].0;
        assert!(t.before_table(first - 1.0));
        assert!(t.before_table(f64::NEG_INFINITY));
        assert!(!t.before_table(first));
        assert!(t.before_table(0.0)); // 1970
        assert!(!t.before_table(first + 1.0));
        assert!(!t.before_table(f64::NAN));
        // The answer there is unchanged: the first step's value.
        assert_eq!(t.tai_minus_utc(first - 1.0), 10.0);
        assert!(!t.is_expired(first - 1.0));
    }

    #[test]
    fn reads_iers_leap_second_dat() {
        let t = LeapSeconds::from_iers(SAMPLE).unwrap();
        assert_eq!(t.expires(), BUILT_IN_EXPIRES);
        assert_eq!(
            t.steps().collect::<Vec<_>>(),
            vec![
                (63_072_000_000.0, 10.0),
                (78_796_800_000.0, 11.0),
                (1_483_228_800_000.0, 37.0)
            ]
        );
    }

    #[test]
    fn refuses_what_it_cannot_trust() {
        assert_eq!(
            LeapSeconds::from_iers("#File expires on 1 January 2030\n"),
            Err(IersRefusal::NoSteps)
        );
        assert_eq!(
            LeapSeconds::from_iers("41317.0 1 1 1972 10\n"),
            Err(IersRefusal::NoExpiry)
        );
        assert_eq!(
            LeapSeconds::from_iers(
                "#File expires on 1 January 2030\n41317.0 1 1 1972 10\n41317.0 1 1 1972 11\n"
            ),
            Err(IersRefusal::RepeatedStep)
        );
        let long = "#".repeat(MAX_IERS_BYTES + 1);
        assert_eq!(LeapSeconds::from_iers(&long), Err(IersRefusal::TooLong));
        let mut many = String::from("#File expires on 1 January 2030\n");
        for i in 0..=MAX_STEPS {
            many.push_str(&format!("{} 1 1 1972 10\n", 41317 + i));
        }
        assert_eq!(
            LeapSeconds::from_iers(&many),
            Err(IersRefusal::TooManySteps)
        );
        let head = "#File expires on 1 January 2030\n";
        assert_eq!(
            LeapSeconds::from_iers(&format!("{head}41317.0 1 1 1972 10.5\n")),
            Err(IersRefusal::FractionalOffset)
        );
        assert_eq!(
            LeapSeconds::from_iers(&format!("{head}41317.5 1 1 1972 10\n")),
            Err(IersRefusal::PartialDayStart)
        );
        // An offset that drops by a day's worth puts the later step's TAI
        // start before the earlier one's.
        assert_eq!(
            LeapSeconds::from_iers(&format!(
                "{head}41317.0 1 1 1972 10\n41318.0 1 1 1972 -86400\n"
            )),
            Err(IersRefusal::TaiStartNotIncreasing)
        );
        // A month name it doesn't know leaves no expiry.
        assert_eq!(
            LeapSeconds::from_iers("#File expires on 1 Jun 2030\n41317.0 1 1 1972 10\n"),
            Err(IersRefusal::NoExpiry)
        );
    }
}
