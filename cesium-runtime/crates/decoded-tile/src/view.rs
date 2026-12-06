//! Reading a decoded tile back: every offset, size, alignment and reference
//! is checked before a slice is handed out, so a damaged or forged payload
//! is refused rather than read out of bounds. Element values (each index
//! below its vertex count, each feature ID below its set's count) are what
//! [`crate::TileBuilder`] checks when it builds a tile; this reads structure.
//!
//! A newer minor version reads too: each table states its stride, and only
//! the fields this version knows are read from each record.

use crate::limits::{MAX_ACCESSOR_COUNT, MAX_TABLE_ENTRIES, Refusal};
use crate::{
    ALIGN, ComponentType, HEADER_BYTES, MAGIC, MIN_STRIDES, Mode, NONE, PRIMITIVE_RESTART,
    PropertyType, VERSION_MAJOR, table,
};

/// A decoded tile, read in place.
#[derive(Debug)]
pub struct TileView<'a> {
    bytes: &'a [u8],
    pub minor: u16,
    pub origin: [f64; 3],
    pub source_crs: u32,
    tables: [(usize, usize, usize); table::COUNT],
}

/// An accessor's data, in place.
#[derive(Clone, Copy, Debug)]
pub struct AccessorView<'a> {
    pub component_type: ComponentType,
    pub components: u32,
    pub count: u32,
    /// Its data's bytes, little-endian.
    pub bytes: &'a [u8],
}

/// A primitive, with its references resolved.
#[derive(Clone, Debug)]
pub struct PrimitiveView<'a> {
    pub mode: Mode,
    pub restart: bool,
    pub indices: Option<AccessorView<'a>>,
    pub attributes: Vec<(&'a str, AccessorView<'a>)>,
    pub feature_ids: Vec<FeatureIdSetView<'a>>,
}

/// A feature ID set, with its references resolved.
#[derive(Clone, Debug)]
pub struct FeatureIdSetView<'a> {
    pub feature_count: u32,
    pub attribute: Option<AccessorView<'a>>,
    pub property_table: Option<u32>,
    pub null_feature_id: Option<u32>,
    pub label: Option<&'a str>,
}

/// A property table: its name, its rows and its properties.
pub type TableView<'a> = (&'a str, u32, Vec<PropertyView<'a>>);

/// A property, with its references resolved.
#[derive(Clone, Debug)]
pub struct PropertyView<'a> {
    pub name: &'a str,
    pub kind: PropertyType,
    pub values: AccessorView<'a>,
    pub offsets: Option<AccessorView<'a>>,
    pub validity: Option<AccessorView<'a>>,
}

fn u16_at(bytes: &[u8], at: usize) -> u16 {
    u16::from_le_bytes([bytes[at], bytes[at + 1]])
}

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap())
}

fn f64_at(bytes: &[u8], at: usize) -> f64 {
    f64::from_le_bytes(bytes[at..at + 8].try_into().unwrap())
}

const BAD: Refusal = Refusal("a decoded tile whose structure doesn't hold");

impl<'a> TileView<'a> {
    /// Reads the payload at the start of `bytes`, checking its header and
    /// every table's place, or refuses it.
    pub fn parse(bytes: &'a [u8]) -> Result<TileView<'a>, Refusal> {
        if bytes.len() < HEADER_BYTES as usize || u32_at(bytes, 0) != MAGIC {
            return Err(Refusal("not a decoded tile"));
        }
        if u16_at(bytes, 4) != VERSION_MAJOR {
            return Err(Refusal("a decoded tile of another major version"));
        }
        let minor = u16_at(bytes, 6);
        let header = u32_at(bytes, 8) as usize;
        let total = u32_at(bytes, 12) as usize;
        if header < HEADER_BYTES as usize
            || header > total
            || total > bytes.len()
            || !total.is_multiple_of(8)
        {
            return Err(BAD);
        }
        let bytes = &bytes[..total];
        let origin = [f64_at(bytes, 16), f64_at(bytes, 24), f64_at(bytes, 32)];
        if !origin.iter().all(|c| c.is_finite()) {
            return Err(BAD);
        }
        let mut tables = [(0usize, 0usize, 0usize); table::COUNT];
        for (t, entry) in tables.iter_mut().enumerate() {
            let d = 48 + 12 * t;
            let (offset, count, stride) =
                (u32_at(bytes, d), u32_at(bytes, d + 4), u32_at(bytes, d + 8));
            if stride < MIN_STRIDES[t]
                || (t != table::STRINGS
                    && (u64::from(count) > MAX_TABLE_ENTRIES || offset % 4 != 0))
                || (offset as usize) < header
                || u64::from(offset) + u64::from(count) * u64::from(stride) > total as u64
            {
                return Err(BAD);
            }
            *entry = (offset as usize, count as usize, stride as usize);
        }
        Ok(TileView {
            bytes,
            minor,
            origin,
            source_crs: u32_at(bytes, 40),
            tables,
        })
    }

    /// The payload's bytes.
    pub fn bytes(&self) -> &'a [u8] {
        self.bytes
    }

