//! CS-1794's throwaway reader: an MVT tile or a GeoJSON file into a decoded
//! tile (CS-1787) that a viewer reads in place from WebAssembly memory, and a
//! minimal glb writer over the same buffers, for the glb round trip.
//!
//! The decoded tile, glTF-shaped:
//!
//! - a float64 origin;
//! - per source layer, a property table: one column per property, float64
//!   values (NaN where a feature has none) or UTF-8 strings with UINT32
//!   offsets (empty where a feature has none);
//! - per layer, up to three primitives, in this order: points (glTF mode 0),
//!   lines as a segment list (mode 1) and triangles (mode 4). Each holds
//!   float32 positions relative to the origin, UINT32 indices (none for
//!   points) and a UINT32 feature ID per vertex, into its layer's table.
//!
//! A directory of 32-bit words describes it (`tile_directory`): byte offsets
//! into the module's memory and counts, laid out in `Tile::directory`. The
//! TypeScript side (`../decoded.ts`) reads it into typed-array views.
//!
//! Positions: an MVT tile's are Web Mercator meters from the tile's center;
//! a GeoJSON file's are degrees of longitude and latitude from (0, 0), since
//! the file is read as one tile here. Polygons are triangulated on the
//! source's own coordinates (tile units, degrees).
//!
//! This is a spike's reader. It trusts its inputs more than a shipped one
//! may: geozero's MVT reader indexes its command stream without bounds
//! checks and panics (a trap, with `panic = "abort"`) on some malformed
//! tiles; CS-1794's report records that.

use std::alloc::{Layout, alloc, dealloc};
use std::cell::RefCell;
use std::collections::HashMap;

use geozero::GeomProcessor;
use geozero::mvt::{Message, Tile as MvtTile, tile::Value as MvtValue};

/// glTF primitive modes.
const MODE_POINTS: u32 = 0;
const MODE_LINES: u32 = 1;
const MODE_TRIANGLES: u32 = 4;

/// Column kinds in the directory.
const KIND_F64: u32 = 0;
const KIND_STRING: u32 = 1;

/// The directory's layout version.
const DIRECTORY_VERSION: u32 = 1;

/// Web Mercator's circumference, meters (EPSG:3857 on WGS 84's semi-major axis).
const MERCATOR_WORLD: f64 = 2.0 * std::f64::consts::PI * 6_378_137.0;

enum ColumnData {
    F64(Vec<f64>),
    Str { offsets: Vec<u32>, bytes: Vec<u8> },
}

struct Column {
    name: String,
    data: ColumnData,
}

struct Layer {
    name: String,
    feature_count: u32,
    columns: Vec<Column>,
}

#[derive(Default)]
struct Primitive {
    mode: u32,
    layer: u32,
    /// xyz per vertex.
    positions: Vec<f32>,
    indices: Vec<u32>,
    feature_ids: Vec<u32>,
}

/// A decoded tile, kept alive in the module's memory until `tile_drop`.
pub struct Tile {
    /// On the heap, as every buffer the directory names is: the tile moves
    /// into its box after the directory is built.
    origin: Vec<f64>,
    layers: Vec<Layer>,
    primitives: Vec<Primitive>,
    directory: Vec<u32>,
    glb: Vec<u8>,
}

/// Where a source's coordinates go: positions are `(x - cx) * sx`,
/// `(y - cy) * sy`, 0, as float32.
#[derive(Clone, Copy)]
struct Placement {
    cx: f64,
    cy: f64,
    sx: f64,
    sy: f64,
}

/// One layer's three primitives while they are built.
struct LayerGeometry {
    points: Primitive,
    lines: Primitive,
    triangles: Primitive,
    placement: Placement,
    earcut: earcut::Earcut<f64>,
    triangles_out: Vec<u32>,
    flat: Vec<[f64; 2]>,
    holes: Vec<u32>,
}

impl LayerGeometry {
    fn new(layer: u32, placement: Placement) -> Self {
        let primitive = |mode| Primitive {
            mode,
            layer,
            ..Default::default()
        };
        LayerGeometry {
            points: primitive(MODE_POINTS),
            lines: primitive(MODE_LINES),
            triangles: primitive(MODE_TRIANGLES),
            placement,
            earcut: earcut::Earcut::new(),
            triangles_out: Vec::new(),
            flat: Vec::new(),
            holes: Vec::new(),
        }
    }

