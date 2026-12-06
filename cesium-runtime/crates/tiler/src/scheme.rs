//! The two quadtrees a tile tree is built on, and the tree itself.
//!
//! Every tile is a square in its scheme's **plane**, which is where the tiler
//! clips, simplifies and measures:
//!
//! - **Geographic** (2.0's `TilingScheme.geographic`, OGC's
//!   `WorldCRS84Quad`): two tiles at level 0, rows counted from the north.
//!   The plane is longitude and latitude in degrees, x east and y north, so a
//!   source's EPSG:4979 positions are its plane positions as they are. A
//!   tile at level `z` is `180 / 2^z` degrees on a side; every edge is a
//!   multiple of it, which binary64 holds exactly, so neighbors share their
//!   edges bit for bit.
//! - **Web Mercator** (2.0's `TilingScheme.webMercator`, XYZ, OGC's
//!   `WebMercatorQuad`): one tile at level 0, rows from the north. The plane
//!   is Web Mercator's x and y over the world's width, from 0 at the west
//!   and the south limit to 1 at the east and the north limit (85.0511°).
//!
//! **The tree.** A geographic tree has an explicit root, the world, whose two
//! children are the level-0 tiles; below them each child's region is exactly
//! a quarter of its parent's in longitude and latitude, which is how 3D
//! Tiles' implicit tiling divides a `region`, so each level-0 tile is the
//! root of an implicit quadtree. A Web Mercator tree halves Web Mercator's y,
//! not latitude, so its regions don't halve and every tile is explicit: its
//! region is computed from its own key, not from its parent's.

use cesium_math::elementary;
use std::f64::consts::PI;

/// The deepest level either quadtree has: at level 30 a Web Mercator tile
/// is about 3.7 cm across at the equator.
pub const MAX_LEVEL: u32 = 30;

/// Web Mercator's latitude limit, degrees: where its y reaches the square's
/// edge (`atan(sinh(π))`, 2.0's `MAX_LATITUDE`).
pub const MERCATOR_MAX_LATITUDE: f64 = 85.051_128_779_806_59;

/// WGS84's equatorial radius, meters: Web Mercator's sphere, and the ground
/// size a geometric error is stated at.
pub const EQUATORIAL_RADIUS: f64 = 6_378_137.0;

/// A quadtree.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum Scheme {
    /// Two tiles at level 0; the plane is longitude and latitude in degrees.
    Geographic = 1,
    /// One tile at level 0; the plane is Web Mercator over the world's width.
    WebMercator = 2,
}

/// A tile's key: its level, and its column from the west and row from the
/// north at that level. The same shape as the source framework's key.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct TileKey {
    pub level: u32,
    pub x: u32,
    pub y: u32,
}

impl TileKey {
    pub const fn new(level: u32, x: u32, y: u32) -> TileKey {
        TileKey { level, x, y }
    }

    /// Its four children: north-west, north-east, south-west, south-east.
    /// `None` at [`MAX_LEVEL`] and below it, where neither quadtree has
    /// children, or when a child's column or row wouldn't fit a `u32`.
    pub fn children(self) -> Option<[TileKey; 4]> {
        if self.level >= MAX_LEVEL {
            return None;
        }
        let level = self.level + 1;
        let x = self.x.checked_mul(2)?;
        let y = self.y.checked_mul(2)?;
        let (x1, y1) = (x.checked_add(1)?, y.checked_add(1)?);
        Some([
            TileKey::new(level, x, y),
            TileKey::new(level, x1, y),
            TileKey::new(level, x, y1),
            TileKey::new(level, x1, y1),
        ])
    }

    /// Its parent, or `None` at level 0.
    pub fn parent(self) -> Option<TileKey> {
        (self.level > 0).then(|| TileKey::new(self.level - 1, self.x / 2, self.y / 2))
    }

    /// Its ancestor at `level`, itself at its own level, `None` below it.
    pub fn ancestor(self, level: u32) -> Option<TileKey> {
        let up = self.level.checked_sub(level)?;
        Some(TileKey::new(
            level,
            self.x.checked_shr(up).unwrap_or(0),
            self.y.checked_shr(up).unwrap_or(0),
        ))
    }
}

/// A box in a scheme's plane: closed, west to east and south to north.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
}

impl Rect {
    /// The box grown by `margin` on every side.
    pub fn expand(self, margin: f64) -> Rect {
        Rect {
            min_x: self.min_x - margin,
            min_y: self.min_y - margin,
            max_x: self.max_x + margin,
            max_y: self.max_y + margin,
        }
    }