    /// How many records table `t` holds.
    pub fn count(&self, t: usize) -> usize {
        self.tables[t].1
    }

    /// Word `k` of record `i` of table `t`; `NONE` for a word past the
    /// record's stride (a field an older minor version doesn't have).
    fn word(&self, t: usize, i: usize, k: usize) -> u32 {
        let (offset, _, stride) = self.tables[t];
        if 4 * k + 4 > stride {
            return NONE;
        }
        u32_at(self.bytes, offset + i * stride + 4 * k)
    }

    /// The UTF-8 name at (`offset`, `length`) in the strings table.
    fn name(&self, offset: u32, length: u32) -> Result<&'a str, Refusal> {
        let (start, count, _) = self.tables[table::STRINGS];
        let end = u64::from(offset) + u64::from(length);
        if end > count as u64 {
            return Err(BAD);
        }
        let at = start + offset as usize;
        std::str::from_utf8(&self.bytes[at..at + length as usize]).map_err(|_| BAD)
    }

    /// Accessor `i`.
    pub fn accessor(&self, i: u32) -> Result<AccessorView<'a>, Refusal> {
        if i as usize >= self.count(table::ACCESSORS) {
            return Err(BAD);
        }
        let i = i as usize;
        let offset = self.word(table::ACCESSORS, i, 0);
        let count = self.word(table::ACCESSORS, i, 1);
        let component_type =
            ComponentType::from_u32(self.word(table::ACCESSORS, i, 2)).ok_or(BAD)?;
        let components = self.word(table::ACCESSORS, i, 3);
        if ![1, 2, 3, 4, 9, 16].contains(&components)
            || u64::from(count) > MAX_ACCESSOR_COUNT
            || !offset.is_multiple_of(ALIGN)
        {
            return Err(BAD);
        }
        let length = u64::from(count) * u64::from(components) * u64::from(component_type.size());
        if offset < HEADER_BYTES || u64::from(offset) + length > self.bytes.len() as u64 {
            return Err(BAD);
        }
        Ok(AccessorView {
            component_type,
            components,
            count,
            bytes: &self.bytes[offset as usize..(u64::from(offset) + length) as usize],
        })
    }

    fn optional(&self, i: u32) -> Result<Option<AccessorView<'a>>, Refusal> {
        if i == NONE {
            Ok(None)
        } else {
            self.accessor(i).map(Some)
        }
    }

    /// The meshes, each with its name and its primitives.
    pub fn meshes(&self) -> Result<Vec<(&'a str, Vec<PrimitiveView<'a>>)>, Refusal> {
        let mut out = Vec::new();
        for m in 0..self.count(table::MESHES) {
            let name = self.name(
                self.word(table::MESHES, m, 0),
                self.word(table::MESHES, m, 1),
            )?;
            let first = self.word(table::MESHES, m, 2) as u64;
            let count = self.word(table::MESHES, m, 3) as u64;
            if first + count > self.count(table::PRIMITIVES) as u64 {
                return Err(BAD);
            }
            let mut primitives = Vec::new();
            for p in first as usize..(first + count) as usize {
                primitives.push(self.primitive(p)?);
            }
            out.push((name, primitives));
        }
        Ok(out)
    }

    fn primitive(&self, p: usize) -> Result<PrimitiveView<'a>, Refusal> {
        let w = |k| self.word(table::PRIMITIVES, p, k);
        let mode = Mode::from_u32(w(0)).ok_or(BAD)?;
        let restart = w(1) & PRIMITIVE_RESTART != 0;
        let indices = self.optional(w(2))?;
        let (first, count) = (w(3) as u64, w(4) as u64);
        if first + count > self.count(table::ATTRIBUTES) as u64 {
            return Err(BAD);
        }
        let mut attributes = Vec::new();
        for a in first as usize..(first + count) as usize {
            let w = |k| self.word(table::ATTRIBUTES, a, k);
            attributes.push((self.name(w(0), w(1))?, self.accessor(w(2))?));
        }
        let (first, count) = (w(5) as u64, w(6) as u64);
        if first + count > self.count(table::FEATURE_ID_SETS) as u64 {
            return Err(BAD);
        }
        let mut feature_ids = Vec::new();
        for f in first as usize..(first + count) as usize {
            let w = |k| self.word(table::FEATURE_ID_SETS, f, k);
            let property_table = (w(2) != NONE).then_some(w(2));
            if property_table.is_some_and(|t| t as usize >= self.count(table::PROPERTY_TABLES)) {
                return Err(BAD);
            }
            feature_ids.push(FeatureIdSetView {
                feature_count: w(0),
                attribute: self.optional(w(1))?,
                property_table,
                null_feature_id: (w(3) != NONE).then_some(w(3)),
                label: if w(5) == 0 {
                    None
                } else {
                    Some(self.name(w(4), w(5))?)
                },
            });
        }
        Ok(PrimitiveView {
            mode,
            restart,
            indices,
            attributes,
            feature_ids,
        })
    }

    /// Property table `t`'s source IDs (0.2): each row's ID in its source,
    /// U64, and their validity; `None` when the table has none.
    #[allow(clippy::type_complexity)]
    pub fn source_ids(
        &self,
        t: usize,
    ) -> Result<Option<(AccessorView<'a>, Option<AccessorView<'a>>)>, Refusal> {
        if t >= self.count(table::PROPERTY_TABLES) {
            return Err(BAD);
        }
        let w = |k| self.word(table::PROPERTY_TABLES, t, k);
        let rows = w(2);
        let Some(ids) = self.optional(w(5))? else {
            return if w(6) == NONE { Ok(None) } else { Err(BAD) };
        };
        let validity = self.optional(w(6))?;
        let bitmap = (rows as usize).div_ceil(8) as u32;
        if ids.component_type != ComponentType::U64
            || ids.components != 1
            || ids.count != rows
            || validity.is_some_and(|v| v.component_type != ComponentType::U8 || v.count != bitmap)
        {
            return Err(BAD);
        }
        Ok(Some((ids, validity)))
    }

    /// The property tables, each with its name, its rows and its properties.
    pub fn property_tables(&self) -> Result<Vec<TableView<'a>>, Refusal> {
        let mut out = Vec::new();
        for t in 0..self.count(table::PROPERTY_TABLES) {
            let w = |k| self.word(table::PROPERTY_TABLES, t, k);
            let name = self.name(w(0), w(1))?;
            let rows = w(2);
            self.source_ids(t)?;
            let (first, count) = (w(3) as u64, w(4) as u64);
            if first + count > self.count(table::PROPERTIES) as u64 {
                return Err(BAD);
            }
            let mut properties = Vec::new();
            for q in first as usize..(first + count) as usize {
                let w = |k| self.word(table::PROPERTIES, q, k);
                let kind = PropertyType::from_u32(w(2)).ok_or(BAD)?;
                let values = self.accessor(w(3))?;
                let offsets = self.optional(w(4))?;
                let validity = self.optional(w(5))?;
                let bitmap = (rows as usize).div_ceil(8) as u32;
                let fits = match kind {
                    PropertyType::Scalar => {
                        values.components == 1 && values.count == rows && offsets.is_none()
                    }
                    PropertyType::Boolean => {
                        values.component_type == ComponentType::U8
                            && values.count == bitmap
                            && offsets.is_none()
                    }
                    PropertyType::String => {
                        values.component_type == ComponentType::U8
                            && offsets.is_some_and(|o| {
                                o.component_type == ComponentType::U32
                                    && o.components == 1
                                    && u64::from(o.count) == u64::from(rows) + 1
                            })
                    }
                };
                let valid = validity
                    .is_none_or(|v| v.component_type == ComponentType::U8 && v.count == bitmap);
                if !fits || !valid {
                    return Err(BAD);
                }
                properties.push(PropertyView {
                    name: self.name(w(0), w(1))?,
                    kind,
                    values,
                    offsets,
                    validity,
                });
            }
            out.push((name, rows, properties));
        }
        Ok(out)
    }
}