    fn push_vertex(placement: Placement, primitive: &mut Primitive, feature: u32, x: f64, y: f64) {
        primitive
            .positions
            .push(((x - placement.cx) * placement.sx) as f32);
        primitive
            .positions
            .push(((y - placement.cy) * placement.sy) as f32);
        primitive.positions.push(0.0);
        primitive.feature_ids.push(feature);
    }

    fn add_point(&mut self, feature: u32, p: [f64; 2]) {
        Self::push_vertex(self.placement, &mut self.points, feature, p[0], p[1]);
    }

    fn add_line(&mut self, feature: u32, line: &[[f64; 2]]) {
        let first = (self.lines.positions.len() / 3) as u32;
        for p in line {
            Self::push_vertex(self.placement, &mut self.lines, feature, p[0], p[1]);
        }
        for i in 1..line.len() as u32 {
            self.lines.indices.push(first + i - 1);
            self.lines.indices.push(first + i);
        }
    }

    /// A polygon's rings, outer first: each ring without its closing
    /// point, its vertices appended, and earcut's triangles over them.
    fn add_polygon(&mut self, feature: u32, rings: &[Vec<[f64; 2]>]) {
        self.flat.clear();
        self.holes.clear();
        for (r, ring) in rings.iter().enumerate() {
            let ring = open_ring(ring);
            if r > 0 {
                self.holes.push(self.flat.len() as u32);
            }
            self.flat.extend_from_slice(ring);
        }
        let first = (self.triangles.positions.len() / 3) as u32;
        for p in &self.flat {
            Self::push_vertex(self.placement, &mut self.triangles, feature, p[0], p[1]);
        }
        self.earcut
            .earcut_slice(&self.flat, &self.holes, &mut self.triangles_out);
        self.triangles
            .indices
            .extend(self.triangles_out.iter().map(|&i| first + i));
    }

    fn into_primitives(self, out: &mut Vec<Primitive>) {
        for primitive in [self.points, self.lines, self.triangles] {
            if !primitive.positions.is_empty() {
                out.push(primitive);
            }
        }
    }
}

/// A ring without its closing point (the first repeated at the end).
fn open_ring(ring: &[[f64; 2]]) -> &[[f64; 2]] {
    if ring.len() > 1 && ring[0] == ring[ring.len() - 1] {
        &ring[..ring.len() - 1]
    } else {
        ring
    }
}

/// One feature's geometry as geozero reads it, kept until the feature reads
/// cleanly, so a malformed feature adds nothing.
#[derive(Default)]
struct FeatureGeometry {
    points: Vec<[f64; 2]>,
    lines: Vec<Vec<[f64; 2]>>,
    polygons: Vec<Vec<Vec<[f64; 2]>>>,
    in_polygon: bool,
    in_line: bool,
}

impl GeomProcessor for FeatureGeometry {
    fn xy(&mut self, x: f64, y: f64, _idx: usize) -> geozero::error::Result<()> {
        if self.in_polygon {
            if let Some(ring) = self.polygons.last_mut().and_then(|p| p.last_mut()) {
                ring.push([x, y]);
            }
        } else if self.in_line {
            if let Some(line) = self.lines.last_mut() {
                line.push([x, y]);
            }
        } else {
            self.points.push([x, y]);
        }
        Ok(())
    }
    fn linestring_begin(&mut self, _tagged: bool, size: usize, _idx: usize) -> geozero::error::Result<()> {
        if self.in_polygon {
            if let Some(polygon) = self.polygons.last_mut() {
                polygon.push(Vec::with_capacity(size));
            }
        } else {
            self.in_line = true;
            self.lines.push(Vec::with_capacity(size));
        }
        Ok(())
    }
    fn linestring_end(&mut self, _tagged: bool, _idx: usize) -> geozero::error::Result<()> {
        if !self.in_polygon {
            self.in_line = false;
        }
        Ok(())
    }
    fn polygon_begin(&mut self, _tagged: bool, size: usize, _idx: usize) -> geozero::error::Result<()> {
        self.in_polygon = true;
        self.polygons.push(Vec::with_capacity(size));
        Ok(())
    }
    fn polygon_end(&mut self, _tagged: bool, _idx: usize) -> geozero::error::Result<()> {
        self.in_polygon = false;
        Ok(())
    }
}

