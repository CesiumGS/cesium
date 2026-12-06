//! SPK and binary PCK segments, ported from `@cesium/frames`'
//! `packages/frames/src/ephemeris/spk.ts` check for check: type 2
//! (Chebyshev, position only) in both, and the discrete-state SPK types 8,
//! 9, 12 and 13 (states at epochs, with the interpolation SPICE uses for
//! the type). [`Kernel::read`] reads an SPK as 2.0's `readSpk` does and a
//! PCK as its `readDaf` does (type 2 only).
//!
//! Each segment is checked when read, not when its data is first used, so a
//! kernel that reads is whole. Interpolating the discrete-state types is the
//! trajectories' work, with the graph (`docs/design/frames-graph-in-cesium-runtime.md`,
//! section 12.1, item 3); this module only reads them.

use super::chebyshev::MAX_COEFFICIENTS;
use super::daf::{Daf, Limits, Refusal};

/// Which kind of kernel a DAF is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KernelKind {
    /// An SPK: positions (and velocities) of bodies.
    Spk,
    /// A binary PCK: orientation angles of body-fixed reference frames.
    Pck,
}

/// One type-2 segment of an SPK or binary PCK.
#[derive(Clone, Debug, PartialEq)]
pub struct Chebyshev {
    /// The segment's position in the file's summaries, from 0.
    pub index: usize,
    /// SPK: the target body's NAIF ID. PCK: the body-fixed frame's class ID
    /// (31008 for the Moon's principal axes).
    pub target: i32,
    /// SPK: the center body's NAIF ID. A PCK has none: 0.
    pub center: i32,
    /// The NAIF ID of the reference frame the positions or angles refer to
    /// (1 is J2000, which DE440 takes as the ICRF).
    pub frame: i32,
    /// First covered instant, TDB seconds past J2000.
    pub start: f64,
    /// Last covered instant, TDB seconds past J2000.
    pub end: f64,
    /// TDB seconds past J2000 at the start of the first record.
    pub init: f64,
    /// Seconds each record covers.
    pub interval: f64,
    /// Doubles per record: 2 + 3 × (coefficients per axis).
    pub record_size: usize,
    /// Records in the segment.
    pub count: usize,
    /// The 1-based double address of the first record.
    pub initial: i64,
    /// The segment's name.
    pub name: String,
}

/// Interpolation for a discrete-state segment.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    Lagrange,
    Hermite,
}

/// A discrete-state SPK segment (types 8, 9, 12 and 13), copied out of the
/// file.
#[derive(Clone, Debug, PartialEq)]
pub struct States {
    pub index: usize,
    /// 8, 9, 12 or 13.
    pub kind: i32,
    pub target: i32,
    pub center: i32,
    pub frame: i32,
    pub name: String,
    pub start: f64,
    pub end: f64,
    /// TDB seconds past J2000. Types 8 and 12 are expanded from their first
    /// epoch and step.
    pub epochs: Vec<f64>,
    /// Six values per epoch (x, y, z, vx, vy, vz), km and km/s as stored.
    pub states: Vec<f64>,
    /// Degree + 1 for types 8 and 9; the stored value + 1 for 12 and 13.
    pub window: usize,
    pub method: Method,
}

/// A segment of a kernel.
#[derive(Clone, Debug, PartialEq)]
pub enum Segment {
    Chebyshev(Chebyshev),
    States(States),
}

/// An SPK or binary PCK read from untrusted bytes, borrowing them.
#[derive(Clone, Debug)]
pub struct Kernel<'a> {
    pub daf: Daf<'a>,
    pub kind: KernelKind,
    pub segments: Vec<Segment>,
}

const STATE_TYPES: [i32; 4] = [8, 9, 12, 13];

