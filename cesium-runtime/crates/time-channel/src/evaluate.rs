//! The evaluator: availability and every property's value for every object
//! at one time, as columns.
//!
//! A property's value at `t` comes from the object's segment that holds
//! `t` (2.0's `IntervalSet.find`; 1.x's `CompositeProperty` and
//! `TimeIntervalCollectionProperty`): its constant, or its samples evaluated
//! by 1.x's `SampledProperty.getValue` rules:
//!
//! - A time equal to a sample's gives that sample's value.
//! - Before the first sample: none with backward extrapolation `NONE`, or
//!   when the gap is past a nonzero duration; the first sample's value with
//!   `HOLD`; with `EXTRAPOLATE`, the window at the start, carried back. After
//!   the last, the same forward.
//! - Otherwise a window of samples around `t`: `LINEAR` takes 2, `LAGRANGE`
//!   `max(degree + 1, 2)`, `HERMITE` `max(floor((degree + 1) / (derivatives
//!   + 1)), 2)`, each at most the samples there are. With one sample and a
//!   time not its own there is none (interpolation needs two). The window
//!   starts `floor((points - 1) / 2) + 1` samples before the first sample
//!   after `t`, moved to fit inside the samples.
//!
//! It differs from 1.x in three places, each a 1.x bug, and the record
//! holds a case of each. Two are Hermite's (`interpolate.rs` names them).
//! The third is here: 1.x's forward `HOLD` reads the last sample at the
//! wrong place when the samples carry derivatives (`innerType.packedLength`
//! where it means the sample's whole length); here it gives the last
//! sample's value.

use crate::interpolate::{self, HermiteScratch};
use crate::limits::{MAX_RESULT_BYTES, Refusal};
use crate::view::{ChannelView, NumbersView, SampledView, SegmentView};
use crate::{
    Algorithm, Extrapolation, Frame, Kind, Status, VALUES_HEADER_BYTES, VALUES_MAGIC,
    VALUES_PROPERTY_STRIDE, VERSION_MAJOR, VERSION_MINOR,
};

/// The evaluated columns (`CRTV`), one buffer the runtime packed.
#[derive(Clone, Debug)]
pub struct Evaluated {
    bytes: Vec<u8>,
}

impl Evaluated {
    pub fn as_bytes(&self) -> &[u8] {
        &self.bytes
    }

    pub fn into_bytes(self) -> Vec<u8> {
        self.bytes
    }
}

fn pad8(n: u64) -> u64 {
    n.div_ceil(8) * 8
}

/// The samples' scratch for one job.
#[derive(Default)]
struct Scratch {
    xs: Vec<f64>,
    ys: Vec<f64>,
    out: Vec<f64>,
    hermite: HermiteScratch,
}

