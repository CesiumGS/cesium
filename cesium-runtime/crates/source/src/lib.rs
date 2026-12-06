//! The source framework (CS-1795; `docs/design/outside-sources-in-cesium-runtime.md`,
//! section 3.3, and the owner's answers on CS-1787 and CS-1792).
//!
//! A source is read by the host. The runtime never fetches: it says which
//! bytes it needs, the host fetches them through its own I/O (2.0's
//! `host.fetch`, a native host's asset accessor), so credentials, proxies
//! and request windows stay the host's, and passes them in. A [`Reader`]
//! is a small state machine the host drives through four calls, each a pure
//! function of its input:
//!
//! 1. **open**: the source's options in; a [`Step`] out: what to fetch
//!    first ([`Need`]s, with the reader's state so far), or the source's
//!    index at once.
//! 2. **feed**: the state, which need was fetched, and its bytes in; the
//!    next step out. Repeated until the step is `Ready` with the index.
//! 3. **tile**: the index and a tile's key in; the needs of that tile out
//!    ([`TileStep::Tile`]), or, when the index has to grow first (a PMTiles
//!    leaf directory), needs and a state to feed as after open
//!    ([`TileStep::Index`]): `feed` answers `Ready` with the index to use
//!    from then on, and the host asks for the tile again.
//! 4. **decode**: the index, the key and each need's bytes, in order, in;
//!    one [`DecodedTile`] out.
//!
//! **State stays plain data.** A reader is pure over its state and index
//! bytes: whoever holds them passes them back in, and the reader checks
//! them as it checks a source's bytes: as untrusted input. CS-1649's
//! decision 10.1 is answered A (CS-1833): a stateful session in a worker
//! holds a source's state and index, and decode stays a pure job.
//!
//! **Limits.** Every count a source, a state or an index states is checked
//! against a named limit and charged to the job's [`Budget`] before
//! anything is allocated for it (the trust boundary's byte unit, CS-1512).
//! A refusal is fixed text naming the limit, never the source's content.
//!
//! **Readers** (CS-1798): [`mvt`] reads Mapbox Vector Tiles by URL template,
//! and [`pmtiles`] reads PMTiles archives of them by byte range, on the
//! runtime's own bounded protobuf reader ([`protobuf`]) and gzip framing
//! ([`gzip`], over miniz_oxide, the one third-party crate here, reviewed in
//! `reviews/source-readers.md` before it was added, CS-1792). [`test_archive`]
//! reads a small binary archive written for the framework's tests: it
//! exercises every call and every part of the decoded tile, and no real data
//! comes in its format.

use cesium_decoded_tile::{Budget, DecodedTile, Refusal};

pub mod gzip;
pub mod mvt;
pub mod pmtiles;
pub mod protobuf;
pub mod step;
pub mod test_archive;

pub use step::{
    MAX_INDEX_ROUNDS, STEP_HEADER_BYTES, STEP_MAGIC, STEP_NEED_STRIDE, encode_needs, encode_step,
    encode_tile_step,
};

/// A tile's key: its level and its column and row at that level, in the
/// source's own tiling scheme.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct TileKey {
    pub level: u32,
    pub x: u32,
    pub y: u32,
}

/// Bytes the reader needs the host to fetch. `resource` is the index of a
/// resource the host named when it opened the source (0: the source
/// itself); the host turns it into a request, never the runtime.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Need {
    /// The whole resource.
    Whole { resource: u32 },
    /// `length` bytes from byte `start`.
    Range {
        resource: u32,
        start: u64,
        length: u64,
    },
    /// The tile `key` of a resource the host expands by key (a URL
    /// template with `{z}`, `{x}` and `{y}`, for a tiled source).
    Tile { resource: u32, key: TileKey },
}

/// What a reader answers to `open` and `feed`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Step {
    /// Fetch these, then feed each one's bytes back with `state`.
    Needs { state: Vec<u8>, needs: Vec<Need> },
    /// The source is open: its index, which the host passes with each tile.
    Ready { index: Vec<u8> },
}

/// What a reader answers to `tile`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TileStep {
    /// The tile's own needs: fetch them and pass their bytes to `decode`,
    /// in this order. None: the source has no such tile, and `decode` with
    /// no parts answers an empty tile.
    Tile(Vec<Need>),
    /// The index has to grow first (a PMTiles leaf directory): fetch these
    /// and feed them with `state`, as after `open`, until `feed` answers
    /// `Ready` with the index to use from then on; then ask for the tile
    /// again with that index. A tile takes at most [`MAX_INDEX_ROUNDS`] (3)
    /// of these, when each ask uses the index this tile's last feed
    /// answered.
    Index { state: Vec<u8>, needs: Vec<Need> },
}