impl<'a> Kernel<'a> {
    /// Read every segment of a little-endian SPK (types 2, 8, 9, 12 and 13)
    /// or binary PCK (type 2).
    pub fn read(bytes: &'a [u8], limits: &Limits) -> Result<Kernel<'a>, Refusal> {
        Kernel::read_with(bytes, limits, true)
    }

    /// As [`Kernel::read`], with the same checks and refusals, but the
    /// discrete-state segments' epochs and states aren't copied: they are
    /// left empty. For readers that use only the type-2 segments.
    pub(crate) fn read_type_2(bytes: &'a [u8], limits: &Limits) -> Result<Kernel<'a>, Refusal> {
        Kernel::read_with(bytes, limits, false)
    }

    fn read_with(
        bytes: &'a [u8],
        limits: &Limits,
        copy_states: bool,
    ) -> Result<Kernel<'a>, Refusal> {
        let daf = Daf::read(bytes, limits)?;
        // The old "NAIF/DAF" ID carries no kind: ND=2, NI=6 is an SPK, and
        // anything else is taken as a PCK.
        let kind = match daf.id.as_str() {
            "NAIF/DAF" if daf.ni == 6 => KernelKind::Spk,
            "NAIF/DAF" => KernelKind::Pck,
            "DAF/SPK" => KernelKind::Spk,
            _ => KernelKind::Pck,
        };
        let spk = kind == KernelKind::Spk;
        // SPK: target, center, frame, type, initial, final. PCK: target,
        // frame, type, initial, final.
        let expected_ni = if spk { 6 } else { 5 };
        if daf.nd != 2 || daf.ni != expected_ni {
            return Err(Refusal::WrongSummarySize {
                nd: daf.nd,
                ni: daf.ni,
            });
        }
        let mut segments = Vec::with_capacity(daf.summaries.len());
        // The doubles the discrete-state segments may copy in all: 7/6 of
        // the file's. A segment copies 7 doubles per state (six of state, one
        // epoch) and holds at least 6 per state in the file (types 8 and 12,
        // which expand their epochs from a first epoch and a step), so
        // segments that don't share data never pass it. Summaries that point
        // at the same states again are refused past it.
        let doubles = bytes.len() / 8;
        let mut budget = doubles + doubles / 6;
        for (index, summary) in daf.summaries.iter().enumerate() {
            let (start, end) = (summary.doubles[0], summary.doubles[1]);
            let i = &summary.ints;
            let (target, center, frame, kind, initial, last) = if spk {
                (i[0], i[1], i[2], i[3], i[4], i[5])
            } else {
                (i[0], 0, i[1], i[2], i[3], i[4])
            };
            let head = Head {
                index,
                kind,
                target,
                center,
                frame,
                start,
                end,
                initial: i64::from(initial),
                last: i64::from(last),
                name: &summary.name,
            };
            segments.push(if spk && STATE_TYPES.contains(&kind) {
                Segment::States(read_states(&daf, &head, &mut budget, copy_states)?)
            } else if kind == 2 {
                Segment::Chebyshev(read_chebyshev(&daf, &head)?)
            } else {
                return Err(Refusal::UnsupportedType {
                    segment: index,
                    kind,
                });
            });
        }
        Ok(Kernel {
            daf,
            kind,
            segments,
        })
    }

    /// As [`Kernel::read`], refusing a PCK, as 2.0's `readSpk` does.
    pub fn read_spk(bytes: &'a [u8], limits: &Limits) -> Result<Kernel<'a>, Refusal> {
        let kernel = Kernel::read(bytes, limits)?;
        if kernel.kind != KernelKind::Spk {
            return Err(Refusal::NotSpk);
        }
        Ok(kernel)
    }

    /// The type-2 segments, in file order.
    pub fn chebyshev(&self) -> impl Iterator<Item = &Chebyshev> {
        self.segments.iter().filter_map(|s| match s {
            Segment::Chebyshev(c) => Some(c),
            Segment::States(_) => None,
        })
    }

    /// A type-2 segment's records, copied out of the file. Not public:
    /// summaries may point at the same records again and again, so each
    /// caller charges the copy to a budget of the file's size (the
    /// [`super::Ephemeris`] and [`super::excerpt::excerpt`] do).
    pub(crate) fn records(&self, segment: &Chebyshev) -> Vec<f64> {
        let count = (segment.count * segment.record_size) as i64;
        // Checked when the segment was read.
        self.daf.doubles(segment.initial, count).unwrap_or_default()
    }

    /// A type-2 segment evaluated at `t` by [`super::chebyshev::evaluate`],
    /// copying only the record that covers `t` (at most 2 + 3 ×
    /// [`MAX_COEFFICIENTS`] doubles). The same answer, bit for bit, as
    /// evaluating the whole segment's records: the record is
    /// `floor((t - init) / interval)` clamped to the first and last, so
    /// times outside the segment extrapolate an end record, and the caller
    /// checks the span. NaN where the record can't be found.
    pub fn evaluate(&self, segment: &Chebyshev, t: f64) -> [f64; 6] {
        let index = ((t - segment.init) / segment.interval).floor();
        if index.is_nan() || segment.count == 0 {
            return [f64::NAN; 6];
        }
        let index = index.max(0.0).min((segment.count - 1) as f64) as usize;
        let at = segment.initial + (index * segment.record_size) as i64;
        let Some(record) = self.daf.doubles(at, segment.record_size as i64) else {
            return [f64::NAN; 6];
        };
        // One record: chebyshev::evaluate takes it whatever `init` says.
        super::chebyshev::evaluate(
            &record,
            segment.record_size,
            segment.init,
            segment.interval,
            t,
        )
    }
}

struct Head<'s> {
    index: usize,
    kind: i32,
    target: i32,
    center: i32,
    frame: i32,
    start: f64,
    end: f64,
    initial: i64,
    last: i64,
    name: &'s str,
}

fn whole(x: f64) -> bool {
    x.is_finite() && x.fract() == 0.0
}

fn read_chebyshev(daf: &Daf, h: &Head) -> Result<Chebyshev, Refusal> {
    let segment = h.index;
    let length = h.last - h.initial + 1;
    if length < 5 {
        return Err(Refusal::Type2TooShort { segment });
    }
    let trailer = daf
        .doubles(h.last - 3, 4)
        .ok_or(Refusal::DataOutsideFile { segment })?;
    let (init, interval, record_size, count) = (trailer[0], trailer[1], trailer[2], trailer[3]);
    if !(interval.is_finite() && interval > 0.0) {
        return Err(Refusal::Type2Interval { segment });
    }
    if !whole(record_size)
        || !whole(count)
        || record_size < 5.0
        || (record_size - 2.0) % 3.0 != 0.0
        || count < 1.0
        || count * record_size != (length - 4) as f64
    {
        return Err(Refusal::Type2Trailer { segment });
    }
    // Both are now whole, positive and at most the segment's length.
    let (record_size, count) = (record_size as usize, count as usize);
    // 2.0 checks this when the records are first used.
    daf.range(h.initial, (count * record_size) as i64)
        .ok_or(Refusal::DataOutsideFile { segment })?;
    // The runtime's own checks, which 2.0 doesn't make.
    if (record_size - 2) / 3 > MAX_COEFFICIENTS {
        return Err(Refusal::TooManyCoefficients { segment });
    }
    if !init.is_finite() {
        return Err(Refusal::Type2Start { segment });
    }
    Ok(Chebyshev {
        index: segment,
        target: h.target,
        center: h.center,
        frame: h.frame,
        start: h.start,
        end: h.end,
        init,
        interval,
        record_size,
        count,
        initial: h.initial,
        name: h.name.to_string(),
    })
}

/// Check a discrete-state segment and, when `copy` is set, copy its epochs
/// and states out of the file. Unset, they are left empty; the checks and
/// the budget are the same.
fn read_states(daf: &Daf, h: &Head, budget: &mut usize, copy: bool) -> Result<States, Refusal> {
    let segment = h.index;
    if h.initial < 1 || h.last < h.initial {
        return Err(Refusal::StateAddressRange { segment });
    }
    let length = h.last - h.initial + 1;
    // Fails if the segment runs past the file, before anything is sized by n.
    daf.range(h.initial, length)
        .ok_or(Refusal::DataOutsideFile { segment })?;
    let equal = h.kind == 8 || h.kind == 12;
    let trailer_size: i64 = if equal { 4 } else { 2 };
    if length < trailer_size {
        return Err(Refusal::StateTrailer { segment });
    }
    let trailer = daf
        .doubles(h.last - trailer_size + 1, trailer_size)
        .ok_or(Refusal::DataOutsideFile { segment })?;
    let t = trailer_size as usize;
    let n = trailer[t - 1];
    let stored = trailer[t - 2];
    if !whole(n) || n < 1.0 || !whole(stored) || stored < 0.0 {
        return Err(Refusal::StateTrailer { segment });
    }
    // States, then (types 9, 13) the epochs and a directory of every 100th
    // epoch, then the trailer.
    let expected = if equal {
        6.0 * n + 4.0
    } else {
        7.0 * n + ((n - 1.0) / 100.0).floor() + 2.0
    };
    if length as f64 != expected {
        return Err(Refusal::StateTrailer { segment });
    }
    // n is now at most the segment's length.
    let n = n as usize;
    // States and epochs, copied below.
    *budget = budget
        .checked_sub(7 * n)
        .ok_or(Refusal::TooMuchData { segment })?;
    let window = stored + 1.0;
    // SPICE's limits: Lagrange degree 27 (window 28), Hermite window 16.
    let max_window = if h.kind == 8 || h.kind == 9 {
        28.0
    } else {
        16.0
    };
    if window > max_window || window > n as f64 {
        return Err(Refusal::StateWindow { segment });
    }
    let epochs_at = h.initial + 6 * n as i64;
    if equal {
        let (first, step) = (trailer[0], trailer[1]);
        if !(step.is_finite() && step > 0.0 && first.is_finite()) {
            return Err(Refusal::StateStep { segment });
        }
    } else {
        // Strictly increasing, read in place. In the file: the segment's
        // range was checked above.
        let epoch = |k: usize| {
            daf.double(epochs_at + k as i64)
                .ok_or(Refusal::DataOutsideFile { segment })
        };
        let mut previous = epoch(0)?;
        for k in 1..n {
            let next = epoch(k)?;
            if next.partial_cmp(&previous) != Some(core::cmp::Ordering::Greater) {
                return Err(Refusal::StateEpochs { segment });
            }
            previous = next;
        }
    }
    if !h.start.is_finite() || !h.end.is_finite() {
        return Err(Refusal::StateTimes { segment });
    }
    let (epochs, states) = if !copy {
        (Vec::new(), Vec::new())
    } else {
        let epochs = if equal {
            let (first, step) = (trailer[0], trailer[1]);
            (0..n).map(|k| first + k as f64 * step).collect()
        } else {
            daf.doubles(epochs_at, n as i64)
                .ok_or(Refusal::DataOutsideFile { segment })?
        };
        let states = daf
            .doubles(h.initial, 6 * n as i64)
            .ok_or(Refusal::DataOutsideFile { segment })?;
        (epochs, states)
    };
    Ok(States {
        index: segment,
        kind: h.kind,
        target: h.target,
        center: h.center,
        frame: h.frame,
        name: h.name.to_string(),
        start: h.start,
        end: h.end,
        epochs,
        states,
        window: window as usize,
        method: if h.kind == 8 || h.kind == 9 {
            Method::Lagrange
        } else {
            Method::Hermite
        },
    })
}

#[cfg(test)]
mod tests {
    use super::super::chebyshev;
    use super::super::record::{self, Patch};
    use super::*;

