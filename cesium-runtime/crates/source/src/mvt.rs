//! Mapbox Vector Tiles (MVT 2.1) by URL template, read into decoded tiles
//! (CS-1798; `docs/design/outside-sources-in-cesium-runtime.md`, section
//! 4.1, in Cesium 2.0's repository).
//!
//! **The source.** Resource 0 is a URL template with `{z}`, `{x}` and `{y}`
//! that the host expands by key and fetches; the runtime never sees it. The
//! tiling scheme is Web Mercator's (EPSG:3857), rows from the north: level
//! `z` has `2^z` columns and rows. Options are empty (levels 0 to
//! [`MAX_LEVEL`]) or eight bytes, the first and last level the source has
//! (u32 each, little-endian). `open` answers `Ready` at once: nothing is
//! fetched before the first tile. A tile's one need is the template at its
//! key. A host passes a missing tile (an HTTP 404 or 204) as no bytes, and
//! it decodes as an empty tile, as 1.x does.
//!
//! **The decode** ([`decode_mvt`], which the PMTiles reader shares). The
//! protobuf is read by the runtime's own bounded reader ([`crate::protobuf`]),
//! and a tile that starts as gzip does is inflated first, up to
//! [`MAX_MVT_BYTES`]. Each layer becomes one mesh, named for the layer, of up
//! to three primitives in this order, each only when the layer has that
//! geometry:
//!
//! - POINT features: POINTS, one vertex per point.
//! - LINESTRING features: LINE_STRIP with primitive restart, one strip per
//!   line, as Cesium's vector drafts have lines (CS-1789).
//! - POLYGON features: LINE_LOOP with primitive restart, one loop per ring,
//!   in the tile's order and winding (an exterior ring has positive area in
//!   tile coordinates, by the spec's surveyor's formula; holes negative), so
//!   a viewer or a later step can group and fill them. Triangles with
//!   EXT_mesh_polygon's ranges are not written yet.
//!
//! Every primitive has `POSITION`, `_FEATURE_ID_0` (the feature's number in
//! its layer) and `_SOURCE_POSITION` (EPSG:4979: longitude and latitude by
//! Web Mercator's inverse, in float64, at height 0, since MVT has no
//! heights), and one feature ID set naming the layer's property table. The
//! tile's origin is its center at height 0 on WGS84. Geometry may lie up to
//! one tile's width past the tile's edge (the spec's buffer); it is kept, as
//! the source gives it, for the tiler or the viewer to clip.
//!
//! **The property table**, one per layer, one row per feature (the
//! feature's number in its layer is its row and its feature ID). One column
//! per key some feature uses, typed by the values it takes in this tile:
//! booleans only, BOOLEAN; text only, STRING; integers only, an I64 SCALAR
//! (U64 when one is past `i64::MAX` and none is negative); numbers with a
//! float among them, an F64 SCALAR; anything else, STRING, with numbers and
//! booleans written as text (Rust's shortest form that reads back the same,
//! never with an exponent). A feature without the key has no value there
//! (the validity bitmap). When a feature names a key twice, the first value
//! counts. The feature's `id`, where some feature has one, is the property
//! table's source IDs (the decoded tile's slot for them, format 0.2), with a
//! validity bit per row, apart from the columns: a key named `id`, or
//! anything else, is a column like any other.
//!
//! **Limits.** Each is named and refused before anything is sized by it; what
//! each layer allocates is charged to the job's budget first.

use cesium_decoded_tile::{
    Budget, Column, DecodedTile, EPSG_4979, FEATURE_ID_0, FeatureIdSet, MAX_ACCESSOR_COUNT,
    MAX_FEATURES, MAX_NAME_BYTES, Mode, POSITION, Placement, Primitive, Property, PropertyValues,
    Refusal, SOURCE_POSITION, TileBuilder, bitmap,
};
use cesium_math::Ellipsoid;
use cesium_math::elementary::{atan, sinh};

use crate::protobuf::{self, Fields, Uint32s, Value};
use crate::{Cursor, Need, Reader, Step, TileKey, TileStep, gzip};

/// The source kind's name.
pub const KIND: &str = "cesium-runtime:mvt";
/// The deepest level: 30, so a level's columns fit a u32.
pub const MAX_LEVEL: u32 = 30;
/// One tile's bytes, before and after gzip: 64 MiB.
pub const MAX_MVT_BYTES: u64 = 64 << 20;
/// Layers in one tile.
pub const MAX_LAYERS: u64 = 1 << 10;
/// Keys in one layer.
pub const MAX_KEYS: u64 = 1 << 16;
/// Values in one layer.
pub const MAX_VALUES: u64 = 1 << 22;
/// A layer's extent: 2^20 tile units a side (the spec's default is 4,096).
pub const MAX_EXTENT: u64 = 1 << 20;