/// Evaluates every object's availability and every property at `tt` (TT
/// seconds past J2000) and packs the columns. Refuses only when the result
/// would be past [`MAX_RESULT_BYTES`] or memory runs out; a row without a
/// value says why in its status.
pub fn evaluate(channel: &ChannelView<'_>, tt: f64) -> Result<Evaluated, Refusal> {
    let objects = channel.objects() as u64;
    let properties: Vec<_> = (0..channel.property_count())
        .map(|p| channel.property(p))
        .collect();

    // The layout, sized before anything is allocated.
    let names: u64 = properties.iter().map(|p| p.name.len() as u64).sum();
    let strings_at = VALUES_HEADER_BYTES as u64;
    let availability_at = strings_at + pad8(names);
    let records_at = availability_at + pad8(objects);
    let mut at = records_at + pad8(properties.len() as u64 * VALUES_PROPERTY_STRIDE as u64);
    let mut columns = Vec::with_capacity(properties.len());
    for p in &properties {
        let values_at = at;
        at += objects * p.components as u64 * 8;
        let status_at = at;
        at += pad8(objects);
        columns.push((values_at, status_at));
    }
    let total = at;
    if total > MAX_RESULT_BYTES {
        return Err(Refusal(
            "the evaluated columns would be past their byte limit (MAX_RESULT_BYTES)",
        ));
    }
    let mut bytes = Vec::new();
    bytes
        .try_reserve_exact(total as usize)
        .map_err(|_| Refusal("out of memory"))?;
    bytes.resize(total as usize, 0);

    let put_u32 = |bytes: &mut Vec<u8>, at: u64, v: u32| {
        bytes[at as usize..at as usize + 4].copy_from_slice(&v.to_le_bytes());
    };
    bytes[0..4].copy_from_slice(&VALUES_MAGIC.to_le_bytes());
    bytes[4..6].copy_from_slice(&VERSION_MAJOR.to_le_bytes());
    bytes[6..8].copy_from_slice(&VERSION_MINOR.to_le_bytes());
    put_u32(&mut bytes, 8, VALUES_HEADER_BYTES);
    put_u32(&mut bytes, 12, total as u32);
    bytes[16..24].copy_from_slice(&tt.to_le_bytes());
    put_u32(&mut bytes, 24, objects as u32);
    put_u32(&mut bytes, 28, properties.len() as u32);
    put_u32(&mut bytes, 32, availability_at as u32);
    put_u32(&mut bytes, 36, records_at as u32);
    put_u32(&mut bytes, 40, VALUES_PROPERTY_STRIDE);
    put_u32(&mut bytes, 44, strings_at as u32);
    put_u32(&mut bytes, 48, names as u32);

    for o in 0..objects as usize {
        bytes[availability_at as usize + o] = channel.available(o, tt) as u8;
    }

    let mut name_at = 0u64;
    let mut scratch = Scratch::default();
    for (p, (property, (values_at, status_at))) in properties.iter().zip(&columns).enumerate() {
        let name = property.name.as_bytes();
        let start = (strings_at + name_at) as usize;
        bytes[start..start + name.len()].copy_from_slice(name);
        let record = records_at + p as u64 * VALUES_PROPERTY_STRIDE as u64;
        put_u32(&mut bytes, record, name_at as u32);
        put_u32(&mut bytes, record + 4, name.len() as u32);
        put_u32(&mut bytes, record + 8, property.kind as u32);
        put_u32(&mut bytes, record + 12, property.components as u32);
        put_u32(&mut bytes, record + 16, *values_at as u32);
        put_u32(&mut bytes, record + 20, *status_at as u32);
        name_at += name.len() as u64;

        let components = property.components;
        scratch.out.clear();
        scratch.out.resize(components, 0.0);
        for o in 0..objects as usize {
            let status = match property.segment_at(o, tt) {
                None if tt.is_nan() => Status::TimeNotFinite,
                None => Status::NoInterval,
                Some(segment) if segment.frame() == Frame::Inertial => Status::Inertial,
                Some(SegmentView::Constant { values, .. }) => {
                    for (c, slot) in scratch.out.iter_mut().enumerate() {
                        *slot = values.get(c);
                    }
                    Status::Value
                }
                Some(SegmentView::Sampled { sampled, .. }) => {
                    sampled_value(&sampled, property.kind, tt, &mut scratch)
                }
            };
            let row = *values_at as usize + o * components * 8;
            for c in 0..components {
                let v = if status == Status::Value {
                    scratch.out[c]
                } else {
                    f64::NAN
                };
                bytes[row + 8 * c..row + 8 * c + 8].copy_from_slice(&v.to_le_bytes());
            }
            bytes[*status_at as usize + o] = status as u8;
        }
    }
    Ok(Evaluated { bytes })
}

/// 1.x's `binarySearch(times, t, JulianDate.compare)`: `Ok` at an equal
/// time, otherwise `Err` with the index of the first time after `t`.
fn search(times: &NumbersView<'_>, t: f64) -> Result<usize, usize> {
    let (mut lo, mut hi) = (0isize, times.len() as isize - 1);
    while lo <= hi {
        let mid = (lo + hi) / 2;
        let v = times.get(mid as usize);
        if v < t {
            lo = mid + 1;
        } else if v > t {
            hi = mid - 1;
        } else {
            return Ok(mid as usize);
        }
    }
    Err(lo as usize)
}

