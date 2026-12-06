//! Building a decoded tile: collect its parts, check them, and pack them
//! into one buffer, allocated once at its final size.
//!
//! The packed payload holds no pointer: every place in it is an offset from
//! its own first byte. So the payload can move, be copied out of a
//! WebAssembly module's memory or be transferred to another thread, and
//! still read the same. (CS-1794's spike kept the origin by address in a
//! struct that then moved, and the address went stale; here the origin is a
//! value in the header.)

use crate::limits::{
    Budget, MAX_ACCESSOR_COUNT, MAX_FEATURES, MAX_NAME_BYTES, MAX_TABLE_ENTRIES, MAX_TILE_BYTES,
    Refusal,
};
use crate::{
    ALIGN, ComponentType, HEADER_BYTES, MAGIC, Mode, NONE, POSITION, PRIMITIVE_RESTART,
    PropertyType, SOURCE_POSITION, STRIDES, VERSION_MAJOR, VERSION_MINOR, table,
};

/// One accessor's data: a column of one component type.
#[derive(Clone, Debug, PartialEq)]
pub enum Column {
    I8(Vec<i8>),
    U8(Vec<u8>),
    I16(Vec<i16>),
    U16(Vec<u16>),
    I32(Vec<i32>),
    U32(Vec<u32>),
    I64(Vec<i64>),
    U64(Vec<u64>),
    F32(Vec<f32>),
    F64(Vec<f64>),
}

impl Column {
    /// Its component type.
    pub fn component_type(&self) -> ComponentType {
        match self {
            Column::I8(_) => ComponentType::I8,
            Column::U8(_) => ComponentType::U8,
            Column::I16(_) => ComponentType::I16,
            Column::U16(_) => ComponentType::U16,
            Column::I32(_) => ComponentType::I32,
            Column::U32(_) => ComponentType::U32,
            Column::I64(_) => ComponentType::I64,
            Column::U64(_) => ComponentType::U64,
            Column::F32(_) => ComponentType::F32,
            Column::F64(_) => ComponentType::F64,
        }
    }

    /// Its length in components.
    pub fn len(&self) -> usize {
        match self {
            Column::I8(v) => v.len(),
            Column::U8(v) => v.len(),
            Column::I16(v) => v.len(),
            Column::U16(v) => v.len(),
            Column::I32(v) => v.len(),
            Column::U32(v) => v.len(),
            Column::I64(v) => v.len(),
            Column::U64(v) => v.len(),
            Column::F32(v) => v.len(),
            Column::F64(v) => v.len(),
        }
    }

    /// Whether it has no components.
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// Element `i` of an unsigned integer column, widened; `None` for any
    /// other column type.
    fn unsigned(&self, i: usize) -> Option<u64> {
        match self {
            Column::U8(v) => Some(u64::from(v[i])),
            Column::U16(v) => Some(u64::from(v[i])),
            Column::U32(v) => Some(u64::from(v[i])),
            _ => None,
        }
    }

    /// Writes its components, little-endian, from `at`.
    fn write(&self, out: &mut [u8], at: usize) {
        macro_rules! put {
            ($values:expr) => {{
                let mut p = at;
                for value in $values.iter() {
                    let bytes = value.to_le_bytes();
                    out[p..p + bytes.len()].copy_from_slice(&bytes);
                    p += bytes.len();
                }
            }};
        }
        match self {
            Column::I8(v) => put!(v),
            Column::U8(v) => out[at..at + v.len()].copy_from_slice(v),
            Column::I16(v) => put!(v),
            Column::U16(v) => put!(v),
            Column::I32(v) => put!(v),
            Column::U32(v) => put!(v),
            Column::I64(v) => put!(v),
            Column::U64(v) => put!(v),
            Column::F32(v) => put!(v),
            Column::F64(v) => put!(v),
        }
    }
}

/// An accessor added to a [`TileBuilder`]: its index in the payload's
/// accessor table.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Accessor(pub u32);