impl FeatureGeometry {
    fn commit(&self, geometry: &mut LayerGeometry, feature: u32) {
        for &p in &self.points {
            geometry.add_point(feature, p);
        }
        for line in &self.lines {
            geometry.add_line(feature, line);
        }
        for polygon in &self.polygons {
            geometry.add_polygon(feature, polygon);
        }
    }
}

/// A property value while a layer's columns are built.
enum Cell<'a> {
    Number(f64),
    Text(&'a str),
}

/// Columns from each feature's cells: a column is float64 when every value
/// it holds is a number (booleans as 0 and 1), else a string column, with
/// numbers written as text. Where a feature gives a key twice, the last
/// value wins, as in an object.
fn build_columns(names: Vec<String>, rows: &[Vec<(usize, Cell)>], numeric: &[bool]) -> Vec<Column> {
    let count = rows.len();
    let mut numbers: Vec<Option<Vec<f64>>> = numeric
        .iter()
        .map(|&n| n.then(|| vec![f64::NAN; count]))
        .collect();
    let mut texts: Vec<Option<Vec<Option<&Cell>>>> = numeric
        .iter()
        .map(|&n| (!n).then(|| vec![None; count]))
        .collect();
    for (f, row) in rows.iter().enumerate() {
        for (k, cell) in row {
            if let Some(values) = numbers[*k].as_mut() {
                if let Cell::Number(v) = cell {
                    values[f] = *v;
                }
            } else if let Some(cells) = texts[*k].as_mut() {
                cells[f] = Some(cell);
            }
        }
    }
    names
        .into_iter()
        .enumerate()
        .map(|(k, name)| {
            let data = if let Some(values) = numbers[k].take() {
                ColumnData::F64(values)
            } else {
                let cells = texts[k].take().unwrap_or_default();
                let mut offsets = Vec::with_capacity(count + 1);
                let mut bytes = Vec::new();
                offsets.push(0u32);
                for cell in cells {
                    match cell {
                        Some(Cell::Text(s)) => bytes.extend_from_slice(s.as_bytes()),
                        Some(Cell::Number(v)) => bytes.extend_from_slice(format_number(*v).as_bytes()),
                        None => {}
                    }
                    offsets.push(bytes.len() as u32);
                }
                ColumnData::Str { offsets, bytes }
            };
            Column { name, data }
        })
        .collect()
}

/// A number as JavaScript's `String(n)` writes it, for the values this
/// spike's inputs hold (integers and decimals below 10^21).
fn format_number(v: f64) -> String {
    if v.is_nan() {
        return "NaN".into();
    }
    format!("{v}")
}

/// An MVT tile at z/x/y into a decoded tile.
fn decode_mvt(bytes: &[u8], z: u32, x: u32, y: u32) -> Result<Tile, String> {
    let tile = MvtTile::decode(bytes).map_err(|e| format!("MVT protobuf: {e}"))?;
    let tile_size = MERCATOR_WORLD / f64::from(1u32 << z.min(30));
    let origin = [
        -MERCATOR_WORLD / 2.0 + (f64::from(x) + 0.5) * tile_size,
        MERCATOR_WORLD / 2.0 - (f64::from(y) + 0.5) * tile_size,
        0.0,
    ];
    let mut layers = Vec::with_capacity(tile.layers.len());
    let mut primitives = Vec::new();
    for (l, layer) in tile.layers.iter().enumerate() {
        let extent = f64::from(layer.extent.unwrap_or(4096));
        let unit = tile_size / extent;
        let half = extent / 2.0;
        let placement = Placement {
            cx: half,
            cy: half,
            sx: unit,
            sy: -unit,
        };
        let mut geometry = LayerGeometry::new(l as u32, placement);
        // A key's column is numeric unless a feature gives it a string.
        let mut numeric = vec![true; layer.keys.len()];
        let mut rows: Vec<Vec<(usize, Cell)>> = Vec::with_capacity(layer.features.len());
        for (f, feature) in layer.features.iter().enumerate() {
            let mut row = Vec::with_capacity(feature.tags.len() / 2);
            for pair in feature.tags.chunks_exact(2) {
                let (Some(_), Some(value)) = (
                    layer.keys.get(pair[0] as usize),
                    layer.values.get(pair[1] as usize),
                ) else {
                    continue;
                };
                let k = pair[0] as usize;
                let cell = mvt_cell(value);
                if let Some(cell) = cell {
                    if matches!(cell, Cell::Text(_)) {
                        numeric[k] = false;
                    }
                    row.push((k, cell));
                }
            }
            rows.push(row);
            let mut read = FeatureGeometry::default();
            if geozero::mvt::process_geom(feature, &mut read).is_ok() {
                read.commit(&mut geometry, f as u32);
            }
        }
        let columns = build_columns(layer.keys.clone(), &rows, &numeric);
        layers.push(Layer {
            name: layer.name.clone(),
            feature_count: layer.features.len() as u32,
            columns,
        });
        geometry.into_primitives(&mut primitives);
    }
    Ok(Tile::new(origin, layers, primitives))
}

