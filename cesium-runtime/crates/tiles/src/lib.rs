//! The 3D Tiles decoder (CS-1129 A): today, tileset JSON parsed and
//! flattened into the tile table (CS-1437), the plain-data form of a tile
//! tree that crosses from the runtime to a viewer. Content payloads (glTF,
//! b3dm, i3dm, cmpt, pnts) come with their own item, into decoded tiles.
//!
//! The tile table is one of the runtime's payload formats, with its own
//! `major.minor` version (CS-1779). This crate's `README.md` is the
//! format's text; the constants here are its numbers.
//!
//! - [`decode_tileset`] parses tileset JSON (in `json`, a bounded parser)
//!   and writes its tree, breadth first, as a struct of arrays plus a
//!   string table: one [`TileTable`] buffer.
//! - [`TableView`] reads a table back, checking every offset and reference
//!   first. The runtime's own tests use it; 2.0 reads with its own reader
//!   (`packages/core/src/streaming/tileTable.ts`).

pub mod json;
mod table;
mod view;

pub use table::{TileTable, decode_tileset};
pub use view::{TableView, VolumeView};

/// The table's first four bytes: `CRTT` (0x54545243, little-endian).
pub const MAGIC: u32 = u32::from_le_bytes(*b"CRTT");
/// The format's major version. Another major is refused by name.
pub const VERSION_MAJOR: u16 = 0;
/// The format's minor version. A minor version only adds: a column at the
/// end (the header states how many), a field in the header's reserved
/// bytes or after the descriptor array (it states its size), a flag bit, a
/// volume kind.
pub const VERSION_MINOR: u16 = 1;

/// The header's size in this version, in bytes: 64, then a descriptor of
/// two u32s for each column.
pub const HEADER_BYTES: u32 = 64 + 8 * COLUMN_COUNT as u32;
/// Every column starts on a multiple of this, and the table's length is one.
pub const ALIGN: u32 = 8;
/// "None" for an optional reference to a row or a string.
pub const NONE: u32 = u32::MAX;

/// The columns, in the header's order. Each has a descriptor of two u32s at
/// `64 + 8 * column`: its offset from the table's start, and its count of
/// elements.
pub mod column {
    /// u8: the UTF-8 bytes every string points into, as (offset, length).
    pub const STRINGS: usize = 0;
    /// f64: transforms and bounding volumes' numbers.
    pub const NUMBERS: usize = 1;
    /// u32 per tile: its parent's row, `NONE` for the root (row 0).
    pub const TILE_PARENT: usize = 2;
    /// u32 per tile: its first child's row, `NONE` without children.
    pub const TILE_FIRST_CHILD: usize = 3;
    /// u32 per tile: how many children, rows `first .. first + count`.
    pub const TILE_CHILD_COUNT: usize = 4;
    /// u32 per tile: bits 0 and 1 the refinement (`REFINE_*`; 0: its
    /// parent's); the other bits 0.
    pub const TILE_FLAGS: usize = 5;
    /// f64 per tile: the geometric error as written; NaN when not given.
    pub const TILE_GEOMETRIC_ERROR: usize = 6;
    /// u32 per tile: where its transform's 16 numbers start in `NUMBERS`
    /// (column-major, as written), `NONE` without one.
    pub const TILE_TRANSFORM: usize = 7;
    /// u32 per tile: its bounding volume's row.
    pub const TILE_VOLUME: usize = 8;
    /// u32 per tile: its viewer request volume's row, or `NONE`.
    pub const TILE_REQUEST_VOLUME: usize = 9;
    /// u32 per tile: its first content's row, `NONE` without content.
    pub const TILE_FIRST_CONTENT: usize = 10;
    /// u32 per tile: how many contents.
    pub const TILE_CONTENT_COUNT: usize = 11;
    /// u32 per tile: its implicit tiling's row, or `NONE`.
    pub const TILE_IMPLICIT: usize = 12;
    /// u32 per volume: which kinds it gives (`VOLUME_*`, one bit each).
    pub const VOLUME_KINDS: usize = 13;
    /// u32 per volume: where its numbers start in `NUMBERS`: a box's 12, a
    /// region's 6 and a sphere's 4, in that order, for each kind it gives.
    pub const VOLUME_NUMBERS: usize = 14;
    /// u32 per content: its URI's offset in `STRINGS`, `NONE` without one.
    pub const CONTENT_URI: usize = 15;
    /// u32 per content: its URI's length in bytes.
    pub const CONTENT_URI_BYTES: usize = 16;
    /// u32 per content: its bounding volume's row, or `NONE`.
    pub const CONTENT_VOLUME: usize = 17;
    /// u32 per implicit tiling: its subdivision scheme (`SCHEME_*`; 0:
    /// neither).
    pub const IMPLICIT_SCHEME: usize = 18;
    /// u32 per implicit tiling: `subtreeLevels` (0 when not a whole number).
    pub const IMPLICIT_SUBTREE_LEVELS: usize = 19;
    /// u32 per implicit tiling: `availableLevels` (0 when not a whole number).
    pub const IMPLICIT_AVAILABLE_LEVELS: usize = 20;
    /// u32 per implicit tiling: its subtrees' URI template's offset, or `NONE`.
    pub const IMPLICIT_SUBTREES: usize = 21;
    /// u32 per implicit tiling: that template's length in bytes.
    pub const IMPLICIT_SUBTREES_BYTES: usize = 22;
    /// u32 per name in `extensionsRequired`: its offset in `STRINGS`.
    pub const REQUIRED_EXTENSION: usize = 23;
    /// u32 per name in `extensionsRequired`: its length in bytes.
    pub const REQUIRED_EXTENSION_BYTES: usize = 24;
}

/// How many columns the header describes in this version.
pub const COLUMN_COUNT: usize = 25;

/// Refinement `ADD`, in a tile's flags.
pub const REFINE_ADD: u32 = 1;
/// Refinement `REPLACE`, in a tile's flags.
pub const REFINE_REPLACE: u32 = 2;
/// A volume gives a box (12 numbers).
pub const VOLUME_BOX: u32 = 1;
/// A volume gives a region (6 numbers: west, south, east, north in radians,
/// then minimum and maximum height in meters).
pub const VOLUME_REGION: u32 = 2;
/// A volume gives a sphere (4 numbers).
pub const VOLUME_SPHERE: u32 = 4;
/// An implicit tiling's `QUADTREE` scheme.
pub const SCHEME_QUADTREE: u32 = 1;
/// An implicit tiling's `OCTREE` scheme.
pub const SCHEME_OCTREE: u32 = 2;
/// The header's flag: every byte of the strings column is ASCII, so a
/// string's byte offsets are its offsets in UTF-16 as well.
pub const FLAG_ASCII: u32 = 1;

/// The largest tileset JSON a job takes: 256 MiB.
pub const MAX_TILESET_BYTES: u64 = 1 << 28;
/// The most tiles one table holds: 2^24.
pub const MAX_TILES: u64 = 1 << 24;
/// The largest top-level `extensions` a tileset may give, as JSON text: 1
/// MiB. A viewer parses that text on its main thread (it hands the
/// extensions to applications as objects), so it is bounded; a tileset
/// past it is refused, and a reader refuses a table that carries more.
pub const MAX_EXTENSIONS_BYTES: u64 = 1 << 20;