/// A feature ID set (EXT_mesh_features' `featureIds` entry).
#[derive(Clone, Debug, PartialEq)]
pub struct FeatureIdSet {
    /// How many distinct features the IDs name.
    pub feature_count: u32,
    /// The per-vertex IDs: one of the primitive's attributes, named
    /// `_FEATURE_ID_<n>`, U8, U16 or U32. `None`: the ID is the vertex's
    /// index (EXT_mesh_features' implicit IDs).
    pub attribute: Option<Accessor>,
    /// The property table whose rows the IDs index, if any.
    pub property_table: Option<u32>,
    /// The ID that marks a vertex as no feature's, if any.
    pub null_feature_id: Option<u32>,
    /// A label for the set, if any.
    pub label: Option<String>,
}

/// A primitive: one draw's geometry, with its feature ID sets.
#[derive(Clone, Debug, PartialEq)]
pub struct Primitive {
    pub mode: Mode,
    /// Whether the index type's largest value restarts the strip or loop
    /// (LINE_STRIP, LINE_LOOP, TRIANGLE_STRIP and TRIANGLE_FAN only).
    pub restart: bool,
    /// U8, U16 or U32 indices; `None` draws the vertices in order.
    pub indices: Option<Accessor>,
    /// By semantic. `POSITION` is required (float32, three components);
    /// every attribute has one element per vertex.
    pub attributes: Vec<(String, Accessor)>,
    pub feature_ids: Vec<FeatureIdSet>,
}

/// A property table's column's values.
#[derive(Clone, Debug, PartialEq)]
pub enum PropertyValues {
    /// One number per row.
    Scalar(Column),
    /// One bit per row, least significant first: `rows.div_ceil(8)` bytes.
    Boolean(Vec<u8>),
    /// UTF-8 text: `offsets` has `rows + 1` entries, from 0 to `bytes.len()`.
    String { bytes: Vec<u8>, offsets: Vec<u32> },
}

/// A property: a column of a property table (EXT_structural_metadata).
#[derive(Clone, Debug, PartialEq)]
pub struct Property {
    pub name: String,
    pub values: PropertyValues,
    /// One bit per row, least significant first, set where the row has a
    /// value; `None` when every row has one. A row without a value holds
    /// zero, false or empty text.
    pub validity: Option<Vec<u8>>,
}

struct Table {
    name: String,
    rows: u32,
    properties: Vec<PackedProperty>,
    /// The source IDs (U64, one per row) and their validity, if any.
    source_ids: Option<(Accessor, Option<Accessor>)>,
}

struct PackedProperty {
    name: String,
    kind: PropertyType,
    values: Accessor,
    offsets: Option<Accessor>,
    validity: Option<Accessor>,
}

struct Mesh {
    name: String,
    primitives: Vec<Primitive>,
}

/// Collects a decoded tile's parts, checking each as it is added, and packs
/// them (`finish`).
pub struct TileBuilder {
    origin: [f64; 3],
    source_crs: u32,
    accessors: Vec<(Column, u32)>,
    meshes: Vec<Mesh>,
    tables: Vec<Table>,
    primitive_count: u64,
    attribute_count: u64,
    feature_id_set_count: u64,
    property_count: u64,
}

fn name_ok(name: &str) -> Result<(), Refusal> {
    if name.len() as u64 > MAX_NAME_BYTES {
        return Err(Refusal("a name past MAX_NAME_BYTES"));
    }
    Ok(())
}

/// Whether two of `items` are equal: sorted, then each compared with its
/// neighbor, so about n log n comparisons rather than n squared (a table
/// may name up to `MAX_TABLE_ENTRIES` properties).
fn any_twice<T: Ord>(items: &mut [T]) -> bool {
    items.sort_unstable();
    items.windows(2).any(|w| w[0] == w[1])
}

fn entries(count: u64) -> Result<(), Refusal> {
    if count > MAX_TABLE_ENTRIES {
        return Err(Refusal("a table past MAX_TABLE_ENTRIES"));
    }
    Ok(())
}