fn mvt_cell(value: &MvtValue) -> Option<Cell<'_>> {
    if let Some(s) = &value.string_value {
        Some(Cell::Text(s.as_str()))
    } else if let Some(v) = value.float_value {
        Some(Cell::Number(f64::from(v)))
    } else if let Some(v) = value.double_value {
        Some(Cell::Number(v))
    } else if let Some(v) = value.int_value {
        Some(Cell::Number(v as f64))
    } else if let Some(v) = value.uint_value {
        Some(Cell::Number(v as f64))
    } else if let Some(v) = value.sint_value {
        Some(Cell::Number(v as f64))
    } else {
        value.bool_value.map(|v| Cell::Number(if v { 1.0 } else { 0.0 }))
    }
}

/// A GeoJSON file into a decoded tile with one layer, "features".
fn decode_geojson(bytes: &[u8]) -> Result<Tile, String> {
    let parsed: geojson::GeoJson =
        serde_json::from_slice(bytes).map_err(|e| format!("GeoJSON: {e}"))?;
    let features = match parsed {
        geojson::GeoJson::FeatureCollection(c) => c.features,
        geojson::GeoJson::Feature(f) => vec![f],
        geojson::GeoJson::Geometry(g) => vec![geojson::Feature {
            geometry: Some(g),
            ..Default::default()
        }],
    };
    let placement = Placement {
        cx: 0.0,
        cy: 0.0,
        sx: 1.0,
        sy: 1.0,
    };
    let mut geometry = LayerGeometry::new(0, placement);
    // Columns in name order (serde_json's objects are sorted maps).
    let mut names: Vec<String> = Vec::new();
    let mut index: HashMap<&str, usize> = HashMap::new();
    for feature in &features {
        if let Some(properties) = &feature.properties {
            for key in properties.keys() {
                if !index.contains_key(key.as_str()) {
                    index.insert(key.as_str(), names.len());
                    names.push(key.clone());
                }
            }
        }
    }
    let mut order: Vec<usize> = (0..names.len()).collect();
    order.sort_by(|&a, &b| names[a].cmp(&names[b]));
    let mut rank = vec![0usize; names.len()];
    for (r, &k) in order.iter().enumerate() {
        rank[k] = r;
    }
    let mut numeric = vec![true; names.len()];
    let mut rows: Vec<Vec<(usize, Cell)>> = Vec::with_capacity(features.len());
    for (f, feature) in features.iter().enumerate() {
        let mut row = Vec::new();
        if let Some(properties) = &feature.properties {
            for (key, value) in properties {
                let k = rank[index[key.as_str()]];
                let cell = match value {
                    serde_json::Value::String(s) => Some(Cell::Text(s.as_str())),
                    serde_json::Value::Number(n) => n.as_f64().map(Cell::Number),
                    serde_json::Value::Bool(b) => Some(Cell::Number(if *b { 1.0 } else { 0.0 })),
                    // null, objects and arrays: no value.
                    _ => None,
                };
                if let Some(cell) = cell {
                    if matches!(cell, Cell::Text(_)) {
                        numeric[k] = false;
                    }
                    row.push((k, cell));
                }
            }
        }
        rows.push(row);
        if let Some(g) = &feature.geometry {
            add_geojson_geometry(&mut geometry, f as u32, &g.value);
        }
    }
    let mut sorted = names.clone();
    sorted.sort();
    let columns = build_columns(sorted, &rows, &numeric);
    let mut primitives = Vec::new();
    geometry.into_primitives(&mut primitives);
    let layers = vec![Layer {
        name: "features".into(),
        feature_count: features.len() as u32,
        columns,
    }];
    Ok(Tile::new([0.0, 0.0, 0.0], layers, primitives))
}

