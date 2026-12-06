//! A source written for the framework's tests: a small binary archive of
//! tiles on the geographic quadtree, read through every call a real reader
//! makes (a header, then a directory, by byte range; then each tile by byte
//! range) and decoded into every part of a decoded tile. No real data comes
//! in this format; it stands in for MVT, PMTiles and the rest until their
//! readers come, each after its crates' review (CS-1792).
//!
//! The archive, little-endian:
//!
//! ```text
//! header, 32 bytes at 0:   "CRTA", version u32 (1), tile count u32, reserved u32,
//!                          directory start u64, directory bytes u64 (32 per tile)
//! directory entry, 32:     level u32, x u32, y u32, reserved u32, start u64, length u64
//!                          (sorted by level, x, y; no key twice)
//! tile, at its entry:      layer count u32, then per layer:
//!   name (str), geometry u8 (1 points, 2 lines, 3 triangles),
//!   property count u32, per property: name (str), kind u8 (1 f64, 2 i64, 3 bool, 4 string),
//!   feature count u32, per feature:
//!     per property: present u8 (0 or 1), and when present its value
//!       (f64, i64, a u8 of 0 or 1, or a str);
//!     part count u32, per part: vertex count u32, then per vertex
//!       longitude, latitude (degrees) and height (meters) as f64
//! str: byte length u32, then UTF-8
//! ```
//!
//! A tile at level `l`, column `x` and row `y` (rows from the north) spans
//! 180 / 2^l degrees a side, from longitude −180 + x·w and latitude 90 − y·w,
//! with 2^(l+1) columns and 2^l rows. Its decoded tile's origin is its
//! center at height 0 on WGS84.
//!
//! Each layer decodes to one mesh with one primitive (points; line strips,
//! one per part, joined by primitive restart; or a triangle list), with
//! `POSITION`, `_FEATURE_ID_0` (the feature's number in its layer) and
//! `_SOURCE_POSITION` (the vertices as the archive gives them, EPSG:4979),
//! one feature ID set naming the layer's property table, and that table:
//! one row per feature, one property per archive property, with a validity
//! bitmap when some feature lacks a value.

use cesium_decoded_tile::{
    Budget, Column, DecodedTile, EPSG_4979, FEATURE_ID_0, FeatureIdSet, MAX_ACCESSOR_COUNT,
    MAX_FEATURES, MAX_NAME_BYTES, MAX_TABLE_ENTRIES, Mode, POSITION, Placement, Primitive,
    Property, PropertyValues, Refusal, SOURCE_POSITION, TileBuilder, bitmap,
};
use cesium_math::Ellipsoid;

use crate::{Cursor, MAX_STATE_BYTES, Need, Reader, Step, TileKey, TileStep};

/// The source kind's name.
pub const KIND: &str = "cesium-runtime:test-archive";
/// The archive's first four bytes.
pub const MAGIC: u32 = u32::from_le_bytes(*b"CRTA");
/// The archive format's version.
pub const VERSION: u32 = 1;
/// The header's size.
pub const HEADER_BYTES: u64 = 32;
/// A directory entry's size.
pub const ENTRY_BYTES: u64 = 32;
/// Tiles in one archive: 2^20, so its index stays under `MAX_STATE_BYTES`.
pub const MAX_TILES: u64 = 1 << 20;
/// The deepest level: 30, so a level's columns fit a u32.
pub const MAX_LEVEL: u32 = 30;
/// One tile's bytes in the archive: 256 MiB.
pub const MAX_TILE_SOURCE_BYTES: u64 = 1 << 28;
/// Layers in one tile.
pub const MAX_LAYERS: u64 = 1 << 10;
/// Properties in one layer.
pub const MAX_PROPERTIES: u64 = 1 << 10;

/// Geometry kinds.
pub const POINTS: u8 = 1;
pub const LINES: u8 = 2;
pub const TRIANGLES: u8 = 3;
/// Property kinds.
pub const F64: u8 = 1;
pub const I64: u8 = 2;
pub const BOOL: u8 = 3;
pub const STRING: u8 = 4;

/// The test archive's reader.
pub struct TestArchive;

/// A header, checked.
#[derive(Clone, Copy, Debug)]
struct Header {
    tiles: u32,
    directory_start: u64,
    directory_bytes: u64,
}

