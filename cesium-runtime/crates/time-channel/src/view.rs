//! Reading a channel's bytes: every offset, count, order and reference is
//! checked once, in time linear in the payload's size, before anything is
//! evaluated, and one evaluate's work is counted and bounded
//! ([`MAX_EVALUATE_WORK`]). The builder packs and then reads its own output
//! through here, so the checks live in one place.

use crate::evaluate::{availability_work, row_work, sampled_work};
use crate::limits::{
    MAX_CHANNEL_BYTES, MAX_COMPONENTS, MAX_DEGREE, MAX_DERIVATIVES, MAX_EVALUATE_WORK,
    MAX_NAME_BYTES, MAX_OBJECTS, MAX_PROPERTIES, MAX_SAMPLES, MAX_TABLE_ENTRIES, Refusal,
};
use crate::{
    ALIGN, Algorithm, CHANNEL_HEADER_BYTES, CHANNEL_MAGIC, Extrapolation, Frame, Kind, NONE,
    START_CLOSED, STOP_CLOSED, STRIDES, VERSION_MAJOR, form, table,
};

#[derive(Clone, Copy, Debug, Default)]
struct Table {
    offset: usize,
    count: usize,
    stride: usize,
}

/// A checked channel, read in place.
#[derive(Clone, Copy, Debug)]
pub struct ChannelView<'a> {
    bytes: &'a [u8],
    objects: usize,
    tables: [Table; table::COUNT],
    work: u64,
}

/// One interval: TT seconds past J2000, each end open or closed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct IntervalView {
    pub start: f64,
    pub stop: f64,
    pub start_closed: bool,
    pub stop_closed: bool,
}

impl IntervalView {
    /// True when `t` lies inside, honoring open ends; false for NaN. The
    /// same comparisons as 2.0's `Interval.contains`.
    pub fn contains(&self, t: f64) -> bool {
        if t.is_nan() {
            return false;
        }
        let after_start = t > self.start || (self.start_closed && t == self.start);
        let before_stop = t < self.stop || (self.stop_closed && t == self.stop);
        after_start && before_stop
    }

    /// True when the interval starts at or before `t`: 2.0's
    /// `IntervalSet.find` searches on this.
    fn starts_at_or_before(&self, t: f64) -> bool {
        self.start < t || (self.start == t && self.start_closed)
    }

    /// True when no instant belongs to both, and this one comes first.
    fn before(&self, next: &IntervalView) -> bool {
        self.stop < next.start
            || (self.stop == next.start && !(self.stop_closed && next.start_closed))
    }
}

/// One property: its name, kind and components, and a row of segments per
/// object.
#[derive(Clone, Copy, Debug)]
pub struct PropertyView<'a> {
    channel: ChannelView<'a>,
    pub name: &'a str,
    pub kind: Kind,
    pub components: usize,
    first_row: usize,
}

/// One segment: an interval, a reference frame, and a constant or samples.
#[derive(Clone, Copy, Debug)]
pub enum SegmentView<'a> {
    Constant {
        interval: IntervalView,
        frame: Frame,
        values: NumbersView<'a>,
    },
    Sampled {
        interval: IntervalView,
        frame: Frame,
        sampled: SampledView<'a>,
    },
}

impl SegmentView<'_> {
    pub fn interval(&self) -> IntervalView {
        match self {
            SegmentView::Constant { interval, .. } | SegmentView::Sampled { interval, .. } => {
                *interval
            }
        }
    }

    pub fn frame(&self) -> Frame {
        match self {
            SegmentView::Constant { frame, .. } | SegmentView::Sampled { frame, .. } => *frame,
        }
    }
}

/// A run of binary64 numbers in the channel, read in place.
#[derive(Clone, Copy, Debug)]
pub struct NumbersView<'a> {
    bytes: &'a [u8],
}

impl NumbersView<'_> {
    pub fn len(&self) -> usize {
        self.bytes.len() / 8
    }

    pub fn is_empty(&self) -> bool {
        self.bytes.is_empty()
    }

    pub fn get(&self, i: usize) -> f64 {
        f64::from_le_bytes(self.bytes[8 * i..8 * i + 8].try_into().unwrap())
    }
}