    /// Whether `(x, y)` is in the box or on its edge.
    pub fn contains(self, x: f64, y: f64) -> bool {
        x >= self.min_x && x <= self.max_x && y >= self.min_y && y <= self.max_y
    }

    /// Whether `other` lies in the box, edges included.
    pub fn holds(self, other: Rect) -> bool {
        other.min_x >= self.min_x
            && other.max_x <= self.max_x
            && other.min_y >= self.min_y
            && other.max_y <= self.max_y
    }

    /// Whether the two boxes share a point.
    pub fn meets(self, other: Rect) -> bool {
        other.min_x <= self.max_x
            && other.max_x >= self.min_x
            && other.min_y <= self.max_y
            && other.max_y >= self.min_y
    }

    /// Its center.
    pub fn center(self) -> [f64; 2] {
        [
            self.min_x + (self.max_x - self.min_x) / 2.0,
            self.min_y + (self.max_y - self.min_y) / 2.0,
        ]
    }

    /// Whether every coordinate is finite and the box isn't inside out.
    pub fn is_valid(self) -> bool {
        [self.min_x, self.min_y, self.max_x, self.max_y]
            .iter()
            .all(|c| c.is_finite())
            && self.min_x <= self.max_x
            && self.min_y <= self.max_y
    }
}

/// A geodetic region, radians: what a 3D Tiles `region` holds (heights
/// aside).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Region {
    pub west: f64,
    pub south: f64,
    pub east: f64,
    pub north: f64,
}

/// A node of a tile tree: a tile, or a geographic tree's explicit root.
#[derive(Clone, Debug, PartialEq)]
pub struct Node {
    /// The tile, or `None` for the explicit root.
    pub key: Option<TileKey>,
    /// Its region on the ellipsoid.
    pub region: Region,
    /// Its children's keys.
    pub children: Vec<TileKey>,
    /// Whether every tile below this node is a quarter of its parent's
    /// region in longitude and latitude, so a writer may describe the
    /// subtree with implicit tiling. False for Web Mercator, whose tiles are
    /// each explicit.
    pub implicit_below: bool,
}

impl Scheme {
    /// The scheme for its number, or `None`.
    pub fn from_u8(value: u8) -> Option<Scheme> {
        match value {
            1 => Some(Scheme::Geographic),
            2 => Some(Scheme::WebMercator),
            _ => None,
        }
    }

    /// Tiles across at `level`; `None` past [`MAX_LEVEL`].
    pub fn columns(self, level: u32) -> Option<u64> {
        let rows = self.rows(level)?;
        Some(match self {
            Scheme::Geographic => 2 * rows,
            Scheme::WebMercator => rows,
        })
    }

    /// Tiles down at `level`; `None` past [`MAX_LEVEL`].
    pub fn rows(self, level: u32) -> Option<u64> {
        (level <= MAX_LEVEL).then(|| 1u64 << level)
    }

    /// A tile's side at `level`, in plane units; `None` past [`MAX_LEVEL`].
    /// A power of two times a whole number, so binary64 holds it and its
    /// multiples exactly.
    pub fn tile_size(self, level: u32) -> Option<f64> {
        let scale = self.rows(level)? as f64;
        Some(match self {
            Scheme::Geographic => 180.0 / scale,
            Scheme::WebMercator => 1.0 / scale,
        })
    }

    /// Whether the scheme has the tile `key`.
    pub fn has(self, key: TileKey) -> bool {
        match (self.columns(key.level), self.rows(key.level)) {
            (Some(columns), Some(rows)) => u64::from(key.x) < columns && u64::from(key.y) < rows,
            _ => false,
        }
    }

    /// The whole plane: every level-0 tile.
    pub fn world(self) -> Rect {
        match self {
            Scheme::Geographic => Rect {
                min_x: -180.0,
                min_y: -90.0,
                max_x: 180.0,
                max_y: 90.0,
            },
            Scheme::WebMercator => Rect {
                min_x: 0.0,
                min_y: 0.0,
                max_x: 1.0,
                max_y: 1.0,
            },
        }
    }