impl TileStep {
    /// The tile's own needs, or `None` when the index has to grow first.
    pub fn tile_needs(self) -> Option<Vec<Need>> {
        match self {
            TileStep::Tile(needs) => Some(needs),
            TileStep::Index { .. } => None,
        }
    }
}

/// Needs in one step or one tile: 4,096.
pub const MAX_NEEDS: usize = 4096;

/// A state's or an index's bytes: 64 MiB. The host holds it, and passes
/// it back with each call.
pub const MAX_STATE_BYTES: u64 = 64 << 20;

/// One source format, driven by the host. Each call is a pure function of
/// its input and charges what it allocates to `budget`.
pub trait Reader: Sync {
    /// The source's options in (each reader states its own form; empty for
    /// none); the first step out.
    fn open(&self, options: &[u8], budget: &mut Budget) -> Result<Step, Refusal>;

    /// The bytes of the step's need number `need`, with the step's `state`;
    /// the next step out.
    fn feed(
        &self,
        state: &[u8],
        need: u32,
        bytes: &[u8],
        budget: &mut Budget,
    ) -> Result<Step, Refusal>;

    /// The needs of tile `key`, from the source's `index`, or what the
    /// index needs first.
    fn tile(&self, index: &[u8], key: TileKey, budget: &mut Budget) -> Result<TileStep, Refusal>;

    /// Tile `key`, decoded from the bytes of its needs, in the order `tile`
    /// listed them.
    fn decode(
        &self,
        index: &[u8],
        key: TileKey,
        parts: &[&[u8]],
        budget: &mut Budget,
    ) -> Result<DecodedTile, Refusal>;
}

/// The reader for a source kind, or `None` for a kind the runtime doesn't
/// read. The kinds are the runtime's names, not media types.
pub fn reader(kind: &str) -> Option<&'static dyn Reader> {
    match kind {
        test_archive::KIND => Some(&test_archive::TestArchive),
        mvt::KIND => Some(&mvt::Mvt),
        pmtiles::KIND => Some(&pmtiles::PmTiles),
        _ => None,
    }
}

/// A bounded reader of untrusted bytes, little-endian: every read is
/// checked against what is left, and fails with a refusal, never a panic.
#[derive(Clone, Copy, Debug)]
pub struct Cursor<'a> {
    bytes: &'a [u8],
    at: usize,
}

const SHORT: Refusal = Refusal("a source's bytes end before what they state");

impl<'a> Cursor<'a> {
    /// A cursor at the start of `bytes`.
    pub fn new(bytes: &'a [u8]) -> Cursor<'a> {
        Cursor { bytes, at: 0 }
    }

    /// The bytes not yet read.
    pub fn left(&self) -> usize {
        self.bytes.len() - self.at
    }

    /// The next `n` bytes.
    pub fn take(&mut self, n: usize) -> Result<&'a [u8], Refusal> {
        if n > self.left() {
            return Err(SHORT);
        }
        let out = &self.bytes[self.at..self.at + n];
        self.at += n;
        Ok(out)
    }

    fn array<const N: usize>(&mut self) -> Result<[u8; N], Refusal> {
        let mut out = [0u8; N];
        out.copy_from_slice(self.take(N)?);
        Ok(out)
    }

    pub fn u8(&mut self) -> Result<u8, Refusal> {
        Ok(self.array::<1>()?[0])
    }

    pub fn u32(&mut self) -> Result<u32, Refusal> {
        self.array().map(u32::from_le_bytes)
    }

    pub fn u16(&mut self) -> Result<u16, Refusal> {
        self.array().map(u16::from_le_bytes)
    }

    pub fn i32(&mut self) -> Result<i32, Refusal> {
        self.array().map(i32::from_le_bytes)
    }

    pub fn u64(&mut self) -> Result<u64, Refusal> {
        self.array().map(u64::from_le_bytes)
    }

    pub fn i64(&mut self) -> Result<i64, Refusal> {
        self.array().map(i64::from_le_bytes)
    }

    pub fn f64(&mut self) -> Result<f64, Refusal> {
        self.array().map(f64::from_le_bytes)
    }

    /// A count of items at least `min_bytes` each: refused past `limit`,
    /// or past what the bytes left can hold, before anything is sized by it.
    pub fn count(
        &mut self,
        min_bytes: usize,
        limit: u64,
        what: &'static str,
    ) -> Result<u32, Refusal> {
        let count = self.u32()?;
        if u64::from(count) > limit {
            return Err(Refusal(what));
        }
        if (count as u64).saturating_mul(min_bytes as u64) > self.left() as u64 {
            return Err(SHORT);
        }
        Ok(count)
    }
}