/// The index's first four bytes.
const INDEX_MAGIC: u32 = u32::from_le_bytes(*b"CMVI");
const INDEX_VERSION: u32 = 1;
const INDEX_BYTES: usize = 16;

/// The MVT reader.
pub struct Mvt;

/// The levels an index allows, checked.
fn levels(index: &[u8]) -> Result<(u32, u32), Refusal> {
    let mut c = Cursor::new(index);
    if index.len() != INDEX_BYTES || c.u32()? != INDEX_MAGIC || c.u32()? != INDEX_VERSION {
        return Err(Refusal("not an MVT source's index"));
    }
    let (min, max) = (c.u32()?, c.u32()?);
    if min > max || max > MAX_LEVEL {
        return Err(Refusal(
            "an MVT source's levels out of order or past MAX_LEVEL",
        ));
    }
    Ok((min, max))
}

/// Whether `key` is in Web Mercator's tree at a level the index allows.
fn check_key(index: &[u8], key: TileKey) -> Result<(), Refusal> {
    let (min, max) = levels(index)?;
    if !in_tree(key) {
        return Err(Refusal("a tile key outside the Web Mercator quadtree"));
    }
    if key.level < min || key.level > max {
        return Err(Refusal("a tile past the source's levels"));
    }
    Ok(())
}

/// Whether `key` is in Web Mercator's tree: `2^z` columns and rows.
pub fn in_tree(key: TileKey) -> bool {
    key.level <= MAX_LEVEL
        && u64::from(key.x) < 1u64 << key.level
        && u64::from(key.y) < 1u64 << key.level
}

impl Reader for Mvt {
    fn open(&self, options: &[u8], _budget: &mut Budget) -> Result<Step, Refusal> {
        let (min, max) = match options.len() {
            0 => (0, MAX_LEVEL),
            8 => {
                let mut c = Cursor::new(options);
                (c.u32()?, c.u32()?)
            }
            _ => return Err(Refusal("MVT options are none, or a first and a last level")),
        };
        if min > max || max > MAX_LEVEL {
            return Err(Refusal(
                "an MVT source's levels out of order or past MAX_LEVEL",
            ));
        }
        let mut index = Vec::with_capacity(INDEX_BYTES);
        for v in [INDEX_MAGIC, INDEX_VERSION, min, max] {
            index.extend_from_slice(&v.to_le_bytes());
        }
        Ok(Step::Ready { index })
    }

    fn feed(&self, _: &[u8], _: u32, _: &[u8], _: &mut Budget) -> Result<Step, Refusal> {
        Err(Refusal("an MVT source is ready at open and takes no feed"))
    }

    fn tile(&self, index: &[u8], key: TileKey, _budget: &mut Budget) -> Result<TileStep, Refusal> {
        check_key(index, key)?;
        Ok(TileStep::Tile(vec![Need::Tile { resource: 0, key }]))
    }

    fn decode(
        &self,
        index: &[u8],
        key: TileKey,
        parts: &[&[u8]],
        budget: &mut Budget,
    ) -> Result<DecodedTile, Refusal> {
        check_key(index, key)?;
        let [bytes] = parts else {
            return Err(Refusal("a tile's bytes don't match its needs"));
        };
        decode_mvt(key, bytes, budget)
    }
}

/// Longitude and latitude in degrees of a point at (`fx`, `fy`) across Web
/// Mercator's whole square, from its upper left, by the projection's inverse.
fn mercator_degrees(fx: f64, fy: f64) -> [f64; 3] {
    let pi = std::f64::consts::PI;
    let latitude = atan(sinh(pi * (1.0 - 2.0 * fy)));
    [fx * 360.0 - 180.0, latitude.to_degrees(), 0.0]
}

/// The tile's geometry, from tile units to EPSG:4979.
#[derive(Clone, Copy)]
struct Frame {
    x: f64,
    y: f64,
    /// Tile units across the whole square: `2^z × extent`.
    across: f64,
}

impl Frame {
    fn new(key: TileKey, extent: u32) -> Frame {
        Frame {
            x: f64::from(key.x) * f64::from(extent),
            y: f64::from(key.y) * f64::from(extent),
            across: f64::from(extent) * (1u64 << key.level) as f64,
        }
    }