fn xy(p: &geojson::Position) -> [f64; 2] {
    let s = p.as_slice();
    [
        s.first().copied().unwrap_or(f64::NAN),
        s.get(1).copied().unwrap_or(f64::NAN),
    ]
}

fn add_geojson_geometry(geometry: &mut LayerGeometry, feature: u32, value: &geojson::GeometryValue) {
    use geojson::GeometryValue as G;
    let ring = |r: &Vec<geojson::Position>| r.iter().map(xy).collect::<Vec<_>>();
    match value {
        G::Point { coordinates } => geometry.add_point(feature, xy(coordinates)),
        G::MultiPoint { coordinates } => {
            for p in coordinates {
                geometry.add_point(feature, xy(p));
            }
        }
        G::LineString { coordinates } => geometry.add_line(feature, &ring(coordinates)),
        G::MultiLineString { coordinates } => {
            for line in coordinates {
                geometry.add_line(feature, &ring(line));
            }
        }
        G::Polygon { coordinates } => {
            let rings: Vec<_> = coordinates.iter().map(ring).collect();
            geometry.add_polygon(feature, &rings);
        }
        G::MultiPolygon { coordinates } => {
            for polygon in coordinates {
                let rings: Vec<_> = polygon.iter().map(ring).collect();
                geometry.add_polygon(feature, &rings);
            }
        }
        G::GeometryCollection { geometries } => {
            for g in geometries {
                add_geojson_geometry(geometry, feature, &g.value);
            }
        }
    }
}

/// A pointer into the module's memory as a directory word (wasm32: 32 bits).
fn word<T>(slice: &[T]) -> u32 {
    slice.as_ptr() as usize as u32
}

impl Tile {
    fn new(origin: [f64; 3], layers: Vec<Layer>, primitives: Vec<Primitive>) -> Tile {
        let mut tile = Tile {
            origin: origin.to_vec(),
            layers,
            primitives,
            directory: Vec::new(),
            glb: Vec::new(),
        };
        tile.directory = tile.build_directory();
        tile
    }

    /// The directory, as `../decoded.ts` reads it:
    ///
    /// ```text
    /// version, layerCount, primitiveCount, originPtr (3 float64)
    /// per layer:     namePtr, nameBytes, featureCount, columnCount,
    ///                per column: namePtr, nameBytes, kind, a, b, c
    ///                  (float64: a = valuesPtr; string: a = offsetsPtr, b = bytesPtr, c = byteCount)
    /// per primitive: mode, layer, vertexCount, positionsPtr, indexCount, indicesPtr, featureIdsPtr
    /// ```
    fn build_directory(&self) -> Vec<u32> {
        let mut d = vec![
            DIRECTORY_VERSION,
            self.layers.len() as u32,
            self.primitives.len() as u32,
            word(&self.origin),
        ];
        for layer in &self.layers {
            d.extend([
                word(layer.name.as_bytes()),
                layer.name.len() as u32,
                layer.feature_count,
                layer.columns.len() as u32,
            ]);
            for column in &layer.columns {
                d.extend([word(column.name.as_bytes()), column.name.len() as u32]);
                match &column.data {
                    ColumnData::F64(values) => d.extend([KIND_F64, word(values), 0, 0]),
                    ColumnData::Str { offsets, bytes } => {
                        d.extend([KIND_STRING, word(offsets), word(bytes), bytes.len() as u32])
                    }
                }
            }
        }
        for p in &self.primitives {
            d.extend([
                p.mode,
                p.layer,
                (p.positions.len() / 3) as u32,
                word(&p.positions),
                p.indices.len() as u32,
                word(&p.indices),
                word(&p.feature_ids),
            ]);
        }
        d
    }