impl TileBuilder {
    /// A tile whose positions are offsets from `origin`, in EPSG:4978 meters.
    pub fn new(origin: [f64; 3]) -> Result<TileBuilder, Refusal> {
        if !origin.iter().all(|c| c.is_finite()) {
            return Err(Refusal("an origin that isn't finite"));
        }
        Ok(TileBuilder {
            origin,
            source_crs: 0,
            accessors: Vec::new(),
            meshes: Vec::new(),
            tables: Vec::new(),
            primitive_count: 0,
            attribute_count: 0,
            feature_id_set_count: 0,
            property_count: 0,
        })
    }

    /// The EPSG code of the tile's `_SOURCE_POSITION` attributes.
    pub fn source_crs(&mut self, epsg: u32) {
        self.source_crs = epsg;
    }

    /// Adds an accessor of `components` per element (1, 2, 3, 4, 9 or 16):
    /// a column whose length is a whole number of elements.
    pub fn accessor(&mut self, column: Column, components: u32) -> Result<Accessor, Refusal> {
        if ![1, 2, 3, 4, 9, 16].contains(&components) {
            return Err(Refusal(
                "an accessor's components aren't 1, 2, 3, 4, 9 or 16",
            ));
        }
        let len = column.len() as u64;
        if !len.is_multiple_of(u64::from(components)) {
            return Err(Refusal(
                "an accessor's column isn't a whole number of elements",
            ));
        }
        if len / u64::from(components) > MAX_ACCESSOR_COUNT {
            return Err(Refusal("an accessor past MAX_ACCESSOR_COUNT"));
        }
        entries(self.accessors.len() as u64 + 1)?;
        self.accessors.push((column, components));
        Ok(Accessor(self.accessors.len() as u32 - 1))
    }

    fn column(&self, accessor: Accessor) -> Result<(&Column, u32), Refusal> {
        self.accessors
            .get(accessor.0 as usize)
            .map(|(column, components)| (column, *components))
            .ok_or(Refusal("a reference to an accessor that doesn't exist"))
    }

    /// Adds a property table of `rows` rows, and returns its index for
    /// feature ID sets to name.
    pub fn property_table(
        &mut self,
        name: &str,
        rows: u32,
        properties: Vec<Property>,
    ) -> Result<u32, Refusal> {
        name_ok(name)?;
        if u64::from(rows) > MAX_FEATURES {
            return Err(Refusal("a property table past MAX_FEATURES rows"));
        }
        entries(self.tables.len() as u64 + 1)?;
        entries(self.property_count + properties.len() as u64)?;
        let rows_usize = rows as usize;
        let bitmap_bytes = rows_usize.div_ceil(8);
        let mut packed = Vec::with_capacity(properties.len());
        let mut names: Vec<&str> = properties.iter().map(|p| p.name.as_str()).collect();
        if any_twice(&mut names) {
            return Err(Refusal("a property table names one property twice"));
        }
        for property in properties {
            name_ok(&property.name)?;
            let validity = match property.validity {
                Some(bits) if bits.len() != bitmap_bytes => {
                    return Err(Refusal("a property's validity isn't one bit per row"));
                }
                Some(bits) => Some(self.accessor(Column::U8(bits), 1)?),
                None => None,
            };
            let (kind, values, offsets) = match property.values {
                PropertyValues::Scalar(column) => {
                    if column.len() != rows_usize {
                        return Err(Refusal("a scalar property isn't one value per row"));
                    }
                    (PropertyType::Scalar, self.accessor(column, 1)?, None)
                }
                PropertyValues::Boolean(bits) => {
                    if bits.len() != bitmap_bytes {
                        return Err(Refusal("a boolean property isn't one bit per row"));
                    }
                    (
                        PropertyType::Boolean,
                        self.accessor(Column::U8(bits), 1)?,
                        None,
                    )
                }
                PropertyValues::String { bytes, offsets } => {
                    if offsets.len() != rows_usize + 1
                        || offsets[0] != 0
                        || offsets[rows_usize] as usize != bytes.len()
                    {
                        return Err(Refusal("a string property's offsets don't span its bytes"));
                    }
                    for pair in offsets.windows(2) {
                        let (start, end) = (pair[0] as usize, pair[1] as usize);
                        if end < start || std::str::from_utf8(&bytes[start..end]).is_err() {
                            return Err(Refusal("a string property's text isn't UTF-8 by row"));
                        }
                    }
                    let values = self.accessor(Column::U8(bytes), 1)?;
                    let offsets = self.accessor(Column::U32(offsets), 1)?;
                    (PropertyType::String, values, Some(offsets))
                }
            };
            packed.push(PackedProperty {
                name: property.name,
                kind,
                values,
                offsets,
                validity,
            });
        }
        self.property_count += packed.len() as u64;
        self.tables.push(Table {
            name: name.to_owned(),
            rows,
            properties: packed,
            source_ids: None,
        });
        Ok(self.tables.len() as u32 - 1)
    }

