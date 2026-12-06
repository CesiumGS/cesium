//! The decoded tile (CS-1787 D, CS-1795): cesium-runtime's one tile output,
//! for every source and every viewer. A glTF-shaped tile in one buffer:
//! meshes, primitives and accessors, feature ID sets and property tables in
//! the EXT_mesh_features and EXT_structural_metadata model, a float64 origin,
//! and optional float64 source columns. A viewer reads it in place, as typed
//! arrays over the buffer; no glb is written or parsed.
//!
//! It is one of the runtime's payload formats, with its own `major.minor`
//! version (CS-1779). The layout, the lifetime rule and the limits are in
//! this crate's `README.md`, which is the format's text; the constants here
//! are its numbers.
//!
//! - [`TileBuilder`] (in `build`) collects a tile's parts and packs them into
//!   one [`DecodedTile`], checking every count, index and feature ID first.
//! - [`TileView`] (in `view`) reads a payload back, checking every offset and
//!   reference before it hands out a slice. The runtime's own tests use it;
//!   viewers read with `cesium_runtime_tile.js` (JavaScript) or their own.
//! - [`Placement`] (in `place`) puts a source's geodetic positions at float32
//!   offsets from the origin, through the math crate's ellipsoid (CS-1825).
//! - [`Budget`] (in `limits`) charges the bytes a job allocates for what a
//!   source states, before it allocates them.

mod build;
mod limits;
mod place;
mod view;

pub use build::{
    Accessor, Column, DecodedTile, FeatureIdSet, Primitive, Property, PropertyValues, TileBuilder,
    bitmap,
};
pub use limits::{
    Budget, JOB_BYTES, MAX_ACCESSOR_COUNT, MAX_FEATURES, MAX_NAME_BYTES, MAX_TABLE_ENTRIES,
    MAX_TILE_BYTES, Refusal,
};
pub use place::Placement;
pub use view::{AccessorView, FeatureIdSetView, PrimitiveView, PropertyView, TableView, TileView};

/// The payload's first four bytes: `CRDT` (0x54445243, little-endian).
pub const MAGIC: u32 = u32::from_le_bytes(*b"CRDT");
/// The format's major version. Another major is refused by name.
pub const VERSION_MAJOR: u16 = 0;
/// The format's minor version. A minor version only adds: a field at the
/// end of a record (each table states its stride) or of the header (the
/// header states its size), a table, a component type, a semantic.
pub const VERSION_MINOR: u16 = 2;

/// The header's size in this version, in bytes.
pub const HEADER_BYTES: u32 = 144;
/// Every section and every accessor's data starts on a multiple of this.
pub const ALIGN: u32 = 8;
/// "None" for an optional reference to an accessor or a table entry.
pub const NONE: u32 = u32::MAX;

/// The tables, in the header's order. Each has a descriptor of three u32s
/// at `48 + 12 * table`: its offset, its count and its stride.
pub mod table {
    /// UTF-8 bytes every name points into (stride 1: the count is bytes).
    pub const STRINGS: usize = 0;
    pub const ACCESSORS: usize = 1;
    pub const MESHES: usize = 2;
    pub const PRIMITIVES: usize = 3;
    pub const ATTRIBUTES: usize = 4;
    pub const FEATURE_ID_SETS: usize = 5;
    pub const PROPERTY_TABLES: usize = 6;
    pub const PROPERTIES: usize = 7;
    /// How many tables the header describes in this version.
    pub const COUNT: usize = 8;
}

/// Each record's stride in this version, in bytes, by table (strings: 1).
/// 0.2 adds the source IDs to a property table's record (20 to 28 bytes).
pub const STRIDES: [u32; table::COUNT] = [1, 16, 16, 28, 12, 24, 28, 24];

/// Each record's stride in 0.1, the shortest a reader takes: a field past a
/// record's stride reads as absent (`NONE`).
pub const MIN_STRIDES: [u32; table::COUNT] = [1, 16, 16, 28, 12, 24, 20, 24];