impl AccessorView<'_> {
    /// Its components widened to f64, for tests and checks.
    pub fn to_f64(&self) -> Vec<f64> {
        let size = self.component_type.size() as usize;
        self.bytes
            .chunks_exact(size)
            .map(|c| match self.component_type {
                ComponentType::I8 => f64::from(c[0] as i8),
                ComponentType::U8 => f64::from(c[0]),
                ComponentType::I16 => f64::from(i16::from_le_bytes([c[0], c[1]])),
                ComponentType::U16 => f64::from(u16::from_le_bytes([c[0], c[1]])),
                ComponentType::I32 => f64::from(i32::from_le_bytes(c.try_into().unwrap())),
                ComponentType::U32 => f64::from(u32::from_le_bytes(c.try_into().unwrap())),
                ComponentType::I64 => i64::from_le_bytes(c.try_into().unwrap()) as f64,
                ComponentType::U64 => u64::from_le_bytes(c.try_into().unwrap()) as f64,
                ComponentType::F32 => f64::from(f32::from_le_bytes(c.try_into().unwrap())),
                ComponentType::F64 => f64::from_le_bytes(c.try_into().unwrap()),
            })
            .collect()
    }

    /// Its components as u32, for an unsigned integer accessor of at most 32 bits.
    pub fn to_u32(&self) -> Option<Vec<u32>> {
        match self.component_type {
            ComponentType::U8 | ComponentType::U16 | ComponentType::U32 => {
                Some(self.to_f64().into_iter().map(|v| v as u32).collect())
            }
            _ => None,
        }
    }
}