/// A sampled segment's samples and its CZML options, for a property of
/// `components` components.
#[derive(Clone, Copy, Debug)]
pub struct SampledView<'a> {
    /// Each sample's time, strictly increasing and finite.
    pub times: NumbersView<'a>,
    /// Each sample's value then its derivatives: `components * (1 +
    /// derivatives)` numbers per sample.
    pub values: NumbersView<'a>,
    pub derivatives: usize,
    pub algorithm: Algorithm,
    pub degree: u32,
    pub backward: Extrapolation,
    pub forward: Extrapolation,
    /// Seconds; 0 means no limit.
    pub backward_duration: f64,
    pub forward_duration: f64,
}

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap())
}

fn u16_at(bytes: &[u8], at: usize) -> u16 {
    u16::from_le_bytes(bytes[at..at + 2].try_into().unwrap())
}

fn f64_at(bytes: &[u8], at: usize) -> f64 {
    f64::from_le_bytes(bytes[at..at + 8].try_into().unwrap())
}

/// `first .. first + count` lies inside `0 .. len`.
fn run_fits(first: usize, count: usize, len: usize) -> bool {
    first.checked_add(count).is_some_and(|end| end <= len)
}

/// Prefix counts of "breaks" between neighbors: `breaks[k]` counts the
/// pairs (i, i + 1) with i < k that aren't in order. A run `first .. first
/// + count` is in order when `breaks[first + count - 1] == breaks[first]`.
///
/// Only the intervals take one: objects may share a run of availability
/// intervals (nothing bounds the runs' counts together), so each object's
/// run is checked in O(1) against this, at four bytes per interval, at most
/// a sixth of the channel's bytes. The rows' segment runs together are no
/// more than the segments, so they are checked directly.
fn prefix_breaks(len: usize, in_order: impl Fn(usize) -> bool) -> Result<Vec<u32>, Refusal> {
    let mut out = Vec::new();
    out.try_reserve_exact(len.max(1))
        .map_err(|_| Refusal("out of memory"))?;
    let mut breaks = 0u32;
    out.push(0);
    for i in 1..len {
        if !in_order(i - 1) {
            breaks += 1;
        }
        out.push(breaks);
    }
    Ok(out)
}

fn run_in_order(breaks: &[u32], first: usize, count: usize) -> bool {
    count < 2 || breaks[first + count - 1] == breaks[first]
}

impl<'a> ChannelView<'a> {
    /// Reads and checks a channel. Refuses, naming the rule, a payload of
    /// another major version, a bad header, a table out of bounds or
    /// misaligned, a reference past its table, a name that isn't UTF-8, an
    /// empty or NaN interval, runs of intervals out of order or overlapping,
    /// samples out of order or not finite, an option this version doesn't
    /// know, and a count past its limit.
    pub fn new(bytes: &'a [u8]) -> Result<ChannelView<'a>, Refusal> {
        if bytes.len() < 8 {
            return Err(Refusal("a time side channel shorter than its header"));
        }
        if u32_at(bytes, 0) != CHANNEL_MAGIC {
            return Err(Refusal("not a time side channel (its magic isn't CRTC)"));
        }
        if u16_at(bytes, 4) != VERSION_MAJOR {
            return Err(Refusal(
                "a time side channel of another major version than 0",
            ));
        }
        if bytes.len() < CHANNEL_HEADER_BYTES as usize {
            return Err(Refusal("a time side channel shorter than its header"));
        }
        if bytes.len() as u64 > MAX_CHANNEL_BYTES {
            return Err(Refusal(
                "a time side channel past its byte limit (MAX_CHANNEL_BYTES)",
            ));
        }
        let header = u32_at(bytes, 8) as usize;
        let total = u32_at(bytes, 12) as usize;
        if total != bytes.len() || !total.is_multiple_of(ALIGN as usize) {
            return Err(Refusal(
                "a time side channel whose stated length isn't its own, or isn't a multiple of 8",
            ));
        }
        if header < CHANNEL_HEADER_BYTES as usize
            || header > total
            || !header.is_multiple_of(ALIGN as usize)
        {
            return Err(Refusal("a time side channel's header size is wrong"));
        }
        let objects = u32_at(bytes, 16) as usize;
        if objects as u64 > MAX_OBJECTS {
            return Err(Refusal("past the objects' limit (MAX_OBJECTS)"));
        }

        let mut tables = [Table::default(); table::COUNT];
        for (t, slot) in tables.iter_mut().enumerate() {
            let at = 24 + 12 * t;
            let offset = u32_at(bytes, at) as usize;
            let count = u32_at(bytes, at + 4) as usize;
            let stride = u32_at(bytes, at + 8) as usize;
            let least = STRIDES[t] as usize;
            let word = match t {
                table::STRINGS => 1,
                table::INTERVALS | table::SAMPLED | table::NUMBERS => 8,
                _ => 4,
            };
            if stride < least
                || !stride.is_multiple_of(word)
                || (t == table::STRINGS && stride != 1)
            {
                return Err(Refusal("a table's stride is too small or misaligned"));
            }
            let limit = match t {
                table::STRINGS | table::NUMBERS => u64::MAX,
                table::PROPERTIES => MAX_PROPERTIES,
                table::OBJECTS => MAX_OBJECTS,
                _ => MAX_TABLE_ENTRIES,
            };
            if count as u64 > limit {
                return Err(Refusal("a table past its entries' limit"));
            }
            let end = (count as u64)
                .checked_mul(stride as u64)
                .and_then(|b| b.checked_add(offset as u64));
            if !offset.is_multiple_of(ALIGN as usize)
                || (count > 0 && offset < header)
                || end.is_none_or(|end| end > total as u64)
            {
                return Err(Refusal("a table lies outside the payload or is misaligned"));
            }
            *slot = Table {
                offset,
                count,
                stride,
            };
        }
        if tables[table::OBJECTS].count != objects {
            return Err(Refusal(
                "the objects table's count isn't the header's object count",
            ));
        }

        let mut view = ChannelView {
            bytes,
            objects,
            tables,
            work: 0,
        };
        view.work = view.check()?;
        Ok(view)
    }

    fn record(&self, t: usize, i: usize) -> usize {
        let table = self.tables[t];
        table.offset + i * table.stride
    }

    fn count(&self, t: usize) -> usize {
        self.tables[t].count
    }

    fn interval_at(&self, i: usize) -> IntervalView {
        let at = self.record(table::INTERVALS, i);
        let flags = u32_at(self.bytes, at + 16);
        IntervalView {
            start: f64_at(self.bytes, at),
            stop: f64_at(self.bytes, at + 8),
            start_closed: flags & START_CLOSED != 0,
            stop_closed: flags & STOP_CLOSED != 0,
        }
    }

    fn numbers(&self, first: usize, count: usize) -> NumbersView<'a> {
        let at = self.tables[table::NUMBERS].offset + 8 * first;
        NumbersView {
            bytes: &self.bytes[at..at + 8 * count],
        }
    }