/// Sample `i`'s value (not its derivatives) into `out`.
fn copy_sample(s: &SampledView<'_>, i: usize, out: &mut [f64]) {
    let per = out.len() * (1 + s.derivatives);
    for (c, slot) in out.iter_mut().enumerate() {
        *slot = s.values.get(i * per + c);
    }
}

/// How many samples an algorithm's window takes (1.x's
/// `getRequiredDataPoints`), before it is capped at the samples there are.
fn required_points(algorithm: Algorithm, degree: u32, derivatives: usize) -> usize {
    let degree = degree as usize;
    match algorithm {
        Algorithm::Linear => 2,
        Algorithm::Lagrange => (degree + 1).max(2),
        Algorithm::Hermite => ((degree + 1) / (derivatives + 1)).max(2),
    }
}

/// A unit quaternion's conversion of one sample to a rotation vector, or of
/// the result back, in work units: a quaternion product, a square root and
/// an arccosine, or a sine and a cosine.
const QUATERNION_WORK: u64 = 48;

/// Binary search steps over `n` entries: `floor(log2(n)) + 1`, 0 for none.
fn search_steps(n: usize) -> u64 {
    (usize::BITS - n.leading_zeros()) as u64
}

// One evaluate's work is counted in work units, each about a nanosecond of
// the evaluator natively: a multiply-add of its inner loops, or a number
// read or written. `ChannelView::new` sums them over every object's
// availability and every row's costliest segment and refuses a channel
// past `MAX_EVALUATE_WORK`. The weights are fitted to the evaluator's time
// on rows that share one sampled record (the cost probe in the fix round of
// CS-1804, 2026-12-05): `README.md`, "Limits", gives the times.

/// An object's availability: finding its interval among `count`.
pub(crate) fn availability_work(count: usize) -> u64 {
    2 + search_steps(count)
}

/// One row's work beyond its segment's own: finding the segment among
/// `count`, reading it, and writing `components` values and a status.
pub(crate) fn row_work(components: usize, count: usize) -> u64 {
    14 + 2 * components as u64 + search_steps(count)
}

/// A sampled segment's work at its worst time: the search among its
/// samples, then, between samples, its window's times and values read, the
/// unit quaternion's conversions, and the algorithm's loops as
/// `interpolate` runs them (`LAGRANGE`: `points²` coefficient steps and
/// `points × components` sums; `HERMITE`: `m (m − 1) / 2` divided
/// differences per component over `m = points × (1 + derivatives)` nodes,
/// two units each for their division, then its tables and `m` terms). The
/// window's size is the one `sampled_value` takes. A time at a sample, a
/// hold, or no value costs less, so this bounds them.
pub(crate) fn sampled_work(
    algorithm: Algorithm,
    degree: u32,
    derivatives: usize,
    samples: usize,
    kind: Kind,
    components: usize,
) -> u64 {
    let search = search_steps(samples);
    let points = required_points(algorithm, degree, derivatives).min(samples) as u64;
    let components = components as u64;
    if points < 2 {
        return search + components;
    }
    // A quaternion interpolates a rotation vector of three components and
    // carries no derivatives (the view checks).
    let (c, per, conversions) = match kind {
        Kind::Plain => (components, components * (1 + derivatives as u64), 0),
        Kind::UnitQuaternion => (3, 4, (points + 1) * QUATERNION_WORK),
    };
    let window = points * (1 + per);
    let interpolate = match algorithm {
        Algorithm::Linear => c,
        Algorithm::Lagrange => points * points + points * c,
        Algorithm::Hermite => {
            let m = points * (1 + derivatives as u64);
            32 + m * (m - 1) * c + m * (c + 2) + m * (c + 1)
        }
    };
    search + window + conversions + interpolate
}