    fn degrees(&self, px: i64, py: i64) -> [f64; 3] {
        mercator_degrees(
            (self.x + px as f64) / self.across,
            (self.y + py as f64) / self.across,
        )
    }
}

/// A tile's center, in degrees, at height 0.
fn center(key: TileKey) -> [f64; 3] {
    let n = (1u64 << key.level) as f64;
    mercator_degrees((f64::from(key.x) + 0.5) / n, (f64::from(key.y) + 0.5) / n)
}

/// An MVT tile's bytes (gzip or not; none for an empty tile) at `key`, as
/// a decoded tile.
pub fn decode_mvt(key: TileKey, bytes: &[u8], budget: &mut Budget) -> Result<DecodedTile, Refusal> {
    if !in_tree(key) {
        return Err(Refusal("a tile key outside the Web Mercator quadtree"));
    }
    if bytes.len() as u64 > MAX_MVT_BYTES {
        return Err(Refusal("an MVT tile past MAX_MVT_BYTES"));
    }
    let inflated;
    let bytes = if gzip::is_gzip(bytes) {
        inflated = gzip::decompress(
            bytes,
            MAX_MVT_BYTES,
            "an MVT tile past MAX_MVT_BYTES",
            budget,
        )?;
        &inflated[..]
    } else {
        bytes
    };
    let placement = Placement::at_degrees(Ellipsoid::WGS84, center(key))?;
    let mut builder = TileBuilder::new(placement.origin())?;
    builder.source_crs(EPSG_4979);
    let mut fields = Fields::new(bytes);
    let mut layers = 0u64;
    while let Some((number, value)) = fields.next_field()? {
        if number != 3 {
            continue; // Extensions (16 and up) and unknown fields.
        }
        layers += 1;
        if layers > MAX_LAYERS {
            return Err(Refusal("an MVT tile past MAX_LAYERS"));
        }
        let layer = protobuf::bytes(value, "an MVT layer that isn't a message")?;
        decode_layer(key, layer, &placement, &mut builder, budget)?;
    }
    builder.finish(budget)
}

/// A property value, as the layer's value list holds it.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Val<'a> {
    Text(&'a str),
    F32(f32),
    F64(f64),
    Int(i64),
    Uint(u64),
    Bool(bool),
}

fn value(bytes: &[u8]) -> Result<Val<'_>, Refusal> {
    let mut f = Fields::new(bytes);
    let mut out = None;
    while let Some((number, v)) = f.next_field()? {
        let this = match (number, v) {
            (1, Value::Bytes(b)) => {
                Val::Text(std::str::from_utf8(b).map_err(|_| Refusal("MVT text that isn't UTF-8"))?)
            }
            (2, Value::Fixed32(b)) => Val::F32(f32::from_bits(b)),
            (3, Value::Fixed64(b)) => Val::F64(f64::from_bits(b)),
            (4, Value::Varint(v)) => Val::Int(v as i64),
            (5, Value::Varint(v)) => Val::Uint(v),
            (6, Value::Varint(v)) => Val::Int(protobuf::zigzag(v)),
            (7, Value::Varint(v)) => Val::Bool(v != 0),
            (1..=7, _) => return Err(Refusal("an MVT value of the wrong wire type")),
            _ => continue,
        };
        if out.replace(this).is_some() {
            return Err(Refusal("an MVT value with more than one of its fields"));
        }
    }
    out.ok_or(Refusal("an MVT value with none of its fields"))
}

/// A counting writer: how many bytes a value's text form takes.
struct Count(u64);

impl std::fmt::Write for Count {
    fn write_str(&mut self, s: &str) -> std::fmt::Result {
        self.0 += s.len() as u64;
        Ok(())
    }
}

/// A value's text form, for a STRING column of mixed values.
fn write_text(v: Val, out: &mut impl std::fmt::Write) {
    let _ = match v {
        Val::Text(s) => out.write_str(s),
        Val::F32(x) => write!(out, "{x}"),
        Val::F64(x) => write!(out, "{x}"),
        Val::Int(x) => write!(out, "{x}"),
        Val::Uint(x) => write!(out, "{x}"),
        Val::Bool(x) => write!(out, "{x}"),
    };
}

/// A writer that appends to bytes.
struct Append<'a>(&'a mut Vec<u8>);

impl std::fmt::Write for Append<'_> {
    fn write_str(&mut self, s: &str) -> std::fmt::Result {
        self.0.extend_from_slice(s.as_bytes());
        Ok(())
    }
}

