//! The time side channel (CS-1788 C, CS-1804): every time-bound value a
//! source carries, availability included, as plain columns, and its
//! evaluator, which gives each object's values as columns at a scene time,
//! for every viewer.
//!
//! It is two of the runtime's payload formats, with one `major.minor`
//! version between them (CS-1779): the channel a reader writes (`CRTC`), and
//! the evaluated columns a job returns (`CRTV`). This crate's `README.md` is
//! their text; the constants here are their numbers. No shader code goes in
//! either (CS-1778).
//!
//! - [`ChannelBuilder`] (in `build`) collects objects, availability,
//!   properties and their segments, checks them, and packs one channel.
//! - [`ChannelView`] (in `view`) reads a channel's bytes, checking every
//!   offset, count and order before anything is evaluated.
//! - [`evaluate`] (in `evaluate`) gives availability and every property's
//!   value for every object at one time, with CZML's interpolation and
//!   extrapolation as CesiumJS 1.x's `SampledProperty` applies them, and
//!   packs them as [`Evaluated`] columns.
//! - `interpolate` holds the three algorithms, operation for operation as
//!   1.x's `LinearApproximation`, `LagrangePolynomialApproximation` and
//!   `HermitePolynomialApproximation` order them, and the unit quaternion's
//!   conversion (1.x's `Quaternion.convertPackedArrayForInterpolation`).
//!
//! **Time** is TT seconds past J2000, one binary64, as `cesium-frames` and
//! 2.0's `Instant` hold it. The channel never converts between time scales,
//! so it reads no leap-second table: a reader converts a source's UTC times
//! to TT when it writes the channel, and a viewer converts its scene time.
//!
//! **Inertial positions** are refused by name, row by row
//! ([`Status::Inertial`]), until CS-1828 converts them.

mod build;
mod evaluate;
mod interpolate;
mod limits;
mod view;

pub use build::{ChannelBuilder, Interval, Sampled, Segment, Values};
pub use evaluate::{Evaluated, EvaluatedProperty, EvaluatedView, evaluate};
pub use limits::{
    MAX_CHANNEL_BYTES, MAX_COMPONENTS, MAX_DEGREE, MAX_DERIVATIVES, MAX_EVALUATE_WORK,
    MAX_NAME_BYTES, MAX_OBJECTS, MAX_PROPERTIES, MAX_RESULT_BYTES, MAX_SAMPLES, MAX_TABLE_ENTRIES,
    Refusal,
};
pub use view::{ChannelView, IntervalView, NumbersView, PropertyView, SampledView, SegmentView};

/// The channel's first four bytes: `CRTC` (0x43545243, little-endian).
pub const CHANNEL_MAGIC: u32 = u32::from_le_bytes(*b"CRTC");
/// The evaluated columns' first four bytes: `CRTV` (0x56545243).
pub const VALUES_MAGIC: u32 = u32::from_le_bytes(*b"CRTV");
/// The formats' major version. Another major is refused by name.
pub const VERSION_MAJOR: u16 = 0;
/// The formats' minor version. A minor version only adds.
pub const VERSION_MINOR: u16 = 1;

/// The channel's header size in this version, in bytes.
pub const CHANNEL_HEADER_BYTES: u32 = 120;
/// The evaluated columns' header size in this version, in bytes.
pub const VALUES_HEADER_BYTES: u32 = 56;
/// Every table and column starts on a multiple of this.
pub const ALIGN: u32 = 8;
/// "None" for an optional reference.
pub const NONE: u32 = u32::MAX;

/// The channel's tables, in the header's order. Each has a descriptor of
/// three u32s at `24 + 12 * table`: its offset, its count and its stride.
pub mod table {
    /// UTF-8 bytes every name points into (stride 1: the count is bytes).
    pub const STRINGS: usize = 0;
    /// One record per object: its availability.
    pub const OBJECTS: usize = 1;
    /// Time intervals, shared by availability and segments.
    pub const INTERVALS: usize = 2;
    pub const PROPERTIES: usize = 3;
    /// Each property's segments, one record per (property, object).
    pub const ROWS: usize = 4;
    pub const SEGMENTS: usize = 5;
    pub const SAMPLED: usize = 6;
    /// Binary64 numbers: times, values and constants.
    pub const NUMBERS: usize = 7;
    /// How many tables the header describes in this version.
    pub const COUNT: usize = 8;
}

/// Each record's stride in this version, in bytes, by table (strings: 1).
pub const STRIDES: [u32; table::COUNT] = [1, 8, 24, 24, 8, 16, 48, 8];

/// The evaluated columns' property record's stride in this version.
pub const VALUES_PROPERTY_STRIDE: u32 = 24;

