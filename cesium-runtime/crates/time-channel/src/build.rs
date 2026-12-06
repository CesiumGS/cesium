//! Packing a channel: a reader collects objects, their availability, and
//! each property's segments, and the builder writes one buffer and then
//! reads it back through [`ChannelView`], so every check lives in one place.

use crate::limits::{MAX_CHANNEL_BYTES, Refusal};
use crate::view::ChannelView;
use crate::{
    ALIGN, Algorithm, CHANNEL_HEADER_BYTES, CHANNEL_MAGIC, Extrapolation, Frame, Kind, NONE,
    START_CLOSED, STOP_CLOSED, STRIDES, VERSION_MAJOR, VERSION_MINOR, form, table,
};

/// A span of time, TT seconds past J2000, each end open or closed. Either
/// end may be infinite.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Interval {
    pub start: f64,
    pub stop: f64,
    pub start_closed: bool,
    pub stop_closed: bool,
}

impl Interval {
    /// Both ends closed, as CZML's ISO 8601 intervals are.
    pub fn closed(start: f64, stop: f64) -> Interval {
        Interval {
            start,
            stop,
            start_closed: true,
            stop_closed: true,
        }
    }

    /// All of time.
    pub fn always() -> Interval {
        Interval::closed(f64::NEG_INFINITY, f64::INFINITY)
    }
}

/// Samples and CZML's options for them.
#[derive(Clone, Debug, PartialEq)]
pub struct Sampled {
    /// Each sample's time, TT seconds past J2000, strictly increasing.
    pub times: Vec<f64>,
    /// Each sample's value, then each of its derivatives, `components * (1 +
    /// derivatives)` numbers per sample.
    pub values: Vec<f64>,
    pub derivatives: u32,
    pub algorithm: Algorithm,
    pub degree: u32,
    pub backward: Extrapolation,
    pub forward: Extrapolation,
    /// Seconds past which extrapolation stops; 0 means no limit.
    pub backward_duration: f64,
    pub forward_duration: f64,
}

impl Sampled {
    /// Samples with CZML's defaults: `LINEAR`, degree 1, no extrapolation,
    /// no derivatives.
    pub fn new(times: Vec<f64>, values: Vec<f64>) -> Sampled {
        Sampled {
            times,
            values,
            derivatives: 0,
            algorithm: Algorithm::Linear,
            degree: 1,
            backward: Extrapolation::None,
            forward: Extrapolation::None,
            backward_duration: 0.0,
            forward_duration: 0.0,
        }
    }
}

/// A segment's values: one value over its interval, or samples.
#[derive(Clone, Debug, PartialEq)]
pub enum Values {
    Constant(Vec<f64>),
    Sampled(Sampled),
}

/// A property's values over one interval, in one reference frame.
#[derive(Clone, Debug, PartialEq)]
pub struct Segment {
    pub interval: Interval,
    pub frame: Frame,
    pub values: Values,
}

struct PropertyEntry {
    name: String,
    kind: Kind,
    components: u32,
    rows: Vec<Vec<Segment>>,
}

/// Collects a channel's parts; [`ChannelBuilder::build`] packs and checks
/// them.
pub struct ChannelBuilder {
    availability: Vec<Option<Vec<Interval>>>,
    properties: Vec<PropertyEntry>,
}

impl ChannelBuilder {
    /// A channel of `objects` objects, each always available, with no
    /// properties.
    pub fn new(objects: usize) -> ChannelBuilder {
        ChannelBuilder {
            availability: vec![None; objects],
            properties: Vec::new(),
        }
    }

    /// Sets an object's availability: sorted, disjoint, non-empty intervals
    /// (an empty list: never available).
    pub fn availability(&mut self, object: usize, intervals: Vec<Interval>) -> &mut Self {
        self.availability[object] = Some(intervals);
        self
    }

    /// Adds a property with no values yet, and returns its index.
    pub fn property(&mut self, name: &str, kind: Kind, components: u32) -> usize {
        self.properties.push(PropertyEntry {
            name: name.to_owned(),
            kind,
            components,
            rows: (0..self.availability.len()).map(|_| Vec::new()).collect(),
        });
        self.properties.len() - 1
    }

    /// Sets an object's segments of a property: sorted, disjoint.
    pub fn segments(
        &mut self,
        property: usize,
        object: usize,
        segments: Vec<Segment>,
    ) -> &mut Self {
        self.properties[property].rows[object] = segments;
        self
    }