fn text_len(v: Val) -> u64 {
    let mut c = Count(0);
    write_text(v, &mut c);
    c.0
}

/// Which kinds of value a key takes in a layer.
#[derive(Clone, Copy, Default)]
struct Kinds {
    text: bool,
    boolean: bool,
    int: bool,
    negative: bool,
    big: bool,
    float: bool,
    /// Bytes as text, if the column is STRING.
    text_bytes: u64,
    used: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ColumnKind {
    Boolean,
    Text,
    I64,
    U64,
    F64,
}

impl Kinds {
    fn add(&mut self, v: Val) {
        self.used = true;
        match v {
            Val::Text(_) => self.text = true,
            Val::Bool(_) => self.boolean = true,
            Val::F32(_) | Val::F64(_) => self.float = true,
            Val::Int(x) => {
                self.int = true;
                self.negative |= x < 0;
            }
            Val::Uint(x) => {
                self.int = true;
                self.big |= x > i64::MAX as u64;
            }
        }
        self.text_bytes = self.text_bytes.saturating_add(text_len(v));
    }

    fn column(&self) -> ColumnKind {
        let numeric = self.int || self.float;
        match (self.text, self.boolean, numeric) {
            (false, true, false) => ColumnKind::Boolean,
            (false, false, true) if self.float => ColumnKind::F64,
            (false, false, true) if !self.big => ColumnKind::I64,
            (false, false, true) if !self.negative => ColumnKind::U64,
            (false, false, true) => ColumnKind::F64,
            _ => ColumnKind::Text,
        }
    }
}

/// Geometry types (the spec's `GeomType`).
const UNKNOWN: u64 = 0;
const POINT: u64 = 1;
const LINESTRING: u64 = 2;
const POLYGON: u64 = 3;

/// A feature's fields, as their bytes.
#[derive(Clone, Copy, Default)]
struct FeatureFields<'a> {
    id: Option<u64>,
    kind: u64,
    bytes: &'a [u8],
}

fn feature(bytes: &[u8]) -> Result<FeatureFields<'_>, Refusal> {
    let mut f = Fields::new(bytes);
    let mut out = FeatureFields {
        bytes,
        ..Default::default()
    };
    while let Some((number, v)) = f.next_field()? {
        match number {
            1 => {
                out.id = Some(protobuf::varint(
                    v,
                    "an MVT feature id that isn't a varint",
                )?)
            }
            3 => {
                out.kind = protobuf::varint(v, "an MVT geometry type that isn't a varint")?;
                if out.kind > POLYGON {
                    return Err(Refusal("an MVT geometry type the spec doesn't have"));
                }
            }
            _ => {}
        }
    }
    Ok(out)
}

/// Each value of a feature's repeated uint32 field `number` (tags, 2;
/// geometry, 4), across every occurrence of the field, packed or not.
fn each_u32(
    bytes: &[u8],
    number: u32,
    mut each: impl FnMut(u32) -> Result<(), Refusal>,
) -> Result<(), Refusal> {
    let mut f = Fields::new(bytes);
    while let Some((n, v)) = f.next_field()? {
        if n == number {
            let mut values = Uint32s::of(v)?;
            while let Some(x) = values.next_value()? {
                each(x)?;
            }
        }
    }
    Ok(())
}

/// One step of a feature's geometry.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Event {
    /// A new line or ring starts (not for points).
    Part,
    /// A vertex, in tile units.
    Vertex(i64, i64),
}

const CMD_MOVE_TO: u32 = 1;
const CMD_LINE_TO: u32 = 2;
const CMD_CLOSE_PATH: u32 = 7;

/// Whether a finished line or ring has enough vertices.
fn check_part(kind: u64, n: u64) -> Result<(), Refusal> {
    match kind {
        LINESTRING if n < 2 => Err(Refusal("an MVT line of fewer than two vertices")),
        POLYGON if n < 3 => Err(Refusal("an MVT ring of fewer than three vertices")),
        _ => Ok(()),
    }
}