    /// Gives property table `table` its source IDs: each row's ID in its
    /// source (an MVT feature's `id`), one U64 per row, in a slot of the
    /// table's own, apart from its properties, so no property's name can
    /// clash with it. `validity`, one bit per row as a property's, marks
    /// the rows that have one; `None` when every row has one.
    pub fn source_ids(
        &mut self,
        table: u32,
        ids: Vec<u64>,
        validity: Option<Vec<u8>>,
    ) -> Result<(), Refusal> {
        let rows = match self.tables.get(table as usize) {
            Some(t) if t.source_ids.is_none() => t.rows as usize,
            Some(_) => return Err(Refusal("a property table given source IDs twice")),
            None => {
                return Err(Refusal(
                    "source IDs for a property table the tile doesn't have",
                ));
            }
        };
        if ids.len() != rows {
            return Err(Refusal("source IDs that aren't one per row"));
        }
        if validity
            .as_ref()
            .is_some_and(|bits| bits.len() != rows.div_ceil(8))
        {
            return Err(Refusal("source IDs' validity isn't one bit per row"));
        }
        let ids = self.accessor(Column::U64(ids), 1)?;
        let validity = match validity {
            Some(bits) => Some(self.accessor(Column::U8(bits), 1)?),
            None => None,
        };
        self.tables[table as usize].source_ids = Some((ids, validity));
        Ok(())
    }

    /// Adds a mesh of `primitives`, checking each: its attributes' counts,
    /// every index against the vertex count, and every feature ID against
    /// its set's feature count.
    pub fn mesh(&mut self, name: &str, primitives: Vec<Primitive>) -> Result<(), Refusal> {
        name_ok(name)?;
        entries(self.meshes.len() as u64 + 1)?;
        entries(self.primitive_count + primitives.len() as u64)?;
        let mut attributes = self.attribute_count;
        let mut sets = self.feature_id_set_count;
        for primitive in &primitives {
            attributes += primitive.attributes.len() as u64;
            sets += primitive.feature_ids.len() as u64;
            entries(attributes)?;
            entries(sets)?;
            self.check_primitive(primitive)?;
        }
        self.primitive_count += primitives.len() as u64;
        self.attribute_count = attributes;
        self.feature_id_set_count = sets;
        self.meshes.push(Mesh {
            name: name.to_owned(),
            primitives,
        });
        Ok(())
    }