    /// The tile's box in the plane, without a buffer; `None` for a key the
    /// scheme hasn't ([`Scheme::has`]). Each edge is computed from its own
    /// whole-number index, so a tile and its neighbor compute their shared
    /// edge the same way.
    pub fn bounds(self, key: TileKey) -> Option<Rect> {
        let size = self.tile_size(key.level)?;
        if !self.has(key) {
            return None;
        }
        let world = self.world();
        let x = f64::from(key.x);
        let y = f64::from(key.y);
        Some(Rect {
            min_x: world.min_x + x * size,
            max_x: world.min_x + (x + 1.0) * size,
            max_y: world.max_y - y * size,
            min_y: world.max_y - (y + 1.0) * size,
        })
    }

    /// The level-0 tiles.
    pub fn roots(self) -> Vec<TileKey> {
        let columns = match self {
            Scheme::Geographic => 2,
            Scheme::WebMercator => 1,
        };
        (0..columns).map(|x| TileKey::new(0, x, 0)).collect()
    }

    /// A position's place in the plane, from longitude and latitude in
    /// degrees. Web Mercator clamps latitude to its limit.
    pub fn project(self, longitude: f64, latitude: f64) -> [f64; 2] {
        match self {
            Scheme::Geographic => [longitude, latitude],
            Scheme::WebMercator => {
                let lat = latitude.clamp(-MERCATOR_MAX_LATITUDE, MERCATOR_MAX_LATITUDE);
                let s = elementary::sin(lat.to_radians());
                [
                    (longitude + 180.0) / 360.0,
                    0.5 + elementary::ln((1.0 + s) / (1.0 - s)) / (4.0 * PI),
                ]
            }
        }
    }

    /// Longitude and latitude in degrees of a place in the plane.
    pub fn unproject(self, x: f64, y: f64) -> [f64; 2] {
        match self {
            Scheme::Geographic => [x, y],
            Scheme::WebMercator => {
                let lat = 2.0 * elementary::atan(elementary::exp(2.0 * PI * (y - 0.5))) - PI / 2.0;
                [x * 360.0 - 180.0, lat.to_degrees()]
            }
        }
    }

    /// The tile's region on the ellipsoid, radians; `None` for a key the
    /// scheme hasn't. It is converted from the tile's box in degrees, so it
    /// is that box to the conversion's rounding: a host matches tiles by
    /// key, never by comparing regions.
    pub fn region(self, key: TileKey) -> Option<Region> {
        Some(self.region_of(self.bounds(key)?))
    }

    fn region_of(self, b: Rect) -> Region {
        let [west, south] = self.unproject(b.min_x, b.min_y);
        let [east, north] = self.unproject(b.max_x, b.max_y);
        Region {
            west: west.to_radians(),
            south: south.to_radians(),
            east: east.to_radians(),
            north: north.to_radians(),
        }
    }

    /// The tree's top: for a geographic tree, the explicit root (the world)
    /// whose two children are each an implicit quadtree's root; for Web
    /// Mercator, its one level-0 tile, explicit like every tile below it.
    pub fn root(self) -> Node {
        match self {
            Scheme::Geographic => {
                let world = self.world();
                Node {
                    key: None,
                    region: Region {
                        west: world.min_x.to_radians(),
                        south: world.min_y.to_radians(),
                        east: world.max_x.to_radians(),
                        north: world.max_y.to_radians(),
                    },
                    children: self.roots(),
                    implicit_below: true,
                }
            }
            // The one level-0 tile, whose box is the whole plane.
            Scheme::WebMercator => Node {
                key: Some(TileKey::new(0, 0, 0)),
                region: self.region_of(self.world()),
                children: TileKey::new(0, 0, 0)
                    .children()
                    .map_or_else(Vec::new, |c| c.to_vec()),
                implicit_below: false,
            },
        }
    }

    /// A tile as a node of the tree, with its four children (none at
    /// [`MAX_LEVEL`]); `None` for a key the scheme hasn't.
    pub fn node(self, key: TileKey) -> Option<Node> {
        Some(Node {
            key: Some(key),
            region: self.region(key)?,
            children: key.children().map_or_else(Vec::new, |c| c.to_vec()),
            implicit_below: self == Scheme::Geographic,
        })
    }

    /// Meters on the ground for one plane unit, at the equator, where a unit
    /// is longest: what a tolerance in the plane is stated as.
    pub fn meters_per_unit(self) -> f64 {
        match self {
            Scheme::Geographic => EQUATORIAL_RADIUS * PI / 180.0,
            Scheme::WebMercator => EQUATORIAL_RADIUS * 2.0 * PI,
        }
    }
}