/// A feature's geometry commands, checked against its type and the
/// buffer, as events. Every command and its parameters are read through
/// bounds checks; a broken stream is refused, never indexed past.
fn geometry(
    feature: &FeatureFields,
    extent: i64,
    mut emit: impl FnMut(Event) -> Result<(), Refusal>,
) -> Result<(), Refusal> {
    const BROKEN: Refusal = Refusal("an MVT geometry whose commands don't match its type");
    let kind = feature.kind;
    let (mut cx, mut cy) = (0i64, 0i64);
    // The command in progress, its parameters left, and the part's state.
    let mut command = 0u32;
    let mut left = 0u64;
    let mut pending_x: Option<i64> = None;
    let mut part_vertices = 0u64;
    // For polygons, the next command expected: MoveTo, then LineTo, then ClosePath.
    let mut expect = CMD_MOVE_TO;
    each_u32(feature.bytes, 4, |word| {
        if left == 0 {
            command = word & 7;
            let count = u64::from(word >> 3);
            match (kind, command) {
                (_, CMD_MOVE_TO) if count == 0 => return Err(BROKEN),
                (_, CMD_LINE_TO) if count == 0 => return Err(BROKEN),
                (POINT, CMD_MOVE_TO) => {}
                (LINESTRING | POLYGON, CMD_MOVE_TO) if count == 1 && expect == CMD_MOVE_TO => {
                    if part_vertices > 0 {
                        check_part(kind, part_vertices)?;
                    }
                    part_vertices = 0;
                    emit(Event::Part)?;
                    expect = CMD_LINE_TO;
                }
                (LINESTRING, CMD_LINE_TO) if expect == CMD_LINE_TO => expect = CMD_MOVE_TO,
                (POLYGON, CMD_LINE_TO) if expect == CMD_LINE_TO => expect = CMD_CLOSE_PATH,
                (POLYGON, CMD_CLOSE_PATH) if count == 1 && expect == CMD_CLOSE_PATH => {
                    check_part(kind, part_vertices)?;
                    part_vertices = 0;
                    expect = CMD_MOVE_TO;
                    return Ok(());
                }
                _ => return Err(BROKEN),
            }
            left = count * 2;
            return Ok(());
        }
        left -= 1;
        let delta = protobuf::zigzag(u64::from(word));
        match pending_x.take() {
            None => pending_x = Some(delta),
            Some(dx) => {
                cx += dx;
                cy += delta;
                if cx < -extent || cx > 2 * extent || cy < -extent || cy > 2 * extent {
                    return Err(Refusal(
                        "an MVT coordinate more than a tile's width outside its tile",
                    ));
                }
                part_vertices += 1;
                emit(Event::Vertex(cx, cy))?;
            }
        }
        Ok(())
    })?;
    if left != 0 {
        return Err(Refusal("an MVT geometry that ends inside a command"));
    }
    match kind {
        LINESTRING if expect == CMD_LINE_TO => Err(BROKEN),
        LINESTRING if part_vertices > 0 => check_part(kind, part_vertices),
        POLYGON if expect != CMD_MOVE_TO => Err(BROKEN),
        _ => Ok(()),
    }
}

/// Geometry classes, in the mesh's primitive order.
const CLASSES: [(u64, Mode, bool); 3] = [
    (POINT, Mode::Points, false),
    (LINESTRING, Mode::LineStrip, true),
    (POLYGON, Mode::LineLoop, true),
];

/// Per class, the vertices and parts a layer holds.
#[derive(Clone, Copy, Default)]
struct Counts {
    vertices: u64,
    parts: u64,
}

/// The keys and values of a layer, and its features' bytes.
struct Layer<'a> {
    name: &'a str,
    extent: u32,
    keys: Vec<&'a str>,
    values: Vec<Val<'a>>,
    features: Vec<&'a [u8]>,
}