    fn check_primitive(&self, primitive: &Primitive) -> Result<(), Refusal> {
        let mut vertices: Option<u64> = None;
        let mut has_position = false;
        let mut seen: std::collections::HashSet<&str> = std::collections::HashSet::new();
        for (semantic, accessor) in &primitive.attributes {
            name_ok(semantic)?;
            let (column, components) = self.column(*accessor)?;
            let count = column.len() as u64 / u64::from(components);
            if vertices.is_some_and(|v| v != count) {
                return Err(Refusal("a primitive's attributes have different counts"));
            }
            vertices = Some(count);
            match semantic.as_str() {
                POSITION => {
                    if column.component_type() != ComponentType::F32 || components != 3 {
                        return Err(Refusal(
                            "a POSITION that isn't float32 with three components",
                        ));
                    }
                    has_position = true;
                }
                SOURCE_POSITION
                    if column.component_type() != ComponentType::F64 || components != 3 =>
                {
                    return Err(Refusal(
                        "a _SOURCE_POSITION that isn't float64 with three components",
                    ));
                }
                _ => {}
            }
            if !seen.insert(semantic.as_str()) {
                return Err(Refusal("a primitive names one semantic twice"));
            }
        }
        if !has_position {
            return Err(Refusal("a primitive without POSITION"));
        }
        let vertices = vertices.unwrap_or(0);
        let strip = matches!(
            primitive.mode,
            Mode::LineStrip | Mode::LineLoop | Mode::TriangleStrip | Mode::TriangleFan
        );
        if primitive.restart && (!strip || primitive.indices.is_none()) {
            return Err(Refusal("primitive restart without indices, or on a list"));
        }
        if let Some(indices) = primitive.indices {
            let (column, components) = self.column(indices)?;
            let restart = match column.component_type() {
                ComponentType::U8 => u64::from(u8::MAX),
                ComponentType::U16 => u64::from(u16::MAX),
                ComponentType::U32 => u64::from(u32::MAX),
                _ => return Err(Refusal("indices that aren't U8, U16 or U32")),
            };
            if components != 1 {
                return Err(Refusal("indices that aren't scalars"));
            }
            for i in 0..column.len() {
                let index = column.unsigned(i).unwrap_or(u64::MAX);
                if index >= vertices && !(primitive.restart && index == restart) {
                    return Err(Refusal("an index past the primitive's vertices"));
                }
            }
        }
        for set in &primitive.feature_ids {
            if u64::from(set.feature_count) > MAX_FEATURES {
                return Err(Refusal("a feature ID set past MAX_FEATURES"));
            }
            if let Some(label) = &set.label {
                name_ok(label)?;
            }
            if let Some(table) = set.property_table {
                let table = self.tables.get(table as usize).ok_or(Refusal(
                    "a reference to a property table that doesn't exist",
                ))?;
                if set.feature_count > table.rows {
                    return Err(Refusal(
                        "a feature ID set with more features than its table's rows",
                    ));
                }
            }
            let ok = |id: u64| {
                id < u64::from(set.feature_count)
                    || set.null_feature_id.is_some_and(|n| u64::from(n) == id)
            };
            match set.attribute {
                Some(accessor) => {
                    let named = primitive.attributes.iter().any(|(semantic, a)| {
                        *a == accessor && semantic.starts_with("_FEATURE_ID_")
                    });
                    if !named {
                        return Err(Refusal(
                            "a feature ID set's attribute isn't one of its primitive's _FEATURE_ID_n",
                        ));
                    }
                    let (column, components) = self.column(accessor)?;
                    if components != 1 {
                        return Err(Refusal("feature IDs that aren't scalars"));
                    }
                    for i in 0..column.len() {
                        let id = column
                            .unsigned(i)
                            .ok_or(Refusal("feature IDs that aren't U8, U16 or U32"))?;
                        if !ok(id) {
                            return Err(Refusal("a feature ID past its set's feature count"));
                        }
                    }
                }
                None => {
                    if vertices > 0 && !ok(vertices - 1) {
                        return Err(Refusal(
                            "implicit feature IDs past their set's feature count",
                        ));
                    }
                }
            }
        }
        Ok(())
    }