    /// The same buffers packed as a glb: one node per primitive with the
    /// origin as its translation, POSITION, `_FEATURE_ID_0` (FLOAT, as
    /// EXT_mesh_features allows), UNSIGNED_INT indices, and the layers'
    /// property tables in EXT_structural_metadata. Class and property IDs
    /// are `layer<n>` and `p<n>`, with the source's names as their `name`s,
    /// since a source's names needn't be valid IDs.
    fn write_glb(&self) -> Vec<u8> {
        let mut bin: Vec<u8> = Vec::new();
        let mut views: Vec<String> = Vec::new();
        let mut view = |bin: &mut Vec<u8>, data: &[u8], target: Option<u32>| -> usize {
            while bin.len() % 8 != 0 {
                bin.push(0);
            }
            let offset = bin.len();
            bin.extend_from_slice(data);
            let target = target.map(|t| format!(",\"target\":{t}")).unwrap_or_default();
            views.push(format!(
                "{{\"buffer\":0,\"byteOffset\":{offset},\"byteLength\":{}{target}}}",
                data.len()
            ));
            views.len() - 1
        };
        let mut accessors: Vec<String> = Vec::new();
        let mut meshes: Vec<String> = Vec::new();
        let mut nodes: Vec<String> = Vec::new();
        let origin = format!(
            "[{},{},{}]",
            self.origin[0], self.origin[1], self.origin[2]
        );
        for (m, p) in self.primitives.iter().enumerate() {
            let count = p.positions.len() / 3;
            let (mut min, mut max) = ([f32::INFINITY; 3], [f32::NEG_INFINITY; 3]);
            for v in p.positions.chunks_exact(3) {
                for c in 0..3 {
                    min[c] = min[c].min(v[c]);
                    max[c] = max[c].max(v[c]);
                }
            }
            let pv = view(&mut bin, as_bytes(&p.positions), Some(34962));
            accessors.push(format!(
                "{{\"bufferView\":{pv},\"componentType\":5126,\"count\":{count},\"type\":\"VEC3\",\"min\":[{},{},{}],\"max\":[{},{},{}]}}",
                min[0], min[1], min[2], max[0], max[1], max[2]
            ));
            let position = accessors.len() - 1;
            let ids: Vec<f32> = p.feature_ids.iter().map(|&i| i as f32).collect();
            let fv = view(&mut bin, as_bytes(&ids), Some(34962));
            accessors.push(format!(
                "{{\"bufferView\":{fv},\"componentType\":5126,\"count\":{count},\"type\":\"SCALAR\"}}"
            ));
            let feature = accessors.len() - 1;
            let indices = if p.mode == MODE_POINTS {
                String::new()
            } else {
                let iv = view(&mut bin, as_bytes(&p.indices), Some(34963));
                accessors.push(format!(
                    "{{\"bufferView\":{iv},\"componentType\":5125,\"count\":{},\"type\":\"SCALAR\"}}",
                    p.indices.len()
                ));
                format!(",\"indices\":{}", accessors.len() - 1)
            };
            let features = self.layers[p.layer as usize].feature_count;
            meshes.push(format!(
                "{{\"primitives\":[{{\"attributes\":{{\"POSITION\":{position},\"_FEATURE_ID_0\":{feature}}}{indices},\"mode\":{},\"extensions\":{{\"EXT_mesh_features\":{{\"featureIds\":[{{\"featureCount\":{features},\"attribute\":0,\"propertyTable\":{}}}]}}}}}}]}}",
                p.mode, p.layer
            ));
            nodes.push(format!("{{\"mesh\":{m},\"translation\":{origin}}}"));
        }
        let mut classes: Vec<String> = Vec::new();
        let mut tables: Vec<String> = Vec::new();
        for (l, layer) in self.layers.iter().enumerate() {
            let mut definitions: Vec<String> = Vec::new();
            let mut properties: Vec<String> = Vec::new();
            for (k, column) in layer.columns.iter().enumerate() {
                let name = json_string(&column.name);
                match &column.data {
                    ColumnData::F64(values) => {
                        definitions.push(format!(
                            "\"p{k}\":{{\"name\":{name},\"type\":\"SCALAR\",\"componentType\":\"FLOAT64\"}}"
                        ));
                        let v = view(&mut bin, as_bytes(values), None);
                        properties.push(format!("\"p{k}\":{{\"values\":{v}}}"));
                    }
                    ColumnData::Str { offsets, bytes } => {
                        definitions.push(format!("\"p{k}\":{{\"name\":{name},\"type\":\"STRING\"}}"));
                        let v = view(&mut bin, bytes, None);
                        let o = view(&mut bin, as_bytes(offsets), None);
                        properties.push(format!(
                            "\"p{k}\":{{\"values\":{v},\"stringOffsets\":{o},\"stringOffsetType\":\"UINT32\"}}"
                        ));
                    }
                }
            }
            classes.push(format!(
                "\"layer{l}\":{{\"name\":{},\"properties\":{{{}}}}}",
                json_string(&layer.name),
                definitions.join(",")
            ));
            tables.push(format!(
                "{{\"class\":\"layer{l}\",\"count\":{},\"properties\":{{{}}}}}",
                layer.feature_count,
                properties.join(",")
            ));
        }
        while bin.len() % 4 != 0 {
            bin.push(0);
        }
        let node_list: Vec<String> = (0..nodes.len()).map(|n| n.to_string()).collect();
        let json = format!(
            "{{\"asset\":{{\"version\":\"2.0\",\"generator\":\"CS-1794 spike\"}},\"extensionsUsed\":[\"EXT_mesh_features\",\"EXT_structural_metadata\"],\"scene\":0,\"scenes\":[{{\"nodes\":[{}]}}],\"nodes\":[{}],\"meshes\":[{}],\"accessors\":[{}],\"bufferViews\":[{}],\"buffers\":[{{\"byteLength\":{}}}],\"extensions\":{{\"EXT_structural_metadata\":{{\"schema\":{{\"id\":\"cs1794\",\"classes\":{{{}}}}},\"propertyTables\":[{}]}}}}}}",
            node_list.join(","),
            nodes.join(","),
            meshes.join(","),
            accessors.join(","),
            views.join(","),
            bin.len(),
            classes.join(","),
            tables.join(",")
        );
        let mut json = json.into_bytes();
        while json.len() % 4 != 0 {
            json.push(b' ');
        }
        let total = 12 + 8 + json.len() + 8 + bin.len();
        let mut glb = Vec::with_capacity(total);
        glb.extend_from_slice(b"glTF");
        glb.extend_from_slice(&2u32.to_le_bytes());
        glb.extend_from_slice(&(total as u32).to_le_bytes());
        glb.extend_from_slice(&(json.len() as u32).to_le_bytes());
        glb.extend_from_slice(b"JSON");
        glb.extend_from_slice(&json);
        glb.extend_from_slice(&(bin.len() as u32).to_le_bytes());
        glb.extend_from_slice(b"BIN\0");
        glb.extend_from_slice(&bin);
        glb
    }
}