fn layer_fields<'a>(bytes: &'a [u8], budget: &mut Budget) -> Result<Layer<'a>, Refusal> {
    // First, the counts, so each list is sized and charged once.
    let (mut keys, mut values, mut features) = (0u64, 0u64, 0u64);
    let mut f = Fields::new(bytes);
    while let Some((number, _)) = f.next_field()? {
        match number {
            2 => features += 1,
            3 => keys += 1,
            4 => values += 1,
            _ => {}
        }
    }
    if features > MAX_FEATURES {
        return Err(Refusal("an MVT layer past MAX_FEATURES"));
    }
    let mut layer = Layer {
        name: "",
        extent: 4096,
        keys: budget.vec(keys, MAX_KEYS, "an MVT layer past MAX_KEYS")?,
        values: budget.vec(values, MAX_VALUES, "an MVT layer past MAX_VALUES")?,
        features: budget.vec(features, MAX_FEATURES, "an MVT layer past MAX_FEATURES")?,
    };
    let (mut named, mut version) = (false, 1u64);
    let mut f = Fields::new(bytes);
    while let Some((number, v)) = f.next_field()? {
        match number {
            1 => {
                let b = protobuf::bytes(v, "an MVT layer name that isn't text")?;
                if b.len() as u64 > MAX_NAME_BYTES {
                    return Err(Refusal("a name past MAX_NAME_BYTES"));
                }
                layer.name =
                    std::str::from_utf8(b).map_err(|_| Refusal("MVT text that isn't UTF-8"))?;
                named = true;
            }
            2 => layer
                .features
                .push(protobuf::bytes(v, "an MVT feature that isn't a message")?),
            3 => {
                let b = protobuf::bytes(v, "an MVT key that isn't text")?;
                layer.keys.push(
                    std::str::from_utf8(b).map_err(|_| Refusal("MVT text that isn't UTF-8"))?,
                );
            }
            4 => layer.values.push(value(protobuf::bytes(
                v,
                "an MVT value that isn't a message",
            )?)?),
            5 => {
                let e = protobuf::varint(v, "an MVT extent that isn't a varint")?;
                if e == 0 || e > MAX_EXTENT {
                    return Err(Refusal("an MVT extent of 0 or past MAX_EXTENT"));
                }
                layer.extent = e as u32;
            }
            15 => version = protobuf::varint(v, "an MVT version that isn't a varint")?,
            _ => {}
        }
    }
    if !named {
        return Err(Refusal("an MVT layer without a name"));
    }
    if !(1..=2).contains(&version) {
        return Err(Refusal("an MVT layer of a version other than 1 or 2"));
    }
    Ok(layer)
}

/// Each (key, value) a feature's tags name, the first per key, checked
/// against the layer's lists. `seen` holds, per key, the last feature
/// (plus one) that named it.
fn each_tag<'a>(
    layer: &Layer<'a>,
    f: &FeatureFields,
    row: u32,
    seen: &mut [u32],
    mut each: impl FnMut(usize, Val<'a>),
) -> Result<(), Refusal> {
    let mut key: Option<u32> = None;
    each_u32(f.bytes, 2, |word| {
        match key.take() {
            None => key = Some(word),
            Some(k) => {
                let (k, v) = (k as usize, word as usize);
                if k >= layer.keys.len() || v >= layer.values.len() {
                    return Err(Refusal("an MVT tag past its layer's keys or values"));
                }
                if seen[k] != row + 1 {
                    seen[k] = row + 1;
                    each(k, layer.values[v]);
                }
            }
        }
        Ok(())
    })?;
    if key.is_some() {
        return Err(Refusal("an MVT feature with an odd number of tags"));
    }
    Ok(())
}

/// A property column while it's filled.
enum Fill {
    Boolean(Vec<bool>),
    Text { bytes: Vec<u8>, offsets: Vec<u32> },
    I64(Vec<i64>),
    U64(Vec<u64>),
    F64(Vec<f64>),
}

fn number(v: Val) -> f64 {
    match v {
        Val::F32(x) => f64::from(x),
        Val::F64(x) => x,
        Val::Int(x) => x as f64,
        Val::Uint(x) => x as f64,
        _ => 0.0,
    }
}