    /// Packs the tile into one buffer, charging its bytes to `budget` first.
    pub fn finish(self, budget: &mut Budget) -> Result<DecodedTile, Refusal> {
        if self
            .meshes
            .iter()
            .flat_map(|m| &m.primitives)
            .flat_map(|p| &p.attributes)
            .any(|(semantic, _)| semantic == SOURCE_POSITION)
            && self.source_crs == 0
        {
            return Err(Refusal("a _SOURCE_POSITION in a tile with no source CRS"));
        }

        // Check the strings table's size before building it: every name's bytes.
        let string_bytes: u64 = self
            .meshes
            .iter()
            .map(|m| m.name.len() as u64)
            .chain(
                self.meshes
                    .iter()
                    .flat_map(|m| &m.primitives)
                    .flat_map(|p| &p.attributes)
                    .map(|(semantic, _)| semantic.len() as u64),
            )
            .chain(
                self.meshes
                    .iter()
                    .flat_map(|m| &m.primitives)
                    .flat_map(|p| &p.feature_ids)
                    .map(|set| set.label.as_ref().map_or(0, |l| l.len() as u64)),
            )
            .chain(self.tables.iter().map(|t| t.name.len() as u64))
            .chain(
                self.tables
                    .iter()
                    .flat_map(|t| &t.properties)
                    .map(|p| p.name.len() as u64),
            )
            .sum();
        // The payload's own charge below includes these bytes, so check them
        // against what is left here, without charging twice.
        if string_bytes > budget.left() {
            return Err(Refusal("past the job's byte budget (JOB_BYTES)"));
        }

        // The strings, each name's (offset, length) in the order written below.
        let mut strings: Vec<u8> = Vec::new();
        let mut name = |text: &str| -> (u32, u32) {
            let at = strings.len() as u32;
            strings.extend_from_slice(text.as_bytes());
            (at, text.len() as u32)
        };
        let mesh_names: Vec<(u32, u32)> = self.meshes.iter().map(|m| name(&m.name)).collect();
        let semantics: Vec<(u32, u32)> = self
            .meshes
            .iter()
            .flat_map(|m| &m.primitives)
            .flat_map(|p| &p.attributes)
            .map(|(semantic, _)| name(semantic))
            .collect();
        let labels: Vec<(u32, u32)> = self
            .meshes
            .iter()
            .flat_map(|m| &m.primitives)
            .flat_map(|p| &p.feature_ids)
            .map(|set| set.label.as_deref().map_or((0, 0), &mut name))
            .collect();
        let table_names: Vec<(u32, u32)> = self.tables.iter().map(|t| name(&t.name)).collect();
        let property_names: Vec<(u32, u32)> = self
            .tables
            .iter()
            .flat_map(|t| &t.properties)
            .map(|p| name(&p.name))
            .collect();

        // The layout: the header, the tables in order, then each accessor's data.
        let counts: [u64; table::COUNT] = [
            strings.len() as u64,
            self.accessors.len() as u64,
            self.meshes.len() as u64,
            self.primitive_count,
            self.attribute_count,
            self.feature_id_set_count,
            self.tables.len() as u64,
            self.property_count,
        ];
        let align = |n: u64| n.div_ceil(u64::from(ALIGN)) * u64::from(ALIGN);
        let mut at = u64::from(HEADER_BYTES);
        let mut offsets = [0u64; table::COUNT];
        for t in 0..table::COUNT {
            offsets[t] = at;
            at = align(at + counts[t] * u64::from(STRIDES[t]));
        }
        let mut data_at = Vec::with_capacity(self.accessors.len());
        for (column, _) in &self.accessors {
            data_at.push(at);
            at = align(at + column.len() as u64 * u64::from(column.component_type().size()));
            if at > MAX_TILE_BYTES {
                return Err(Refusal("a decoded tile past MAX_TILE_BYTES"));
            }
        }
        let total = at;
        if total > MAX_TILE_BYTES {
            return Err(Refusal("a decoded tile past MAX_TILE_BYTES"));
        }
        budget.charge(total)?;
        let mut words: Vec<u64> = Vec::new();
        words
            .try_reserve_exact((total / 8) as usize)
            .map_err(|_| Refusal("out of memory"))?;
        words.resize((total / 8) as usize, 0);
        let mut tile = DecodedTile {
            words: words.into_boxed_slice(),
            bytes: total as usize,
        };
        let out = tile.bytes_mut();
        let mut w = Writer { out };

        // The header.
        w.u32(0, MAGIC);
        w.u16(4, VERSION_MAJOR);
        w.u16(6, VERSION_MINOR);
        w.u32(8, HEADER_BYTES);
        w.u32(12, total as u32);
        for (i, c) in self.origin.iter().enumerate() {
            w.f64(16 + 8 * i, *c);
        }
        w.u32(40, self.source_crs);
        w.u32(44, 0);
        for t in 0..table::COUNT {
            let d = 48 + 12 * t;
            w.u32(d, offsets[t] as u32);
            w.u32(d + 4, counts[t] as u32);
            w.u32(d + 8, STRIDES[t]);
        }

        // The tables.
        let s = offsets[table::STRINGS] as usize;
        w.out[s..s + strings.len()].copy_from_slice(&strings);
        let rec = |t: usize, i: usize, words: &[u32], w: &mut Writer| {
            let base = offsets[t] as usize + i * STRIDES[t] as usize;
            for (k, value) in words.iter().enumerate() {
                w.u32(base + 4 * k, *value);
            }
        };
        for (i, (column, components)) in self.accessors.iter().enumerate() {
            let count = column.len() as u32 / components;
            let ct = column.component_type() as u32;
            rec(
                table::ACCESSORS,
                i,
                &[data_at[i] as u32, count, ct, *components],
                &mut w,
            );
            column.write(w.out, data_at[i] as usize);
        }
        let (mut p, mut a, mut f) = (0usize, 0usize, 0usize);
        let opt = |o: Option<Accessor>| o.map_or(NONE, |a| a.0);
        for (m, mesh) in self.meshes.iter().enumerate() {
            let (no, nl) = mesh_names[m];
            rec(
                table::MESHES,
                m,
                &[no, nl, p as u32, mesh.primitives.len() as u32],
                &mut w,
            );
            for primitive in &mesh.primitives {
                let flags = if primitive.restart {
                    PRIMITIVE_RESTART
                } else {
                    0
                };
                rec(
                    table::PRIMITIVES,
                    p,
                    &[
                        primitive.mode as u32,
                        flags,
                        opt(primitive.indices),
                        a as u32,
                        primitive.attributes.len() as u32,
                        f as u32,
                        primitive.feature_ids.len() as u32,
                    ],
                    &mut w,
                );
                for (_, accessor) in &primitive.attributes {
                    let (so, sl) = semantics[a];
                    rec(table::ATTRIBUTES, a, &[so, sl, accessor.0], &mut w);
                    a += 1;
                }
                for set in &primitive.feature_ids {
                    let (lo, ll) = labels[f];
                    rec(
                        table::FEATURE_ID_SETS,
                        f,
                        &[
                            set.feature_count,
                            opt(set.attribute),
                            set.property_table.unwrap_or(NONE),
                            set.null_feature_id.unwrap_or(NONE),
                            lo,
                            ll,
                        ],
                        &mut w,
                    );
                    f += 1;
                }
                p += 1;
            }
        }
        let mut q = 0usize;
        for (t, table) in self.tables.iter().enumerate() {
            let (no, nl) = table_names[t];
            rec(
                table::PROPERTY_TABLES,
                t,
                &[
                    no,
                    nl,
                    table.rows,
                    q as u32,
                    table.properties.len() as u32,
                    table.source_ids.map_or(NONE, |(ids, _)| ids.0),
                    opt(table.source_ids.and_then(|(_, validity)| validity)),
                ],
                &mut w,
            );
            for property in &table.properties {
                let (no, nl) = property_names[q];
                rec(
                    table::PROPERTIES,
                    q,
                    &[
                        no,
                        nl,
                        property.kind as u32,
                        property.values.0,
                        opt(property.offsets),
                        opt(property.validity),
                    ],
                    &mut w,
                );
                q += 1;
            }
        }
        Ok(tile)
    }
}

