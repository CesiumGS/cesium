//! What a job accepts from a source, in the trust boundary's one unit, bytes
//! (CS-1512). A source is untrusted input, and a few bytes can state a count
//! no real tile needs. So every count a source states is checked before
//! anything is allocated for it: it is at or below a named limit, and its
//! bytes are charged to the job's [`Budget`] first. A refusal names the
//! limit, never the source's content, so its text can go into logs as it is
//! (the content seam's closed-text rule).

use std::fmt;

/// The bytes one job may allocate for what its source states: 1 GiB. Every
/// allocation a source's counts drive is charged first, the finished
/// payload included. A WebAssembly module has 4 GiB at most, and a job's
/// input and the host's copy of its output sit beside it.
pub const JOB_BYTES: u64 = 1 << 30;

/// A decoded tile's whole payload: 512 MiB. Offsets in the payload are u32,
/// so 4 GiB is the format's own ceiling; this is the runtime's.
pub const MAX_TILE_BYTES: u64 = 1 << 29;

/// Elements in one accessor: 2^28, as 2.0's content limits
/// (`MAX_ACCESSOR_COUNT` in `packages/core/src/io/contentLimits.ts`).
pub const MAX_ACCESSOR_COUNT: u64 = 1 << 28;

/// Features in one feature ID set, and rows in one property table: 2^24.
/// Feature IDs pass through 32-bit floats in some viewers, which hold whole
/// numbers exactly up to 2^24 (2.0's `MAX_FEATURES`).
pub const MAX_FEATURES: u64 = 1 << 24;

/// Entries in any one of the payload's tables (accessors, meshes,
/// primitives, attributes, feature ID sets, property tables, properties):
/// 2^16.
pub const MAX_TABLE_ENTRIES: u64 = 1 << 16;

/// A name's length in UTF-8 bytes (a mesh's, a semantic's, a label's, a
/// property table's or a property's): 32,768, as the trust boundary's limit
/// on a key (CS-1512).
pub const MAX_NAME_BYTES: u64 = 1 << 15;

/// Why a job refused its input: the limit or rule it broke, as fixed text.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Refusal(pub &'static str);

impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.0)
    }
}

impl std::error::Error for Refusal {}

/// The bytes a job may still allocate for its source. One per job; charged
/// before each allocation a source's counts drive.
#[derive(Debug)]
pub struct Budget {
    left: u64,
}

impl Budget {
    /// A budget of `bytes`.
    pub fn new(bytes: u64) -> Budget {
        Budget { left: bytes }
    }

    /// A budget of [`JOB_BYTES`].
    pub fn job() -> Budget {
        Budget::new(JOB_BYTES)
    }

    /// The bytes still free.
    pub fn left(&self) -> u64 {
        self.left
    }

    /// Charges `bytes`, or refuses when the budget can't hold them.
    pub fn charge(&mut self, bytes: u64) -> Result<(), Refusal> {
        if bytes > self.left {
            return Err(Refusal("past the job's byte budget (JOB_BYTES)"));
        }
        self.left -= bytes;
        Ok(())
    }

    /// Charges `count` elements of `T`, checked against `limit` first, then
    /// reserves room for them: a vector a source's count sizes.
    pub fn vec<T>(
        &mut self,
        count: u64,
        limit: u64,
        what: &'static str,
    ) -> Result<Vec<T>, Refusal> {
        if count > limit {
            return Err(Refusal(what));
        }
        let bytes = count
            .checked_mul(size_of::<T>() as u64)
            .ok_or(Refusal("past the job's byte budget (JOB_BYTES)"))?;
        self.charge(bytes)?;
        let mut out = Vec::new();
        out.try_reserve_exact(count as usize)
            .map_err(|_| Refusal("out of memory"))?;
        Ok(out)
    }
}