fn decode_layer(
    key: TileKey,
    bytes: &[u8],
    placement: &Placement,
    builder: &mut TileBuilder,
    budget: &mut Budget,
) -> Result<(), Refusal> {
    let layer = layer_fields(bytes, budget)?;
    let rows = layer.features.len() as u64;
    if rows == 0 {
        return Ok(());
    }
    let extent = i64::from(layer.extent);

    // The first pass: every feature checked, its tags' kinds and its
    // geometry counted, nothing allocated past the lists above.
    let mut kinds: Vec<Kinds> = budget.vec(
        layer.keys.len() as u64,
        MAX_KEYS,
        "an MVT layer past MAX_KEYS",
    )?;
    kinds.resize(layer.keys.len(), Kinds::default());
    let mut seen: Vec<u32> = budget.vec(
        layer.keys.len() as u64,
        MAX_KEYS,
        "an MVT layer past MAX_KEYS",
    )?;
    seen.resize(layer.keys.len(), 0);
    let mut counts = [Counts::default(); 3];
    let mut ids = false;
    for (row, bytes) in layer.features.iter().enumerate() {
        let f = feature(bytes)?;
        ids |= f.id.is_some();
        each_tag(&layer, &f, row as u32, &mut seen, |k, v| kinds[k].add(v))?;
        if f.kind == UNKNOWN {
            continue;
        }
        let c = &mut counts[(f.kind - 1) as usize];
        geometry(&f, extent, |event| {
            match event {
                Event::Part => c.parts += 1,
                Event::Vertex(..) => c.vertices += 1,
            }
            if c.vertices > MAX_ACCESSOR_COUNT || c.parts > MAX_ACCESSOR_COUNT {
                return Err(Refusal("an MVT layer past MAX_ACCESSOR_COUNT"));
            }
            Ok(())
        })?;
    }
    if counts.iter().all(|c| c.vertices == 0) {
        return Ok(()); // No geometry: nothing to draw or pick.
    }

    // The columns, each allocated once at its final size, charged first.
    let mut columns: Vec<(usize, Fill, Vec<bool>)> = Vec::new();
    for (k, kind) in kinds.iter().enumerate() {
        if !kind.used {
            continue;
        }
        let fill = match kind.column() {
            ColumnKind::Boolean => Fill::Boolean(zeroed(budget, rows)?),
            ColumnKind::I64 => Fill::I64(zeroed(budget, rows)?),
            ColumnKind::U64 => Fill::U64(zeroed(budget, rows)?),
            ColumnKind::F64 => Fill::F64(zeroed(budget, rows)?),
            ColumnKind::Text => {
                if kind.text_bytes > u64::from(u32::MAX) {
                    return Err(Refusal("an MVT column of text past 4 GiB"));
                }
                Fill::Text {
                    bytes: budget.vec(
                        kind.text_bytes,
                        u64::from(u32::MAX),
                        "an MVT column of text past 4 GiB",
                    )?,
                    offsets: budget.vec(
                        rows + 1,
                        MAX_FEATURES + 1,
                        "an MVT layer past MAX_FEATURES",
                    )?,
                }
            }
        };
        columns.push((k, fill, zeroed(budget, rows)?));
    }
    let mut column_of: Vec<u32> = budget.vec(
        layer.keys.len() as u64,
        MAX_KEYS,
        "an MVT layer past MAX_KEYS",
    )?;
    column_of.resize(layer.keys.len(), u32::MAX);
    for (c, (k, ..)) in columns.iter().enumerate() {
        column_of[*k] = c as u32;
    }
    let mut id_column: Option<(Vec<u64>, Vec<bool>)> = if ids {
        Some((zeroed(budget, rows)?, zeroed(budget, rows)?))
    } else {
        None
    };

    struct Geometry {
        positions: Vec<f32>,
        sources: Vec<f64>,
        ids: Vec<u32>,
        indices: Vec<u32>,
    }
    let mut geometries = Vec::with_capacity(3);
    for (c, &(_, _, restart)) in counts.iter().zip(&CLASSES) {
        let v = c.vertices;
        let index_count = if restart && v > 0 { v + c.parts - 1 } else { 0 };
        let what = "an MVT layer past MAX_ACCESSOR_COUNT";
        geometries.push(Geometry {
            positions: budget.vec(v * 3, 3 * MAX_ACCESSOR_COUNT, what)?,
            sources: budget.vec(v * 3, 3 * MAX_ACCESSOR_COUNT, what)?,
            ids: budget.vec(v, MAX_ACCESSOR_COUNT, what)?,
            indices: budget.vec(index_count, 2 * MAX_ACCESSOR_COUNT, what)?,
        });
    }

    // The second pass, over what the first checked.
    seen.fill(0);
    let frame = Frame::new(key, layer.extent);
    for (row, bytes) in layer.features.iter().enumerate() {
        let f = feature(bytes)?;
        if let (Some((values, present)), Some(id)) = (id_column.as_mut(), f.id) {
            values[row] = id;
            present[row] = true;
        }
        each_tag(&layer, &f, row as u32, &mut seen, |k, v| {
            let (_, fill, present) = &mut columns[column_of[k] as usize];
            present[row] = true;
            match fill {
                Fill::Boolean(out) => out[row] = matches!(v, Val::Bool(true)),
                Fill::I64(out) => {
                    out[row] = match v {
                        Val::Int(x) => x,
                        Val::Uint(x) => x as i64,
                        _ => 0,
                    }
                }
                Fill::U64(out) => {
                    out[row] = match v {
                        Val::Int(x) => x as u64,
                        Val::Uint(x) => x,
                        _ => 0,
                    }
                }
                Fill::F64(out) => out[row] = number(v),
                Fill::Text { bytes, offsets } => {
                    while offsets.len() <= row {
                        offsets.push(bytes.len() as u32);
                    }
                    // Within the length the first pass counted and charged.
                    write_text(v, &mut Append(bytes));
                }
            }
        })?;
        if f.kind == UNKNOWN {
            continue;
        }
        let g = &mut geometries[(f.kind - 1) as usize];
        let restart = f.kind != POINT;
        geometry(&f, extent, |event| {
            match event {
                Event::Part => {
                    if restart && !g.ids.is_empty() {
                        g.indices.push(u32::MAX);
                    }
                }
                Event::Vertex(px, py) => {
                    let source = frame.degrees(px, py);
                    let offset = placement.offset_degrees(source)?;
                    if restart {
                        g.indices.push(g.ids.len() as u32);
                    }
                    g.positions.extend_from_slice(&offset);
                    g.sources.extend_from_slice(&source);
                    g.ids.push(row as u32);
                }
            }
            Ok(())
        })?;
    }

    // The property table.
    let mut properties = Vec::with_capacity(columns.len());
    for (k, fill, present) in columns {
        let values = match fill {
            Fill::Boolean(v) => PropertyValues::Boolean(bitmap(&v)),
            Fill::I64(v) => PropertyValues::Scalar(Column::I64(v)),
            Fill::U64(v) => PropertyValues::Scalar(Column::U64(v)),
            Fill::F64(v) => PropertyValues::Scalar(Column::F64(v)),
            Fill::Text { bytes, mut offsets } => {
                while offsets.len() <= rows as usize {
                    offsets.push(bytes.len() as u32);
                }
                PropertyValues::String { bytes, offsets }
            }
        };
        properties.push(property(layer.keys[k], values, &present, budget)?);
    }
    let table = builder.property_table(layer.name, rows as u32, properties)?;
    if let Some((values, present)) = id_column {
        builder.source_ids(table, values, validity(&present, budget)?)?;
    }

    let mut primitives = Vec::with_capacity(3);
    for (g, &(_, mode, restart)) in geometries.into_iter().zip(&CLASSES) {
        if g.ids.is_empty() {
            continue;
        }
        let position = builder.accessor(Column::F32(g.positions), 3)?;
        let source = builder.accessor(Column::F64(g.sources), 3)?;
        let id = builder.accessor(Column::U32(g.ids), 1)?;
        let indices = if restart {
            Some(builder.accessor(Column::U32(g.indices), 1)?)
        } else {
            None
        };
        primitives.push(Primitive {
            mode,
            restart,
            indices,
            attributes: vec![
                (POSITION.to_owned(), position),
                (FEATURE_ID_0.to_owned(), id),
                (SOURCE_POSITION.to_owned(), source),
            ],
            feature_ids: vec![FeatureIdSet {
                feature_count: rows as u32,
                attribute: Some(id),
                property_table: Some(table),
                null_feature_id: None,
                label: None,
            }],
        });
    }
    builder.mesh(layer.name, primitives)
}