struct Writer<'a> {
    out: &'a mut [u8],
}

impl Writer<'_> {
    fn u16(&mut self, at: usize, v: u16) {
        self.out[at..at + 2].copy_from_slice(&v.to_le_bytes());
    }
    fn u32(&mut self, at: usize, v: u32) {
        self.out[at..at + 4].copy_from_slice(&v.to_le_bytes());
    }
    fn f64(&mut self, at: usize, v: f64) {
        self.out[at..at + 8].copy_from_slice(&v.to_le_bytes());
    }
}

/// A packed decoded tile: one buffer, aligned to 8, that holds no pointer.
///
/// **Lifetime.** The buffer is allocated once, at its final size, and never
/// grows, shrinks or moves while the tile lives: moving a `DecodedTile`
/// moves only its handle. So an address of its bytes (`as_ptr`) stays valid,
/// and its bytes unchanged, until the tile is dropped, which a host does by
/// releasing the job's result (`cesium_runtime_result_release`).
pub struct DecodedTile {
    words: Box<[u64]>,
    bytes: usize,
}

impl DecodedTile {
    /// The payload's bytes.
    pub fn as_bytes(&self) -> &[u8] {
        // SAFETY: `words` holds `bytes / 8` initialized u64s, and any bytes
        // of a u64 are valid u8s; the slice borrows `self`.
        unsafe { std::slice::from_raw_parts(self.words.as_ptr().cast::<u8>(), self.bytes) }
    }