/// A component type: what one element of an accessor's data is.
///
/// The decoded tile's own numbering, not glTF's GL enums: glTF's accessors
/// have no 64-bit types and its metadata names them as strings, and the
/// decoded tile carries both. `cesium_runtime_tile.js` maps each to its
/// typed array.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum ComponentType {
    I8 = 1,
    U8 = 2,
    I16 = 3,
    U16 = 4,
    I32 = 5,
    U32 = 6,
    I64 = 7,
    U64 = 8,
    F32 = 9,
    F64 = 10,
}

impl ComponentType {
    /// The type for its number, or `None` for one this version doesn't know.
    pub fn from_u32(value: u32) -> Option<ComponentType> {
        use ComponentType::*;
        Some(match value {
            1 => I8,
            2 => U8,
            3 => I16,
            4 => U16,
            5 => I32,
            6 => U32,
            7 => I64,
            8 => U64,
            9 => F32,
            10 => F64,
            _ => return None,
        })
    }

    /// One component's size in bytes.
    pub fn size(self) -> u32 {
        use ComponentType::*;
        match self {
            I8 | U8 => 1,
            I16 | U16 => 2,
            I32 | U32 | F32 => 4,
            I64 | U64 | F64 => 8,
        }
    }
}

/// A primitive's topology: glTF's `mode`, with glTF's numbers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Mode {
    Points = 0,
    Lines = 1,
    LineLoop = 2,
    LineStrip = 3,
    Triangles = 4,
    TriangleStrip = 5,
    TriangleFan = 6,
}

impl Mode {
    /// The mode for its number, or `None` past 6.
    pub fn from_u32(value: u32) -> Option<Mode> {
        use Mode::*;
        Some(match value {
            0 => Points,
            1 => Lines,
            2 => LineLoop,
            3 => LineStrip,
            4 => Triangles,
            5 => TriangleStrip,
            6 => TriangleFan,
            _ => return None,
        })
    }
}

/// A primitive's flag: its indices restart the strip or loop at the index
/// type's largest value (the vector drafts' primitive restart, CS-1789).
pub const PRIMITIVE_RESTART: u32 = 1;

/// A property's type, in EXT_structural_metadata's terms.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum PropertyType {
    /// One number per row, of the values accessor's component type.
    Scalar = 1,
    /// One bit per row, least significant bit first, in a U8 accessor.
    Boolean = 2,
    /// UTF-8 bytes in a U8 accessor, with `rows + 1` U32 offsets.
    String = 3,
}

impl PropertyType {
    /// The type for its number, or `None` for one this version doesn't know.
    pub fn from_u32(value: u32) -> Option<PropertyType> {
        Some(match value {
            1 => PropertyType::Scalar,
            2 => PropertyType::Boolean,
            3 => PropertyType::String,
            _ => return None,
        })
    }
}

/// The semantic of a vertex's position: float32, three components, in
/// EPSG:4978 meters from the tile's origin.
pub const POSITION: &str = "POSITION";
/// The semantic of the first feature ID attribute, as EXT_mesh_features
/// names it (`_FEATURE_ID_0`, `_FEATURE_ID_1`, and so on).
pub const FEATURE_ID_0: &str = "_FEATURE_ID_0";
/// The semantic of a vertex's source position: float64, three components,
/// in the tile's source CRS (the header's `source_crs`), as the source gave
/// it. Optional: for snapping and draping at the source's precision.
pub const SOURCE_POSITION: &str = "_SOURCE_POSITION";

/// EPSG:4979: longitude and latitude in degrees, height in meters above the
/// WGS84 ellipsoid, in that order (x, y, z), as 2.0's `FeatureBatch` has it.
pub const EPSG_4979: u32 = 4979;
/// EPSG:4978: Earth-fixed x, y and z in meters.
pub const EPSG_4978: u32 = 4978;