fn header(bytes: &[u8]) -> Result<Header, Refusal> {
    let mut c = Cursor::new(bytes);
    if bytes.len() as u64 != HEADER_BYTES || c.u32()? != MAGIC {
        return Err(Refusal("not a test archive"));
    }
    if c.u32()? != VERSION {
        return Err(Refusal("a test archive of another version"));
    }
    let tiles = c.u32()?;
    let _reserved = c.u32()?;
    let directory_start = c.u64()?;
    let directory_bytes = c.u64()?;
    if u64::from(tiles) > MAX_TILES {
        return Err(Refusal("a test archive past MAX_TILES"));
    }
    if directory_bytes != u64::from(tiles) * ENTRY_BYTES
        || directory_start.checked_add(directory_bytes).is_none()
    {
        return Err(Refusal(
            "a test archive's directory doesn't match its tile count",
        ));
    }
    Ok(Header {
        tiles,
        directory_start,
        directory_bytes,
    })
}

/// A directory entry, checked: a key the quadtree has, and a range that
/// doesn't overflow.
#[derive(Clone, Copy, Debug)]
struct Entry {
    key: TileKey,
    start: u64,
    length: u64,
}

fn entry(c: &mut Cursor) -> Result<Entry, Refusal> {
    let key = TileKey {
        level: c.u32()?,
        x: c.u32()?,
        y: c.u32()?,
    };
    let _reserved = c.u32()?;
    let start = c.u64()?;
    let length = c.u64()?;
    if !in_tree(key) {
        return Err(Refusal("a tile key outside the geographic quadtree"));
    }
    if length > MAX_TILE_SOURCE_BYTES || start.checked_add(length).is_none() {
        return Err(Refusal("a tile past MAX_TILE_SOURCE_BYTES"));
    }
    Ok(Entry { key, start, length })
}

fn in_tree(key: TileKey) -> bool {
    key.level <= MAX_LEVEL
        && u64::from(key.x) < 2u64 << key.level
        && u64::from(key.y) < 1u64 << key.level
}

/// The index: the tile count, then the directory's entries as they are.
fn index_entries(index: &[u8]) -> Result<(u32, &[u8]), Refusal> {
    let mut c = Cursor::new(index);
    let tiles = c.count(
        ENTRY_BYTES as usize,
        MAX_TILES,
        "a test archive past MAX_TILES",
    )?;
    if c.left() as u64 != u64::from(tiles) * ENTRY_BYTES {
        return Err(Refusal("a test archive's index that doesn't hold"));
    }
    Ok((tiles, c.take(c.left())?))
}

/// The entry for `key`, by binary search over the index. Its sort was
/// checked when the index was made; the index came back through the host,
/// so the entry found is checked again here.
fn find(index: &[u8], key: TileKey) -> Result<Entry, Refusal> {
    let (tiles, entries) = index_entries(index)?;
    let (mut lo, mut hi) = (0usize, tiles as usize);
    while lo < hi {
        let mid = lo + (hi - lo) / 2;
        let at = mid * ENTRY_BYTES as usize;
        let found = entry(&mut Cursor::new(&entries[at..at + ENTRY_BYTES as usize]))?;
        match found.key.cmp(&key) {
            std::cmp::Ordering::Equal => return Ok(found),
            std::cmp::Ordering::Less => lo = mid + 1,
            std::cmp::Ordering::Greater => hi = mid,
        }
    }
    Err(Refusal("a tile the source doesn't have"))
}

impl Reader for TestArchive {
    fn open(&self, options: &[u8], _budget: &mut Budget) -> Result<Step, Refusal> {
        if !options.is_empty() {
            return Err(Refusal("the test archive takes no options"));
        }
        Ok(Step::Needs {
            state: Vec::new(),
            needs: vec![Need::Range {
                resource: 0,
                start: 0,
                length: HEADER_BYTES,
            }],
        })
    }