fn sampled_value(s: &SampledView<'_>, kind: Kind, t: f64, scratch: &mut Scratch) -> Status {
    if !t.is_finite() {
        return Status::TimeNotFinite;
    }
    let n = s.times.len();
    let mut index = match search(&s.times, t) {
        Ok(i) => {
            copy_sample(s, i, &mut scratch.out);
            return Status::Value;
        }
        Err(i) => i,
    };
    if index == 0 {
        let gap = s.times.get(0) - t;
        if s.backward == Extrapolation::None
            || (s.backward_duration != 0.0 && gap > s.backward_duration)
        {
            return Status::BeforeSamples;
        }
        if s.backward == Extrapolation::Hold {
            copy_sample(s, 0, &mut scratch.out);
            return Status::Value;
        }
    }
    if index >= n {
        index = n - 1;
        let gap = t - s.times.get(n - 1);
        if s.forward == Extrapolation::None
            || (s.forward_duration != 0.0 && gap > s.forward_duration)
        {
            return Status::AfterSamples;
        }
        if s.forward == Extrapolation::Hold {
            copy_sample(s, n - 1, &mut scratch.out);
            return Status::Value;
        }
    }

    let points = required_points(s.algorithm, s.degree, s.derivatives).min(n);
    if points < 2 {
        return Status::TooFewSamples;
    }
    let degree = points - 1;
    let last_index = n - 1;
    let mut first = (index as isize - (degree / 2) as isize - 1).max(0) as usize;
    let mut last = first + degree;
    if last > last_index {
        last = last_index;
        first = last.saturating_sub(degree);
    }

    let t_last = s.times.get(last);
    scratch.xs.clear();
    scratch
        .xs
        .extend((first..=last).map(|i| s.times.get(i) - t_last));
    let x = t - t_last;
    let components = scratch.out.len();
    let per = components * (1 + s.derivatives);

    match kind {
        Kind::Plain => {
            scratch.ys.clear();
            scratch
                .ys
                .extend((first * per..(last + 1) * per).map(|k| s.values.get(k)));
            interpolate_window(s, x, per, scratch);
        }
        Kind::UnitQuaternion => {
            let q = |i: usize| -> interpolate::Quaternion {
                [
                    s.values.get(4 * i),
                    s.values.get(4 * i + 1),
                    s.values.get(4 * i + 2),
                    s.values.get(4 * i + 3),
                ]
            };
            let q_last = q(last);
            let conjugate = [-q_last[0], -q_last[1], -q_last[2], q_last[3]];
            scratch.ys.clear();
            for i in first..=last {
                scratch
                    .ys
                    .extend(interpolate::rotation_vector(q(i), conjugate));
            }
            let mut out = std::mem::take(&mut scratch.out);
            scratch.out = vec![0.0; 3];
            interpolate_window(s, x, 3, scratch);
            let r = [scratch.out[0], scratch.out[1], scratch.out[2]];
            out.copy_from_slice(&interpolate::from_rotation_vector(r, q_last));
            scratch.out = out;
        }
    }
    Status::Value
}

/// Runs the segment's algorithm over the window in `scratch.xs` and
/// `scratch.ys` (`per` numbers per sample), into `scratch.out`.
fn interpolate_window(s: &SampledView<'_>, x: f64, per: usize, scratch: &mut Scratch) {
    let Scratch {
        xs,
        ys,
        out,
        hermite,
    } = scratch;
    match s.algorithm {
        Algorithm::Linear => interpolate::linear(x, xs, ys, per, out),
        Algorithm::Lagrange => interpolate::lagrange(x, xs, ys, per, out),
        Algorithm::Hermite => {
            // Quaternions carry no derivatives (the view checks), so `per`
            // is 3 there and `derivatives` 0.
            interpolate::hermite(x, xs, ys, s.derivatives, out, hermite)
        }
    }
}

/// A checked read of the evaluated columns, for native hosts and tests.
#[derive(Clone, Copy, Debug)]
pub struct EvaluatedView<'a> {
    bytes: &'a [u8],
    objects: usize,
    properties: usize,
    availability_at: usize,
    records_at: usize,
    stride: usize,
    strings_at: usize,
    strings_len: usize,
}

/// One property's columns in the evaluated payload.
#[derive(Clone, Copy, Debug)]
pub struct EvaluatedProperty<'a> {
    bytes: &'a [u8],
    pub name: &'a str,
    pub kind: Kind,
    pub components: usize,
    values_at: usize,
    status_at: usize,
}

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap())
}

