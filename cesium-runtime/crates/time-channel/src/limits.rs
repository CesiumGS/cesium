//! What the side channel accepts, in the trust boundary's one unit, bytes
//! (CS-1512). A channel comes from a reader of an untrusted source, and its
//! bytes come back from the host, so every count is checked before anything
//! is allocated or evaluated for it. A refusal names the limit or rule as
//! fixed text, never the channel's content.

use std::fmt;

/// A channel's whole payload: 512 MiB. Offsets are u32, so 4 GiB is the
/// format's own ceiling; this is the runtime's.
pub const MAX_CHANNEL_BYTES: u64 = 1 << 29;

/// The evaluated columns' whole payload: 512 MiB, checked before it is
/// allocated.
pub const MAX_RESULT_BYTES: u64 = 1 << 29;

/// Objects in one channel: 2^24, as the decoded tile's `MAX_FEATURES`, so an
/// object's index survives a viewer's float32.
pub const MAX_OBJECTS: u64 = 1 << 24;

/// Properties in one channel: 2^12.
pub const MAX_PROPERTIES: u64 = 1 << 12;

/// Entries in any one record table (intervals, rows, segments, sampled):
/// 2^26.
pub const MAX_TABLE_ENTRIES: u64 = 1 << 26;

/// Samples in one sampled segment: 2^24.
pub const MAX_SAMPLES: u64 = 1 << 24;

/// Components of one property's value: 16 (a 4 × 4 matrix).
pub const MAX_COMPONENTS: u32 = 16;

/// Derivatives a sample may carry: 2 (velocity and acceleration).
pub const MAX_DERIVATIVES: u32 = 2;

/// An interpolation degree: 32. 1.x has no limit; CZML's examples use 1 to
/// 7, and a window of 33 samples bounds each value's work.
pub const MAX_DEGREE: u32 = 32;

/// One evaluate's work, in work units (about a nanosecond of the evaluator
/// natively each; `ChannelView::work` counts them): 2^27.
/// Every row reads one segment per evaluate, but rows may share one sampled
/// record, so 24 bytes of rows and segments can each ask for a full
/// degree-32 window: the channel's size alone doesn't bound the work.
/// `ChannelView::new` counts it at each row's costliest segment and refuses
/// a channel past this. `README.md`, "Limits", gives the time it measures.
pub const MAX_EVALUATE_WORK: u64 = 1 << 27;

/// A property's name in UTF-8 bytes: 32,768, as the trust boundary's limit
/// on a key (CS-1512).
pub const MAX_NAME_BYTES: u64 = 1 << 15;

/// Why the runtime refused a channel or a job: the limit or rule, as fixed
/// text.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Refusal(pub &'static str);

impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.0)
    }
}

impl std::error::Error for Refusal {}