    fn feed(
        &self,
        state: &[u8],
        need: u32,
        bytes: &[u8],
        budget: &mut Budget,
    ) -> Result<Step, Refusal> {
        if need != 0 {
            return Err(Refusal("bytes for a need the step didn't list"));
        }
        if state.is_empty() {
            // The header.
            let h = header(bytes)?;
            if h.tiles == 0 {
                return Ok(Step::Ready {
                    index: 0u32.to_le_bytes().to_vec(),
                });
            }
            let mut state =
                budget.vec::<u8>(HEADER_BYTES, HEADER_BYTES, "a state past its size")?;
            state.extend_from_slice(bytes);
            return Ok(Step::Needs {
                state,
                needs: vec![Need::Range {
                    resource: 0,
                    start: h.directory_start,
                    length: h.directory_bytes,
                }],
            });
        }
        // The directory, after the header held in the state.
        let h = header(state)?;
        if bytes.len() as u64 != h.directory_bytes {
            return Err(Refusal("a test archive's directory of the wrong size"));
        }
        let mut c = Cursor::new(bytes);
        let mut last: Option<TileKey> = None;
        for _ in 0..h.tiles {
            let e = entry(&mut c)?;
            if last.is_some_and(|k| k >= e.key) {
                return Err(Refusal("a test archive's directory out of order"));
            }
            last = Some(e.key);
        }
        let size = 4 + h.directory_bytes;
        let mut index = budget.vec::<u8>(size, MAX_STATE_BYTES, "an index past MAX_STATE_BYTES")?;
        index.extend_from_slice(&h.tiles.to_le_bytes());
        index.extend_from_slice(bytes);
        Ok(Step::Ready { index })
    }

    fn tile(&self, index: &[u8], key: TileKey, _budget: &mut Budget) -> Result<TileStep, Refusal> {
        let e = find(index, key)?;
        Ok(TileStep::Tile(vec![Need::Range {
            resource: 0,
            start: e.start,
            length: e.length,
        }]))
    }

    fn decode(
        &self,
        index: &[u8],
        key: TileKey,
        parts: &[&[u8]],
        budget: &mut Budget,
    ) -> Result<DecodedTile, Refusal> {
        let e = find(index, key)?;
        let [bytes] = parts else {
            return Err(Refusal("a tile's bytes don't match its needs"));
        };
        if bytes.len() as u64 != e.length {
            return Err(Refusal("a tile's bytes don't match its needs"));
        }
        decode_tile(key, bytes, budget)
    }
}

/// The center of tile `key`, in degrees, at height 0.
fn center(key: TileKey) -> [f64; 3] {
    let w = 180.0 / f64::from(1u32 << key.level);
    [
        -180.0 + (f64::from(key.x) + 0.5) * w,
        90.0 - (f64::from(key.y) + 0.5) * w,
        0.0,
    ]
}

/// A layer's shape, from a first pass over its bytes that allocates nothing.
struct Shape<'a> {
    name: &'a str,
    geometry: u8,
    properties: Vec<(&'a str, u8)>,
    features: u32,
    vertices: u64,
    parts: u64,
    /// Per property, the UTF-8 bytes of its string values (0 for others).
    text_bytes: Vec<u64>,
}

fn text<'a>(c: &mut Cursor<'a>, limit: u64, what: &'static str) -> Result<&'a str, Refusal> {
    let length = c.u32()?;
    if u64::from(length) > limit {
        return Err(Refusal(what));
    }
    std::str::from_utf8(c.take(length as usize)?).map_err(|_| Refusal("text that isn't UTF-8"))
}