/// A JSON string literal (quotes and escapes) for a source's text.
fn json_string(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into())
}

/// A column's bytes (little-endian on wasm32, as glTF's buffers are).
fn as_bytes<T: Copy>(values: &[T]) -> &[u8] {
    // SAFETY: T is a plain number type (f32, f64, u32), with no padding;
    // the slice covers exactly the values' bytes.
    unsafe { std::slice::from_raw_parts(values.as_ptr().cast::<u8>(), std::mem::size_of_val(values)) }
}

thread_local! {
    static LAST_ERROR: RefCell<String> = const { RefCell::new(String::new()) };
}

fn handle(result: Result<Tile, String>) -> *mut Tile {
    match result {
        Ok(tile) => Box::into_raw(Box::new(tile)),
        Err(message) => {
            LAST_ERROR.with(|e| *e.borrow_mut() = message);
            std::ptr::null_mut()
        }
    }
}

/// Reserves `bytes` bytes for an input, aligned to 8, or null.
#[unsafe(no_mangle)]
pub extern "C" fn spike_alloc(bytes: usize) -> *mut u8 {
    match Layout::from_size_align(bytes, 8) {
        // SAFETY: the layout's size isn't zero.
        Ok(layout) if bytes > 0 => unsafe { alloc(layout) },
        _ => std::ptr::null_mut(),
    }
}

/// Frees an input block from `spike_alloc`.
///
/// # Safety
///
/// `ptr` came from `spike_alloc(bytes)` and wasn't freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn spike_free(ptr: *mut u8, bytes: usize) {
    if let (false, Ok(layout)) = (ptr.is_null(), Layout::from_size_align(bytes, 8)) {
        // SAFETY: the caller's contract above.
        unsafe { dealloc(ptr, layout) }
    }
}