/// `rows` zeroed values, charged first.
fn zeroed<T: Default + Clone>(budget: &mut Budget, rows: u64) -> Result<Vec<T>, Refusal> {
    let mut v = budget.vec(rows, MAX_FEATURES, "an MVT layer past MAX_FEATURES")?;
    v.resize(rows as usize, T::default());
    Ok(v)
}

/// A validity bitmap for `present`, charged first; `None` when every row
/// has a value.
fn validity(present: &[bool], budget: &mut Budget) -> Result<Option<Vec<u8>>, Refusal> {
    if present.iter().all(|&p| p) {
        return Ok(None);
    }
    budget.charge(present.len().div_ceil(8) as u64)?;
    Ok(Some(bitmap(present)))
}

fn property(
    name: &str,
    values: PropertyValues,
    present: &[bool],
    budget: &mut Budget,
) -> Result<Property, Refusal> {
    Ok(Property {
        name: name.to_owned(),
        values,
        validity: validity(present, budget)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inverts_web_mercator_at_its_corners_and_center() {
        let [lon, lat, h] = mercator_degrees(0.0, 0.0);
        assert_eq!((lon, h), (-180.0, 0.0));
        assert!((lat - 85.051_128_779_806_59).abs() < 1e-12);
        assert_eq!(mercator_degrees(0.5, 0.5), [0.0, 0.0, 0.0]);
        let [_, south, _] = mercator_degrees(1.0, 1.0);
        assert!((south + 85.051_128_779_806_59).abs() < 1e-12);
        // Far outside the square, still finite and within 90 degrees.
        let [_, far, _] = mercator_degrees(0.0, -1e9);
        assert!(far.is_finite() && far <= 90.0);
    }
}