/// An interval's flag: its start is closed (holds its own instant).
pub const START_CLOSED: u32 = 1;
/// An interval's flag: its stop is closed.
pub const STOP_CLOSED: u32 = 2;

/// What a property's values are, and how they interpolate.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Kind {
    /// Components interpolated each on its own: numbers, Cartesian
    /// positions and velocities, colors, scales.
    Plain = 1,
    /// A unit quaternion `x, y, z, w` (CZML's `unitQuaternion`), four
    /// components, interpolated as a rotation vector relative to the
    /// window's last sample, as 1.x's `Quaternion` does.
    UnitQuaternion = 2,
}

impl Kind {
    /// The kind for its number, or `None` for one this version doesn't know.
    pub fn from_u32(value: u32) -> Option<Kind> {
        Some(match value {
            1 => Kind::Plain,
            2 => Kind::UnitQuaternion,
            _ => return None,
        })
    }
}

/// The reference frame a segment's values are in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Frame {
    /// Not a position: no reference frame.
    None = 0,
    /// Earth-fixed (CZML's `FIXED`): EPSG:4978 meters for a position.
    Fixed = 1,
    /// Inertial (CZML's `INERTIAL`): refused by name until CS-1828.
    Inertial = 2,
}

impl Frame {
    /// The frame for its number, or `None` for one this version doesn't know.
    pub fn from_u32(value: u32) -> Option<Frame> {
        Some(match value {
            0 => Frame::None,
            1 => Frame::Fixed,
            2 => Frame::Inertial,
            _ => return None,
        })
    }
}

/// A segment's form: one value over its interval, or samples.
pub mod form {
    pub const CONSTANT: u32 = 1;
    pub const SAMPLED: u32 = 2;
}

/// CZML's `interpolationAlgorithm`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Algorithm {
    /// `LINEAR`: two samples, whatever the degree.
    Linear = 1,
    /// `LAGRANGE`: `max(degree + 1, 2)` samples.
    Lagrange = 2,
    /// `HERMITE`: `max(floor((degree + 1) / (derivatives + 1)), 2)` samples,
    /// with their derivatives where the samples carry them.
    Hermite = 3,
}

impl Algorithm {
    /// The algorithm for its number, or `None` for one this version doesn't know.
    pub fn from_u32(value: u32) -> Option<Algorithm> {
        Some(match value {
            1 => Algorithm::Linear,
            2 => Algorithm::Lagrange,
            3 => Algorithm::Hermite,
            _ => return None,
        })
    }
}

/// CZML's `forwardExtrapolationType` and `backwardExtrapolationType`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Extrapolation {
    /// `NONE`: no value outside the samples.
    None = 0,
    /// `HOLD`: the first or last sample's value.
    Hold = 1,
    /// `EXTRAPOLATE`: the interpolating polynomial, carried past the end.
    Extrapolate = 2,
}

impl Extrapolation {
    /// The type for its number, or `None` for one this version doesn't know.
    pub fn from_u32(value: u32) -> Option<Extrapolation> {
        Some(match value {
            0 => Extrapolation::None,
            1 => Extrapolation::Hold,
            2 => Extrapolation::Extrapolate,
            _ => return None,
        })
    }
}

/// Why a row has no value, or that it has one: the evaluated columns'
/// status byte per object and property.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Status {
    /// The row has a value.
    Value = 0,
    /// No segment of the property holds the time.
    NoInterval = 1,
    /// Before the first sample, with no backward extrapolation or past its
    /// duration.
    BeforeSamples = 2,
    /// After the last sample, with no forward extrapolation or past its
    /// duration.
    AfterSamples = 3,
    /// One sample, and the time isn't its own: interpolation needs two.
    TooFewSamples = 4,
    /// The segment's values are in an inertial reference frame, which the
    /// channel doesn't convert yet (CS-1828).
    Inertial = 5,
    /// The time is NaN or infinite.
    TimeNotFinite = 6,
}

impl Status {
    /// The status for its byte, or `None` for one this version doesn't know.
    pub fn from_u8(value: u8) -> Option<Status> {
        use Status::*;
        Some(match value {
            0 => Value,
            1 => NoInterval,
            2 => BeforeSamples,
            3 => AfterSamples,
            4 => TooFewSamples,
            5 => Inertial,
            6 => TimeNotFinite,
            _ => return None,
        })
    }

    /// The status's name, as the format's text and the record write it.
    pub fn name(self) -> &'static str {
        use Status::*;
        match self {
            Value => "value",
            NoInterval => "no-interval",
            BeforeSamples => "before-samples",
            AfterSamples => "after-samples",
            TooFewSamples => "too-few-samples",
            Inertial => "inertial",
            TimeNotFinite => "time-not-finite",
        }
    }
}