impl<'a> EvaluatedView<'a> {
    /// Reads and checks evaluated columns: the magic, the major version, and
    /// every column inside the payload.
    pub fn new(bytes: &'a [u8]) -> Result<EvaluatedView<'a>, Refusal> {
        let bad = Refusal("evaluated columns whose header or columns don't fit");
        if bytes.len() < VALUES_HEADER_BYTES as usize
            || u32_at(bytes, 0) != VALUES_MAGIC
            || u16::from_le_bytes([bytes[4], bytes[5]]) != VERSION_MAJOR
            || u32_at(bytes, 12) as usize != bytes.len()
        {
            return Err(bad);
        }
        let view = EvaluatedView {
            bytes,
            objects: u32_at(bytes, 24) as usize,
            properties: u32_at(bytes, 28) as usize,
            availability_at: u32_at(bytes, 32) as usize,
            records_at: u32_at(bytes, 36) as usize,
            stride: u32_at(bytes, 40) as usize,
            strings_at: u32_at(bytes, 44) as usize,
            strings_len: u32_at(bytes, 48) as usize,
        };
        let fits = |at: usize, len: usize| at.checked_add(len).is_some_and(|e| e <= bytes.len());
        if view.stride < VALUES_PROPERTY_STRIDE as usize
            || !fits(view.availability_at, view.objects)
            || !fits(view.strings_at, view.strings_len)
            || view
                .properties
                .checked_mul(view.stride)
                .is_none_or(|n| !fits(view.records_at, n))
        {
            return Err(bad);
        }
        for p in 0..view.properties {
            let r = view.records_at + p * view.stride;
            let (name_at, name_len) = (u32_at(bytes, r) as usize, u32_at(bytes, r + 4) as usize);
            let components = u32_at(bytes, r + 12) as usize;
            if Kind::from_u32(u32_at(bytes, r + 8)).is_none()
                || name_at
                    .checked_add(name_len)
                    .is_none_or(|e| e > view.strings_len)
                || std::str::from_utf8(
                    &bytes[view.strings_at + name_at..view.strings_at + name_at + name_len],
                )
                .is_err()
                || components
                    .checked_mul(8)
                    .and_then(|row| view.objects.checked_mul(row))
                    .is_none_or(|n| !fits(u32_at(bytes, r + 16) as usize, n))
                || !fits(u32_at(bytes, r + 20) as usize, view.objects)
            {
                return Err(bad);
            }
        }
        Ok(view)
    }

    /// The time the columns were evaluated at.
    pub fn tt(&self) -> f64 {
        f64::from_le_bytes(self.bytes[16..24].try_into().unwrap())
    }

    pub fn objects(&self) -> usize {
        self.objects
    }

    pub fn available(&self, object: usize) -> bool {
        self.bytes[self.availability_at + object] != 0
    }

    pub fn property_count(&self) -> usize {
        self.properties
    }

    pub fn property(&self, p: usize) -> EvaluatedProperty<'a> {
        let b = self.bytes;
        let r = self.records_at + p * self.stride;
        let name_at = self.strings_at + u32_at(b, r) as usize;
        EvaluatedProperty {
            bytes: b,
            name: std::str::from_utf8(&b[name_at..name_at + u32_at(b, r + 4) as usize]).unwrap(),
            kind: Kind::from_u32(u32_at(b, r + 8)).unwrap(),
            components: u32_at(b, r + 12) as usize,
            values_at: u32_at(b, r + 16) as usize,
            status_at: u32_at(b, r + 20) as usize,
        }
    }
}

impl EvaluatedProperty<'_> {
    /// The row's status byte; [`Status::from_u8`] names it.
    pub fn status(&self, object: usize) -> u8 {
        self.bytes[self.status_at + object]
    }

    /// Component `c` of the row's value (NaN where it has none).
    pub fn value(&self, object: usize, c: usize) -> f64 {
        let at = self.values_at + (object * self.components + c) * 8;
        f64::from_le_bytes(self.bytes[at..at + 8].try_into().unwrap())
    }
}