/// The first pass: every count checked, nothing allocated but the
/// property list, whose count is checked and charged first.
fn scan<'a>(c: &mut Cursor<'a>, budget: &mut Budget) -> Result<Shape<'a>, Refusal> {
    let name = text(c, MAX_NAME_BYTES, "a name past MAX_NAME_BYTES")?;
    let geometry = c.u8()?;
    if !(POINTS..=TRIANGLES).contains(&geometry) {
        return Err(Refusal("a geometry kind the test archive doesn't have"));
    }
    let count = c.count(5, MAX_PROPERTIES, "a layer past MAX_PROPERTIES")?;
    let mut properties = budget.vec(
        u64::from(count),
        MAX_PROPERTIES,
        "a layer past MAX_PROPERTIES",
    )?;
    for _ in 0..count {
        let name = text(c, MAX_NAME_BYTES, "a name past MAX_NAME_BYTES")?;
        let kind = c.u8()?;
        if !(F64..=STRING).contains(&kind) {
            return Err(Refusal("a property kind the test archive doesn't have"));
        }
        properties.push((name, kind));
    }
    let features = c.count(4, MAX_FEATURES, "a layer past MAX_FEATURES")?;
    let mut text_bytes = budget.vec(
        u64::from(count),
        MAX_PROPERTIES,
        "a layer past MAX_PROPERTIES",
    )?;
    text_bytes.resize(count as usize, 0u64);
    let (mut vertices, mut parts) = (0u64, 0u64);
    for _ in 0..features {
        for (p, &(_, kind)) in properties.iter().enumerate() {
            match c.u8()? {
                0 => continue,
                1 => {}
                _ => return Err(Refusal("a presence byte that isn't 0 or 1")),
            }
            match kind {
                F64 | I64 => {
                    c.take(8)?;
                }
                BOOL => {
                    if c.u8()? > 1 {
                        return Err(Refusal("a boolean that isn't 0 or 1"));
                    }
                }
                _ => {
                    text_bytes[p] += text(c, u64::from(u32::MAX), "text past 4 GiB")?.len() as u64;
                    if text_bytes[p] > u64::from(u32::MAX) {
                        return Err(Refusal("a string property past 4 GiB"));
                    }
                }
            }
        }
        let count = c.count(
            4,
            MAX_ACCESSOR_COUNT,
            "a feature past MAX_ACCESSOR_COUNT parts",
        )?;
        for _ in 0..count {
            let n = c.count(
                24,
                MAX_ACCESSOR_COUNT,
                "a part past MAX_ACCESSOR_COUNT vertices",
            )?;
            match geometry {
                LINES if n < 2 => return Err(Refusal("a line part of fewer than two vertices")),
                TRIANGLES if n % 3 != 0 => {
                    return Err(Refusal("a triangle part that isn't whole triangles"));
                }
                _ => {}
            }
            c.take(n as usize * 24)?;
            vertices += u64::from(n);
            parts += 1;
        }
        if vertices > MAX_ACCESSOR_COUNT || parts > MAX_ACCESSOR_COUNT {
            return Err(Refusal("a layer past MAX_ACCESSOR_COUNT"));
        }
    }
    Ok(Shape {
        name,
        geometry,
        properties,
        features,
        vertices,
        parts,
        text_bytes,
    })
}

/// One property's column, filled in the second pass.
enum Values {
    F64(Vec<f64>),
    I64(Vec<i64>),
    Bool(Vec<bool>),
    Text(Vec<u8>, Vec<u32>),
}

fn decode_tile(key: TileKey, bytes: &[u8], budget: &mut Budget) -> Result<DecodedTile, Refusal> {
    let placement = Placement::at_degrees(Ellipsoid::WGS84, center(key))?;
    let mut builder = TileBuilder::new(placement.origin())?;
    builder.source_crs(EPSG_4979);
    let mut c = Cursor::new(bytes);
    let layers = c.count(13, MAX_LAYERS, "a tile past MAX_LAYERS")?;
    if u64::from(layers) > MAX_TABLE_ENTRIES {
        return Err(Refusal("a tile past MAX_LAYERS"));
    }
    for _ in 0..layers {
        let start = c;
        let shape = scan(&mut c, budget)?;
        let mut again = start;
        layer(&mut again, &shape, &placement, &mut builder, budget)?;
    }
    if c.left() != 0 {
        return Err(Refusal("a tile with bytes past its layers"));
    }
    builder.finish(budget)
}