    fn name(&self, offset: usize, length: usize) -> Option<&'a str> {
        let strings = self.tables[table::STRINGS];
        if length as u64 > MAX_NAME_BYTES || !run_fits(offset, length, strings.count) {
            return None;
        }
        let at = strings.offset + offset;
        std::str::from_utf8(&self.bytes[at..at + length]).ok()
    }

    /// Everything past the header's own fields, in time linear in the
    /// payload. Returns one evaluate's work, in work units (see
    /// [`ChannelView::work`]).
    fn check(&self) -> Result<u64, Refusal> {
        let intervals = self.count(table::INTERVALS);
        let segments = self.count(table::SEGMENTS);
        let sampled = self.count(table::SAMPLED);
        let numbers = self.count(table::NUMBERS);
        let rows = self.count(table::ROWS);

        // Each interval on its own.
        for i in 0..intervals {
            let at = self.record(table::INTERVALS, i);
            let flags = u32_at(self.bytes, at + 16);
            let v = self.interval_at(i);
            if flags & !(START_CLOSED | STOP_CLOSED) != 0 {
                return Err(Refusal("an interval's flags this version doesn't know"));
            }
            if v.start.is_nan() || v.stop.is_nan() {
                return Err(Refusal("an interval with a NaN end"));
            }
            if v.start > v.stop || (v.start == v.stop && !(v.start_closed && v.stop_closed)) {
                return Err(Refusal("an empty interval"));
            }
        }
        let interval_breaks = prefix_breaks(intervals, |i| {
            self.interval_at(i).before(&self.interval_at(i + 1))
        })?;

        // One evaluate's work, counted as the checks go and refused once it
        // is past its limit: each object's availability, then each row's
        // worst segment.
        let mut work = 0u64;
        let mut add_work = |w: u64| {
            work = work.saturating_add(w);
            if work > MAX_EVALUATE_WORK {
                return Err(Refusal(
                    "one evaluate's work would be past its limit (MAX_EVALUATE_WORK)",
                ));
            }
            Ok(())
        };

        // Availability: a run of intervals per object, or none (always).
        for o in 0..self.objects {
            let at = self.record(table::OBJECTS, o);
            let first = u32_at(self.bytes, at);
            let count = u32_at(self.bytes, at + 4) as usize;
            add_work(availability_work(count))?;
            if first == NONE {
                if count != 0 {
                    return Err(Refusal(
                        "an object's availability has no first interval but a count",
                    ));
                }
                continue;
            }
            let first = first as usize;
            if !run_fits(first, count, intervals) {
                return Err(Refusal("an object's availability runs past the intervals"));
            }
            if !run_in_order(&interval_breaks, first, count) {
                return Err(Refusal(
                    "an object's availability intervals overlap or are out of order",
                ));
            }
        }

        // Sampled records, each once; their samples together fit the numbers.
        let mut samples_total = 0u64;
        for s in 0..sampled {
            let at = self.record(table::SAMPLED, s);
            let first_time = u32_at(self.bytes, at) as usize;
            let count = u32_at(self.bytes, at + 4) as usize;
            let derivatives = u32_at(self.bytes, at + 12);
            let degree = u32_at(self.bytes, at + 20);
            if count == 0 || count as u64 > MAX_SAMPLES {
                return Err(Refusal(
                    "a sampled segment with no samples or past its limit (MAX_SAMPLES)",
                ));
            }
            samples_total += count as u64;
            if samples_total > numbers as u64 {
                return Err(Refusal(
                    "the sampled segments' samples together outnumber the channel's numbers",
                ));
            }
            if !run_fits(first_time, count, numbers) {
                return Err(Refusal("a sampled segment's times run past the numbers"));
            }
            if derivatives > MAX_DERIVATIVES {
                return Err(Refusal(
                    "a sampled segment with more derivatives than its limit (MAX_DERIVATIVES)",
                ));
            }
            if degree > MAX_DEGREE {
                return Err(Refusal(
                    "an interpolation degree past its limit (MAX_DEGREE)",
                ));
            }
            if Algorithm::from_u32(u32_at(self.bytes, at + 16)).is_none() {
                return Err(Refusal(
                    "an interpolation algorithm this version doesn't know",
                ));
            }
            if Extrapolation::from_u32(u32_at(self.bytes, at + 24)).is_none()
                || Extrapolation::from_u32(u32_at(self.bytes, at + 28)).is_none()
            {
                return Err(Refusal("an extrapolation type this version doesn't know"));
            }
            for d in [f64_at(self.bytes, at + 32), f64_at(self.bytes, at + 40)] {
                if d.is_nan() || d < 0.0 || d.is_infinite() {
                    return Err(Refusal(
                        "an extrapolation duration that is negative, NaN or infinite",
                    ));
                }
            }
            let times = self.numbers(first_time, count);
            let mut last = f64::NEG_INFINITY;
            for i in 0..count {
                let t = times.get(i);
                if !t.is_finite() || t <= last {
                    return Err(Refusal(
                        "a sampled segment's times aren't finite and strictly increasing",
                    ));
                }
                last = t;
            }
        }

        // Segments on their own: an interval, a frame, a form.
        for g in 0..segments {
            let at = self.record(table::SEGMENTS, g);
            if u32_at(self.bytes, at) as usize >= intervals {
                return Err(Refusal("a segment's interval is past the intervals"));
            }
            if Frame::from_u32(u32_at(self.bytes, at + 4)).is_none() {
                return Err(Refusal("a reference frame this version doesn't know"));
            }
            let data = u32_at(self.bytes, at + 12) as usize;
            match u32_at(self.bytes, at + 8) {
                form::CONSTANT => {}
                form::SAMPLED if data < sampled => {}
                form::SAMPLED => {
                    return Err(Refusal("a segment's samples are past the sampled table"));
                }
                _ => return Err(Refusal("a segment's form this version doesn't know")),
            }
        }
        let segment_interval = |g: usize| {
            self.interval_at(u32_at(self.bytes, self.record(table::SEGMENTS, g)) as usize)
        };

        // Properties, and each one's row per object. Property `p`'s rows
        // start at `p × objects`, the rows' segment counts together are at
        // most the segments, and the names' lengths together at most the
        // strings, so the work here is linear in the payload however the
        // references point.
        let mut segments_total = 0u64;
        let mut names_total = 0u64;
        for p in 0..self.count(table::PROPERTIES) {
            let at = self.record(table::PROPERTIES, p);
            let name_offset = u32_at(self.bytes, at) as usize;
            let name_length = u32_at(self.bytes, at + 4) as usize;
            names_total += name_length as u64;
            if names_total > self.count(table::STRINGS) as u64 {
                return Err(Refusal(
                    "the properties' names together are longer than the strings table",
                ));
            }
            if self.name(name_offset, name_length).is_none() {
                return Err(Refusal(
                    "a property's name runs past the strings, past MAX_NAME_BYTES, or isn't UTF-8",
                ));
            }
            let Some(kind) = Kind::from_u32(u32_at(self.bytes, at + 8)) else {
                return Err(Refusal("a property's kind this version doesn't know"));
            };
            let components = u32_at(self.bytes, at + 12);
            if components == 0 || components > MAX_COMPONENTS {
                return Err(Refusal(
                    "a property's components are 0 or past their limit (MAX_COMPONENTS)",
                ));
            }
            if kind == Kind::UnitQuaternion && components != 4 {
                return Err(Refusal(
                    "a unit quaternion property without four components",
                ));
            }
            let components = components as usize;
            let first_row = u32_at(self.bytes, at + 16) as usize;
            if first_row as u64 != p as u64 * self.objects as u64 {
                return Err(Refusal(
                    "a property's first row isn't its index times the objects",
                ));
            }
            if !run_fits(first_row, self.objects, rows) {
                return Err(Refusal("a property's rows run past the rows table"));
            }
            for o in 0..self.objects {
                let r = self.record(table::ROWS, first_row + o);
                let first = u32_at(self.bytes, r);
                let count = u32_at(self.bytes, r + 4) as usize;
                add_work(row_work(components, count))?;
                if first == NONE {
                    if count != 0 {
                        return Err(Refusal("a row has no first segment but a count"));
                    }
                    continue;
                }
                let first = first as usize;
                if !run_fits(first, count, segments) {
                    return Err(Refusal("a row's segments run past the segments table"));
                }
                segments_total += count as u64;
                if segments_total > segments as u64 {
                    return Err(Refusal(
                        "the rows' segments together outnumber the segments table",
                    ));
                }
                // The row's worst segment: an evaluate reads one of them.
                let mut worst = 0u64;
                for g in first..first + count {
                    if g > first && !segment_interval(g - 1).before(&segment_interval(g)) {
                        return Err(Refusal("a row's segments overlap or are out of order"));
                    }
                    worst = worst.max(self.check_segment_values(g, kind, components)?);
                }
                add_work(worst)?;
            }
        }
        Ok(work)
    }

    /// A segment's values fit the numbers, for a property of `components`
    /// components: O(1). Returns its work at its worst time beyond the
    /// row's own ([`sampled_work`]; 0 for a constant).
    fn check_segment_values(
        &self,
        g: usize,
        kind: Kind,
        components: usize,
    ) -> Result<u64, Refusal> {
        let at = self.record(table::SEGMENTS, g);
        let data = u32_at(self.bytes, at + 12) as usize;
        let numbers = self.count(table::NUMBERS);
        match u32_at(self.bytes, at + 8) {
            form::CONSTANT => {
                if !run_fits(data, components, numbers) {
                    return Err(Refusal("a constant's values run past the numbers"));
                }
                Ok(0)
            }
            _ => {
                let s = self.record(table::SAMPLED, data);
                let count = u32_at(self.bytes, s + 4) as usize;
                let first_value = u32_at(self.bytes, s + 8) as usize;
                let derivatives = u32_at(self.bytes, s + 12) as usize;
                if kind == Kind::UnitQuaternion && derivatives != 0 {
                    return Err(Refusal("a unit quaternion's samples with derivatives"));
                }
                let per = components * (1 + derivatives);
                let fits = count
                    .checked_mul(per)
                    .is_some_and(|n| run_fits(first_value, n, numbers));
                if !fits {
                    return Err(Refusal("a sampled segment's values run past the numbers"));
                }
                // The sampled table's checks have passed, so its options are known.
                Ok(sampled_work(
                    Algorithm::from_u32(u32_at(self.bytes, s + 16)).unwrap(),
                    u32_at(self.bytes, s + 20),
                    derivatives,
                    count,
                    kind,
                    components,
                ))
            }
        }
    }

    /// The channel's objects.
    pub fn objects(&self) -> usize {
        self.objects
    }

    /// One evaluate's work at its worst time, in work units (about a
    /// nanosecond of the evaluator natively each; `evaluate.rs` weighs
    /// them): every object's availability and every row's costliest
    /// segment. At most [`MAX_EVALUATE_WORK`]; `ChannelView::new` refuses a
    /// channel past it.
    pub fn work(&self) -> u64 {
        self.work
    }

    /// The object's availability intervals, or `None` when it has none
    /// (always available).
    pub fn availability(&self, object: usize) -> Option<impl Iterator<Item = IntervalView> + '_> {
        let at = self.record(table::OBJECTS, object);
        let first = u32_at(self.bytes, at);
        if first == NONE {
            return None;
        }
        let count = u32_at(self.bytes, at + 4) as usize;
        Some((first as usize..first as usize + count).map(|i| self.interval_at(i)))
    }

    /// Whether the object is available at `t`: always without availability;
    /// otherwise as 2.0's `IntervalSet.contains` (false for NaN).
    pub fn available(&self, object: usize, t: f64) -> bool {
        let at = self.record(table::OBJECTS, object);
        let first = u32_at(self.bytes, at);
        if first == NONE {
            return true;
        }
        let count = u32_at(self.bytes, at + 4) as usize;
        self.find(first as usize, count, t, |i| self.interval_at(i))
            .is_some()
    }

    /// The index in `first .. first + count` of the interval that holds
    /// `t`, by 2.0's `IntervalSet.find`: a binary search on the starts, then
    /// an exact check of both ends.
    fn find(
        &self,
        first: usize,
        count: usize,
        t: f64,
        interval: impl Fn(usize) -> IntervalView,
    ) -> Option<usize> {
        if t.is_nan() {
            return None;
        }
        let (mut lo, mut hi) = (0usize, count);
        while lo < hi {
            let mid = (lo + hi) / 2;
            if interval(first + mid).starts_at_or_before(t) {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        if lo == 0 {
            return None;
        }
        let candidate = first + lo - 1;
        interval(candidate).contains(t).then_some(candidate)
    }

    /// The channel's properties.
    pub fn property_count(&self) -> usize {
        self.count(table::PROPERTIES)
    }

    /// Property `p`, below [`ChannelView::property_count`].
    pub fn property(&self, p: usize) -> PropertyView<'a> {
        let at = self.record(table::PROPERTIES, p);
        PropertyView {
            channel: *self,
            name: self
                .name(
                    u32_at(self.bytes, at) as usize,
                    u32_at(self.bytes, at + 4) as usize,
                )
                .unwrap(),
            kind: Kind::from_u32(u32_at(self.bytes, at + 8)).unwrap(),
            components: u32_at(self.bytes, at + 12) as usize,
            first_row: u32_at(self.bytes, at + 16) as usize,
        }
    }

    fn segment(&self, g: usize, components: usize) -> SegmentView<'a> {
        let at = self.record(table::SEGMENTS, g);
        let interval = self.interval_at(u32_at(self.bytes, at) as usize);
        let frame = Frame::from_u32(u32_at(self.bytes, at + 4)).unwrap();
        let data = u32_at(self.bytes, at + 12) as usize;
        if u32_at(self.bytes, at + 8) == form::CONSTANT {
            return SegmentView::Constant {
                interval,
                frame,
                values: self.numbers(data, components),
            };
        }
        let s = self.record(table::SAMPLED, data);
        let count = u32_at(self.bytes, s + 4) as usize;
        let derivatives = u32_at(self.bytes, s + 12) as usize;
        SegmentView::Sampled {
            interval,
            frame,
            sampled: SampledView {
                times: self.numbers(u32_at(self.bytes, s) as usize, count),
                values: self.numbers(
                    u32_at(self.bytes, s + 8) as usize,
                    count * components * (1 + derivatives),
                ),
                derivatives,
                algorithm: Algorithm::from_u32(u32_at(self.bytes, s + 16)).unwrap(),
                degree: u32_at(self.bytes, s + 20),
                backward: Extrapolation::from_u32(u32_at(self.bytes, s + 24)).unwrap(),
                forward: Extrapolation::from_u32(u32_at(self.bytes, s + 28)).unwrap(),
                backward_duration: f64_at(self.bytes, s + 32),
                forward_duration: f64_at(self.bytes, s + 40),
            },
        }
    }
}

impl<'a> PropertyView<'a> {
    /// The object's segment that holds `t`, if any.
    pub fn segment_at(&self, object: usize, t: f64) -> Option<SegmentView<'a>> {
        let c = &self.channel;
        let r = c.record(table::ROWS, self.first_row + object);
        let first = u32_at(c.bytes, r);
        if first == NONE {
            return None;
        }
        let count = u32_at(c.bytes, r + 4) as usize;
        let interval =
            |g: usize| c.interval_at(u32_at(c.bytes, c.record(table::SEGMENTS, g)) as usize);
        c.find(first as usize, count, t, interval)
            .map(|g| c.segment(g, self.components))
    }
}