    fn bytes_mut(&mut self) -> &mut [u8] {
        // SAFETY: as `as_bytes`, mutably, through the unique borrow of `self`.
        unsafe { std::slice::from_raw_parts_mut(self.words.as_mut_ptr().cast::<u8>(), self.bytes) }
    }

    /// The address of its first byte, aligned to 8.
    pub fn as_ptr(&self) -> *const u8 {
        self.words.as_ptr().cast::<u8>()
    }

    /// Its length in bytes, a multiple of 8.
    pub fn len(&self) -> usize {
        self.bytes
    }

    /// Whether it is empty (never: the header is always there).
    pub fn is_empty(&self) -> bool {
        self.bytes == 0
    }
}

impl std::fmt::Debug for DecodedTile {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "DecodedTile({} bytes)", self.bytes)
    }
}

/// `present` as a bitmap, one bit per row, least significant first: the
/// form of a property's validity and of a boolean property's values.
pub fn bitmap(present: &[bool]) -> Vec<u8> {
    let mut bits = vec![0u8; present.len().div_ceil(8)];
    for (row, &set) in present.iter().enumerate() {
        if set {
            bits[row / 8] |= 1 << (row % 8);
        }
    }
    bits
}

#[cfg(test)]
mod tests {
    use super::any_twice;
    use std::cell::Cell;
    use std::cmp::Ordering;

    thread_local! {
        static COMPARISONS: Cell<u64> = const { Cell::new(0) };
    }

    /// A name that counts its comparisons, so the test bounds the check's
    /// work rather than its time.
    #[derive(PartialEq, Eq)]
    struct Counted(u32);

    impl PartialOrd for Counted {
        fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
            Some(self.cmp(other))
        }
    }

    impl Ord for Counted {
        fn cmp(&self, other: &Self) -> Ordering {
            COMPARISONS.with(|c| c.set(c.get() + 1));
            self.0.cmp(&other.0)
        }
    }

    #[test]
    fn finding_a_name_twice_takes_about_n_log_n_comparisons() {
        // As many names as a table may hold, the last one a repeat of the
        // first: the old check compared each name with every earlier one,
        // about 2^31 comparisons here (13.5 s in review).
        let n = super::MAX_TABLE_ENTRIES as u32;
        let mut names: Vec<Counted> = (0..n - 1)
            .map(|i| Counted(i.wrapping_mul(2_654_435_761)))
            .collect();
        names.push(Counted(0));
        COMPARISONS.with(|c| c.set(0));
        assert!(any_twice(&mut names));
        let mut distinct: Vec<Counted> = (0..n)
            .map(|i| Counted(i.wrapping_mul(2_654_435_761)))
            .collect();
        assert!(!any_twice(&mut distinct));
        let comparisons = COMPARISONS.with(Cell::get);
        // log2(n) is 16: a sort's n log n, twice, with room to spare.
        let bound = 2 * 4 * u64::from(n) * 16;
        assert!(
            comparisons < bound,
            "{comparisons} comparisons, past {bound}"
        );
    }
}