    #[test]
    fn evaluate_copies_one_record_and_answers_as_the_whole_segment() {
        let limits = Limits::default();
        for bytes in record::fixture() {
            let kernel = Kernel::read(&bytes, &limits).unwrap();
            for s in kernel.chebyshev() {
                let records = kernel.records(s);
                // Across the records, their boundaries and an interval past
                // each end, where both extrapolate an end record.
                let span = s.count as f64 * s.interval;
                let mut instants: Vec<f64> = (0..=96)
                    .map(|i| s.init - s.interval + (span + 2.0 * s.interval) * f64::from(i) / 96.0)
                    .collect();
                instants.extend((0..=s.count).map(|i| s.init + i as f64 * s.interval));
                instants.extend([f64::NAN, f64::INFINITY, f64::NEG_INFINITY]);
                for t in instants {
                    let one = kernel.evaluate(s, t);
                    let all = chebyshev::evaluate(&records, s.record_size, s.init, s.interval, t);
                    assert_eq!(
                        one.map(f64::to_bits),
                        all.map(f64::to_bits),
                        "segment {} at {t}",
                        s.index
                    );
                }
            }
        }
    }

    #[test]
    fn read_type_2_checks_states_as_read_does_but_copies_none() {
        let limits = Limits::default();
        let fixture = record::fixture();
        let full = Kernel::read(&fixture[0], &limits).unwrap();
        let lean = Kernel::read_type_2(&fixture[0], &limits).unwrap();
        assert_eq!(full.segments.len(), lean.segments.len());
        let mut states = 0;
        for (a, b) in full.segments.iter().zip(&lean.segments) {
            match (a, b) {
                (Segment::Chebyshev(a), Segment::Chebyshev(b)) => assert_eq!(a, b),
                (Segment::States(a), Segment::States(b)) => {
                    states += 1;
                    assert!(!a.epochs.is_empty() && !a.states.is_empty());
                    assert!(b.epochs.is_empty() && b.states.is_empty());
                    assert_eq!(
                        (a.kind, a.window, a.start, a.end),
                        (b.kind, b.window, b.start, b.end)
                    );
                }
                _ => panic!("segment kinds differ"),
            }
        }
        assert_eq!(states, 4);
        // The record's hostile and odd cases: the same refusals.
        for case in record::cases(&fixture) {
            let bytes = record::patched(&fixture[case.kernel], &case.patches);
            assert_eq!(
                Kernel::read(&bytes, &limits).err(),
                Kernel::read_type_2(&bytes, &limits).err(),
                "{}",
                case.name
            );
        }
        // And every truncation of the SPK, at each record boundary.
        for n in (0..fixture[0].len()).step_by(1024) {
            let cut = record::patched(&fixture[0], &[Patch::Cut(n)]);
            assert_eq!(
                Kernel::read(&cut, &limits).err(),
                Kernel::read_type_2(&cut, &limits).err(),
                "cut at {n}"
            );
        }
    }
}