/// The second pass over a layer's bytes, which the first pass checked:
/// each column is allocated once, at the size the first pass counted,
/// with its bytes charged first.
fn layer(
    c: &mut Cursor,
    shape: &Shape,
    placement: &Placement,
    builder: &mut TileBuilder,
    budget: &mut Budget,
) -> Result<(), Refusal> {
    // Past the name, geometry and property list, which `scan` read.
    text(c, MAX_NAME_BYTES, "a name past MAX_NAME_BYTES")?;
    c.u8()?;
    c.u32()?;
    for _ in &shape.properties {
        text(c, MAX_NAME_BYTES, "a name past MAX_NAME_BYTES")?;
        c.u8()?;
    }
    c.u32()?;

    let rows = u64::from(shape.features);
    let mut columns = Vec::with_capacity(shape.properties.len());
    let mut present: Vec<Vec<bool>> = Vec::with_capacity(shape.properties.len());
    for (p, &(_, kind)) in shape.properties.iter().enumerate() {
        columns.push(match kind {
            F64 => Values::F64(budget.vec(rows, MAX_FEATURES, "a layer past MAX_FEATURES")?),
            I64 => Values::I64(budget.vec(rows, MAX_FEATURES, "a layer past MAX_FEATURES")?),
            BOOL => Values::Bool(budget.vec(rows, MAX_FEATURES, "a layer past MAX_FEATURES")?),
            _ => {
                let mut offsets: Vec<u32> =
                    budget.vec(rows + 1, MAX_FEATURES + 1, "a layer past MAX_FEATURES")?;
                offsets.push(0);
                let bytes =
                    budget.vec(shape.text_bytes[p], u64::from(u32::MAX), "text past 4 GiB")?;
                Values::Text(bytes, offsets)
            }
        });
        present.push(budget.vec(rows, MAX_FEATURES, "a layer past MAX_FEATURES")?);
    }

    let v = shape.vertices;
    let mut positions: Vec<f32> = budget.vec(
        v * 3,
        3 * MAX_ACCESSOR_COUNT,
        "a layer past MAX_ACCESSOR_COUNT",
    )?;
    let mut sources: Vec<f64> = budget.vec(
        v * 3,
        3 * MAX_ACCESSOR_COUNT,
        "a layer past MAX_ACCESSOR_COUNT",
    )?;
    let mut ids: Vec<u32> = budget.vec(v, MAX_ACCESSOR_COUNT, "a layer past MAX_ACCESSOR_COUNT")?;
    let lines = shape.geometry == LINES;
    let index_count = if lines {
        v + shape.parts.saturating_sub(1)
    } else {
        0
    };
    let mut indices: Vec<u32> = budget.vec(
        index_count,
        2 * MAX_ACCESSOR_COUNT,
        "a layer past MAX_ACCESSOR_COUNT",
    )?;

    for feature in 0..shape.features {
        for (p, column) in columns.iter_mut().enumerate() {
            let has = c.u8()? == 1;
            present[p].push(has);
            match column {
                Values::F64(values) => values.push(if has { c.f64()? } else { 0.0 }),
                Values::I64(values) => values.push(if has { c.i64()? } else { 0 }),
                Values::Bool(values) => values.push(has && c.u8()? == 1),
                Values::Text(bytes, offsets) => {
                    if has {
                        bytes.extend_from_slice(
                            text(c, u64::from(u32::MAX), "text past 4 GiB")?.as_bytes(),
                        );
                    }
                    offsets.push(bytes.len() as u32);
                }
            }
        }
        let count = c.u32()?;
        for _ in 0..count {
            let n = c.u32()?;
            if lines && !ids.is_empty() {
                indices.push(u32::MAX);
            }
            for _ in 0..n {
                let source = [c.f64()?, c.f64()?, c.f64()?];
                let offset = placement.offset_degrees(source)?;
                if lines {
                    indices.push(ids.len() as u32);
                }
                positions.extend_from_slice(&offset);
                sources.extend_from_slice(&source);
                ids.push(feature);
            }
        }
    }

    let mut properties = Vec::with_capacity(columns.len());
    for ((column, has), &(name, _)) in columns.into_iter().zip(&present).zip(&shape.properties) {
        let values = match column {
            Values::F64(values) => PropertyValues::Scalar(Column::F64(values)),
            Values::I64(values) => PropertyValues::Scalar(Column::I64(values)),
            Values::Bool(values) => PropertyValues::Boolean(bitmap(&values)),
            Values::Text(bytes, offsets) => PropertyValues::String { bytes, offsets },
        };
        let validity = if has.iter().all(|&h| h) {
            None
        } else {
            Some(bitmap(has))
        };
        properties.push(Property {
            name: name.to_owned(),
            values,
            validity,
        });
    }
    let table = builder.property_table(shape.name, shape.features, properties)?;
    let position = builder.accessor(Column::F32(positions), 3)?;
    let source = builder.accessor(Column::F64(sources), 3)?;
    let id = builder.accessor(Column::U32(ids), 1)?;
    let indices = if lines {
        Some(builder.accessor(Column::U32(indices), 1)?)
    } else {
        None
    };
    let mode = match shape.geometry {
        POINTS => Mode::Points,
        LINES => Mode::LineStrip,
        _ => Mode::Triangles,
    };
    builder.mesh(
        shape.name,
        vec![Primitive {
            mode,
            restart: lines,
            indices,
            attributes: vec![
                (POSITION.to_owned(), position),
                (FEATURE_ID_0.to_owned(), id),
                (SOURCE_POSITION.to_owned(), source),
            ],
            feature_ids: vec![FeatureIdSet {
                feature_count: shape.features,
                attribute: Some(id),
                property_table: Some(table),
                null_feature_id: None,
                label: None,
            }],
        }],
    )
}