    /// Packs the channel and checks it, refusing it by the rule it breaks.
    pub fn build(&self) -> Result<Vec<u8>, Refusal> {
        let mut strings: Vec<u8> = Vec::new();
        let mut objects: Vec<[u32; 2]> = Vec::new();
        let mut intervals: Vec<Interval> = Vec::new();
        let mut properties: Vec<[u32; 6]> = Vec::new();
        let mut rows: Vec<[u32; 2]> = Vec::new();
        let mut segments: Vec<[u32; 4]> = Vec::new();
        let mut sampled: Vec<([u32; 8], [f64; 2])> = Vec::new();
        let mut numbers: Vec<f64> = Vec::new();
        let too_many = Refusal("a time side channel past its byte limit (MAX_CHANNEL_BYTES)");
        let index = |n: usize| u32::try_from(n).map_err(|_| too_many);

        for a in &self.availability {
            match a {
                None => objects.push([NONE, 0]),
                Some(list) => {
                    objects.push([index(intervals.len())?, index(list.len())?]);
                    intervals.extend(list);
                }
            }
        }
        for p in &self.properties {
            let name_at = index(strings.len())?;
            strings.extend(p.name.as_bytes());
            properties.push([
                name_at,
                index(p.name.len())?,
                p.kind as u32,
                p.components,
                index(rows.len())?,
                0,
            ]);
            for row in &p.rows {
                if row.is_empty() {
                    rows.push([NONE, 0]);
                    continue;
                }
                rows.push([index(segments.len())?, index(row.len())?]);
                for segment in row {
                    let interval = index(intervals.len())?;
                    intervals.push(segment.interval);
                    let (kind, data) = match &segment.values {
                        Values::Constant(values) => {
                            let at = index(numbers.len())?;
                            numbers.extend(values);
                            (form::CONSTANT, at)
                        }
                        Values::Sampled(s) => {
                            let times = index(numbers.len())?;
                            numbers.extend(&s.times);
                            let values = index(numbers.len())?;
                            numbers.extend(&s.values);
                            let count = index(s.times.len())?;
                            // A count the values don't match is refused below,
                            // through the view, by the values' run.
                            let record = [
                                times,
                                count,
                                values,
                                s.derivatives,
                                s.algorithm as u32,
                                s.degree,
                                s.backward as u32,
                                s.forward as u32,
                            ];
                            sampled.push((record, [s.backward_duration, s.forward_duration]));
                            (form::SAMPLED, index(sampled.len() - 1)?)
                        }
                    };
                    segments.push([interval, segment.frame as u32, kind, data]);
                }
            }
        }
        // A constant's or a sample's values that don't match the property's
        // components are refused here: the view can only see that they fit.
        for p in &self.properties {
            for row in &p.rows {
                for segment in row {
                    let per = p.components as usize;
                    let ok = match &segment.values {
                        Values::Constant(v) => v.len() == per,
                        Values::Sampled(s) => {
                            s.values.len() == s.times.len() * per * (1 + s.derivatives as usize)
                        }
                    };
                    if !ok {
                        return Err(Refusal(
                            "a segment's values don't match its property's components",
                        ));
                    }
                }
            }
        }

        // The layout: the header, then each table on a multiple of 8.
        let counts = [
            strings.len(),
            objects.len(),
            intervals.len(),
            properties.len(),
            rows.len(),
            segments.len(),
            sampled.len(),
            numbers.len(),
        ];
        let mut offsets = [0u64; table::COUNT];
        let mut at = CHANNEL_HEADER_BYTES as u64;
        for t in 0..table::COUNT {
            offsets[t] = at;
            at += (counts[t] as u64 * STRIDES[t] as u64).div_ceil(ALIGN as u64) * ALIGN as u64;
        }
        if at > MAX_CHANNEL_BYTES {
            return Err(too_many);
        }
        let mut out = Vec::new();
        out.try_reserve_exact(at as usize)
            .map_err(|_| Refusal("out of memory"))?;
        out.resize(at as usize, 0);
        let put = |out: &mut Vec<u8>, at: u64, v: u32| {
            out[at as usize..at as usize + 4].copy_from_slice(&v.to_le_bytes());
        };
        let put_f64 = |out: &mut Vec<u8>, at: u64, v: f64| {
            out[at as usize..at as usize + 8].copy_from_slice(&v.to_le_bytes());
        };
        put(&mut out, 0, CHANNEL_MAGIC);
        out[4..6].copy_from_slice(&VERSION_MAJOR.to_le_bytes());
        out[6..8].copy_from_slice(&VERSION_MINOR.to_le_bytes());
        put(&mut out, 8, CHANNEL_HEADER_BYTES);
        put(&mut out, 12, at as u32);
        put(&mut out, 16, index(self.availability.len())?);
        for t in 0..table::COUNT {
            let d = 24 + 12 * t as u64;
            put(&mut out, d, offsets[t] as u32);
            put(&mut out, d + 4, index(counts[t])?);
            put(&mut out, d + 8, STRIDES[t]);
        }
        let o = offsets[table::STRINGS] as usize;
        out[o..o + strings.len()].copy_from_slice(&strings);
        let words = |out: &mut Vec<u8>, t: usize, i: usize, w: &[u32]| {
            let base = offsets[t] + i as u64 * STRIDES[t] as u64;
            for (k, v) in w.iter().enumerate() {
                put(out, base + 4 * k as u64, *v);
            }
        };
        for (i, w) in objects.iter().enumerate() {
            words(&mut out, table::OBJECTS, i, w);
        }
        for (i, v) in intervals.iter().enumerate() {
            let base = offsets[table::INTERVALS] + i as u64 * STRIDES[table::INTERVALS] as u64;
            put_f64(&mut out, base, v.start);
            put_f64(&mut out, base + 8, v.stop);
            let flags =
                (v.start_closed as u32 * START_CLOSED) | (v.stop_closed as u32 * STOP_CLOSED);
            put(&mut out, base + 16, flags);
        }
        for (i, w) in properties.iter().enumerate() {
            words(&mut out, table::PROPERTIES, i, w);
        }
        for (i, w) in rows.iter().enumerate() {
            words(&mut out, table::ROWS, i, w);
        }
        for (i, w) in segments.iter().enumerate() {
            words(&mut out, table::SEGMENTS, i, w);
        }
        for (i, (w, durations)) in sampled.iter().enumerate() {
            words(&mut out, table::SAMPLED, i, w);
            let base = offsets[table::SAMPLED] + i as u64 * STRIDES[table::SAMPLED] as u64;
            put_f64(&mut out, base + 32, durations[0]);
            put_f64(&mut out, base + 40, durations[1]);
        }
        for (i, v) in numbers.iter().enumerate() {
            put_f64(&mut out, offsets[table::NUMBERS] + 8 * i as u64, *v);
        }
        ChannelView::new(&out)?;
        Ok(out)
    }
}
