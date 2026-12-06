//! The client tiler (CS-1796; `docs/design/outside-sources-in-cesium-runtime.md`,
//! section 7, in Cesium 2.0's repository).
//!
//! - **A tile tree for an untiled source** (a GeoJSON file, a KML document,
//!   a GeoParquet file's row groups): [`Index::build`] reads the whole source
//!   once and cuts it to the tiles of a coarse level, the first where no
//!   tile's slice is past a bound of bytes; the host holds the slices.
//!   Each tile below is cut from its parent's slice by [`tile`], a pure job.
//!   The tree is 2.0's geographic quadtree, under an explicit root, or Web
//!   Mercator's, each tile explicit ([`Scheme::root`], [`Scheme::node`]).
//! - **Clipping with a buffer**: a tile's content reaches a buffer past its
//!   edge (64 of 4,096 units by default), for the viewer to clip at the
//!   tile's edge, as Cesium's vector drafts' `clip` has it.
//! - **Simplification per level**: Douglas and Peucker's, by an importance
//!   computed once over each whole line and ring, so neighboring tiles keep
//!   the same positions and their content agrees where they overlap.
//! - **Dropping small features per level**: a line shorter than the level's
//!   tolerance, or a ring whose area is under its square, measured over the
//!   whole part, so a part kept at one level is kept at every level below.
//! - **Overzoom past a tiled source's last level**: [`overzoom`] cuts a
//!   deeper tile from its ancestor's content at the last level, with no new
//!   detail, its geometric error halving per level.
//!
//! The tiler works in its scheme's plane (`scheme.rs`) on features in plain
//! columns ([`Features`]); it does no I/O and holds nothing between jobs.
//! Turning a tile's content into a decoded tile is a reader's (points, lines
//! with primitive restart, polygons triangulated), not the tiler's.
//!
//! **What it guarantees.** Every tile's content is exactly what cutting the
//! whole source at that tile would give ([`reference_content`]), whichever
//! slice it was cut from; so two neighbors clip the same simplified parts,
//! and a feature that reaches a tile's own box at one level reaches a tile
//! at the next. `tests/tiler.rs` holds the tiler to each on generated data.

mod clip;
mod features;
mod scheme;
mod simplify;
mod slice;
mod tile;

pub use features::{Features, Kind, PartKind};
pub use scheme::{
    EQUATORIAL_RADIUS, MAX_LEVEL, MERCATOR_MAX_LATITUDE, Node, Rect, Region, Scheme, TileKey,
};
pub use simplify::WORK_PER_POSITION;
pub use slice::{MAX_SLICE_BYTES, SLICE_MAGIC, SLICE_VERSION_MAJOR, SLICE_VERSION_MINOR, Slice};
pub use tile::{Index, Options, Tile, overzoom, reference_content, tile, z_order};