/// Decodes an MVT tile at z/x/y; a tile handle, or null (`spike_error`).
///
/// # Safety
///
/// `ptr` and `len` are an input block the caller filled.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn spike_decode_mvt(ptr: *const u8, len: usize, z: u32, x: u32, y: u32) -> *mut Tile {
    // SAFETY: the caller's contract above.
    let bytes = unsafe { std::slice::from_raw_parts(ptr, len) };
    handle(decode_mvt(bytes, z, x, y))
}

/// Decodes a GeoJSON file; a tile handle, or null (`spike_error`).
///
/// # Safety
///
/// `ptr` and `len` are an input block the caller filled.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn spike_decode_geojson(ptr: *const u8, len: usize) -> *mut Tile {
    // SAFETY: the caller's contract above.
    let bytes = unsafe { std::slice::from_raw_parts(ptr, len) };
    handle(decode_geojson(bytes))
}

/// The tile's directory's address.
///
/// # Safety
///
/// `tile` is a live handle.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn spike_tile_directory(tile: *const Tile) -> *const u32 {
    // SAFETY: the caller's contract above.
    unsafe { (*tile).directory.as_ptr() }
}

/// The tile's directory's length, in words.
///
/// # Safety
///
/// `tile` is a live handle.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn spike_tile_directory_words(tile: *const Tile) -> usize {
    // SAFETY: the caller's contract above.
    unsafe { (*tile).directory.len() }
}

/// Packs the tile as a glb, kept with the tile; its length in bytes.
///
/// # Safety
///
/// `tile` is a live handle.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn spike_tile_write_glb(tile: *mut Tile) -> usize {
    // SAFETY: the caller's contract above.
    let tile = unsafe { &mut *tile };
    tile.glb = tile.write_glb();
    tile.glb.len()
}

/// The glb's address, after `spike_tile_write_glb`.
///
/// # Safety
///
/// `tile` is a live handle.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn spike_tile_glb(tile: *const Tile) -> *const u8 {
    // SAFETY: the caller's contract above.
    unsafe { (*tile).glb.as_ptr() }
}

/// Frees a tile and everything its directory points to.
///
/// # Safety
///
/// `tile` is a live handle or null; it isn't used after.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn spike_tile_drop(tile: *mut Tile) {
    if !tile.is_null() {
        // SAFETY: the caller's contract above.
        drop(unsafe { Box::from_raw(tile) });
    }
}

/// The last failed decode's message: its address (`spike_error_bytes` long).
#[unsafe(no_mangle)]
pub extern "C" fn spike_error() -> *const u8 {
    LAST_ERROR.with(|e| e.borrow().as_ptr())
}

/// The last failed decode's message's length in bytes.
#[unsafe(no_mangle)]
pub extern "C" fn spike_error_bytes() -> usize {
    LAST_ERROR.with(|e| e.borrow().len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_ring_drops_the_closing_point() {
        let ring = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 0.0]];
        assert_eq!(open_ring(&ring).len(), 3);
    }

    #[test]
    fn geojson_square_with_properties() {
        let text = br#"{"type":"FeatureCollection","features":[
          {"type":"Feature","properties":{"b":"x","a":1},"geometry":{"type":"Polygon","coordinates":[[[0,0],[2,0],[2,2],[0,2],[0,0]]]}},
          {"type":"Feature","properties":{"a":true},"geometry":{"type":"LineString","coordinates":[[0,0],[1,1],[2,0]]}}]}"#;
        let tile = decode_geojson(text).unwrap();
        assert_eq!(tile.layers[0].feature_count, 2);
        assert_eq!(tile.layers[0].columns[0].name, "a");
        match &tile.layers[0].columns[0].data {
            ColumnData::F64(v) => assert_eq!(v, &vec![1.0, 1.0]),
            _ => panic!("a is numeric"),
        }
        let triangles = tile.primitives.iter().find(|p| p.mode == MODE_TRIANGLES).unwrap();
        assert_eq!(triangles.indices.len(), 6);
        let lines = tile.primitives.iter().find(|p| p.mode == MODE_LINES).unwrap();
        assert_eq!(lines.indices, vec![0, 1, 1, 2]);
        let origin = [tile.origin[0], tile.origin[1], tile.origin[2]];
        let glb = Tile::new(origin, tile.layers, tile.primitives).write_glb();
        assert_eq!(&glb[0..4], b"glTF");
    }
}
