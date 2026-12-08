//! Tileset JSON flattened into the tile table: the tree in breadth-first
//! order, so each tile's children are one run of rows, and every field the
//! engine reads in a column of its own. `README.md` is the format's text.

use std::borrow::Cow;

use cesium_decoded_tile::{Budget, Refusal};

use crate::json::{self, OUT_OF_MEMORY, Object, Value, reserve};
use crate::{
    ALIGN, COLUMN_COUNT, HEADER_BYTES, MAGIC, MAX_EXTENSIONS_BYTES, MAX_TILES, MAX_TILESET_BYTES,
    NONE, REFINE_ADD, REFINE_REPLACE, SCHEME_OCTREE, SCHEME_QUADTREE, VERSION_MAJOR, VERSION_MINOR,
    VOLUME_BOX, VOLUME_REGION, VOLUME_SPHERE, column,
};

/// A tile table: one buffer, aligned to 8, that never moves once made.
pub struct TileTable {
    words: Box<[u64]>,
    bytes: usize,
}

impl TileTable {
    /// The table's bytes.
    pub fn as_bytes(&self) -> &[u8] {
        // SAFETY: `words` holds `bytes / 8` initialized u64s, and any bytes
        // of a u64 are valid u8s; the slice borrows `self`.
        unsafe { std::slice::from_raw_parts(self.words.as_ptr().cast::<u8>(), self.bytes) }
    }

    fn bytes_mut(&mut self) -> &mut [u8] {
        // SAFETY: as `as_bytes`, mutably, through the unique borrow of `self`.
        unsafe { std::slice::from_raw_parts_mut(self.words.as_mut_ptr().cast::<u8>(), self.bytes) }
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

impl std::fmt::Debug for TileTable {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("TileTable")
            .field("bytes", &self.bytes)
            .finish()
    }
}

/// Parses tileset JSON and flattens it into a tile table, or refuses it.
/// Every allocation is charged to `budget` before it is made, by the
/// capacity it reserves. The input itself is the caller's: a host that
/// copies it in charges that copy (`cesium_runtime_tileset_decode` does).
pub fn decode_tileset(input: &[u8], budget: &mut Budget) -> Result<TileTable, Refusal> {
    if input.len() as u64 > MAX_TILESET_BYTES {
        return Err(Refusal("tileset JSON past MAX_TILESET_BYTES"));
    }
    // As a TextDecoder reads it: a leading byte-order mark dropped, and
    // invalid UTF-8 replaced by U+FFFD.
    let input = input.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(input);
    let text = lossy(input, budget)?;
    let value = json::parse(&text, budget)?;
    let Some(tileset) = value.as_object() else {
        return Err(Refusal("tileset JSON isn't an object"));
    };
    Flattener::new(&text, budget).flatten(tileset)
}

/// `input` as UTF-8, invalid sequences replaced by U+FFFD as
/// `String::from_utf8_lossy` does; a copy only when one is replaced, at
/// its exact length, charged first.
fn lossy<'a>(input: &'a [u8], budget: &mut Budget) -> Result<Cow<'a, str>, Refusal> {
    if let Ok(text) = std::str::from_utf8(input) {
        return Ok(Cow::Borrowed(text));
    }
    const REPLACEMENT: &str = "\u{FFFD}";
    let length: usize = input
        .utf8_chunks()
        .map(|c| {
            c.valid().len()
                + if c.invalid().is_empty() {
                    0
                } else {
                    REPLACEMENT.len()
                }
        })
        .sum();
    budget.charge(length as u64)?;
    let mut out = String::new();
    out.try_reserve_exact(length).map_err(|_| OUT_OF_MEMORY)?;
    for chunk in input.utf8_chunks() {
        out.push_str(chunk.valid());
        if !chunk.invalid().is_empty() {
            out.push_str(REPLACEMENT);
        }
    }
    Ok(Cow::Owned(out))
}

/// Pushes `x` onto `v`, charging any growth of its room first.
fn put<T>(v: &mut Vec<T>, x: T, budget: &mut Budget) -> Result<(), Refusal> {
    reserve(v, 1, budget)?;
    v.push(x);
    Ok(())
}

/// A string's place in the strings column: (offset, length), or `NONE`
/// twice for none.
type StringRef = (u32, u32);
const NO_STRING: StringRef = (NONE, NONE);

struct Flattener<'t, 'b> {
    text: &'t str,
    budget: &'b mut Budget,
    strings: Vec<u8>,
    numbers: Vec<f64>,
    tiles: Tiles,
    volume_kinds: Vec<u32>,
    volume_numbers: Vec<u32>,
    content_uri: Vec<StringRef>,
    content_volume: Vec<u32>,
    implicit_scheme: Vec<u32>,
    implicit_subtree_levels: Vec<u32>,
    implicit_available_levels: Vec<u32>,
    implicit_subtrees: Vec<StringRef>,
    required: Vec<StringRef>,
}

#[derive(Default)]
struct Tiles {
    parent: Vec<u32>,
    first_child: Vec<u32>,
    child_count: Vec<u32>,
    flags: Vec<u32>,
    geometric_error: Vec<f64>,
    transform: Vec<u32>,
    volume: Vec<u32>,
    request_volume: Vec<u32>,
    first_content: Vec<u32>,
    content_count: Vec<u32>,
    implicit: Vec<u32>,
}

/// `n` numbers from `value`, when it is an array of at least `n` numbers;
/// the first `n` of a longer one, as the engine's old path read them.
fn numbers<'v>(value: &'v Value, n: usize) -> Option<impl Iterator<Item = f64> + 'v> {
    let Value::Array(items) = value else {
        return None;
    };
    if items.len() < n || !items[..n].iter().all(|v| matches!(v, Value::Number(_))) {
        return None;
    }
    Some(items[..n].iter().map(|v| match v {
        Value::Number(x) => *x,
        _ => unreachable!("checked above"),
    }))
}

/// Whether a member is there: present and not null (the old path's `??`
/// and truthiness read null as absent).
fn given<'v, 'a>(object: &'v Object<'a>, key: &str) -> Option<&'v Value<'a>> {
    match object.get(key) {
        None | Some(Value::Null) => None,
        Some(value) => Some(value),
    }
}

impl<'t, 'b> Flattener<'t, 'b> {
    fn new(text: &'t str, budget: &'b mut Budget) -> Self {
        Flattener {
            text,
            budget,
            strings: Vec::new(),
            numbers: Vec::new(),
            tiles: Tiles::default(),
            volume_kinds: Vec::new(),
            volume_numbers: Vec::new(),
            content_uri: Vec::new(),
            content_volume: Vec::new(),
            implicit_scheme: Vec::new(),
            implicit_subtree_levels: Vec::new(),
            implicit_available_levels: Vec::new(),
            implicit_subtrees: Vec::new(),
            required: Vec::new(),
        }
    }

    fn string(&mut self, text: &str) -> Result<StringRef, Refusal> {
        let offset = self.strings.len() as u64;
        let length = text.len() as u64;
        if offset + length >= u64::from(NONE) {
            return Err(Refusal("tileset JSON's strings past 4 GiB"));
        }
        reserve(&mut self.strings, text.len(), self.budget)?;
        self.strings.extend_from_slice(text.as_bytes());
        Ok((offset as u32, length as u32))
    }

    fn number_run(&mut self, values: impl Iterator<Item = f64>, n: usize) -> Result<u32, Refusal> {
        let at = self.numbers.len();
        if at + n >= NONE as usize {
            return Err(Refusal("tileset JSON's numbers past MAX_TILES' room"));
        }
        reserve(&mut self.numbers, n, self.budget)?;
        self.numbers.extend(values);
        Ok(at as u32)
    }

    /// A bounding volume's row, or `None` when the object names no kind
    /// the table carries (box, region, sphere). A kind present with too
    /// few numbers, or with something other than numbers, is refused.
    fn volume(&mut self, value: &Value) -> Result<Option<u32>, Refusal> {
        let Some(object) = value.as_object() else {
            return Ok(None);
        };
        let start = self.numbers.len() as u32;
        let mut kinds = 0;
        for (key, kind, n) in [
            ("box", VOLUME_BOX, 12),
            ("region", VOLUME_REGION, 6),
            ("sphere", VOLUME_SPHERE, 4),
        ] {
            // The old path tested each kind for truthiness: null, false, 0
            // and "" are absent there too.
            match object.get(key) {
                None | Some(Value::Null | Value::Bool(false)) => continue,
                Some(Value::Number(x)) if *x == 0.0 => continue,
                Some(Value::String(s)) if s.is_empty() => continue,
                Some(v) => {
                    let Some(values) = numbers(v, n) else {
                        return Err(Refusal(
                            "a bounding volume's box, region or sphere isn't an array of enough numbers",
                        ));
                    };
                    self.number_run(values, n)?;
                    kinds |= kind;
                }
            }
        }
        if kinds == 0 {
            return Ok(None);
        }
        put(&mut self.volume_kinds, kinds, self.budget)?;
        put(&mut self.volume_numbers, start, self.budget)?;
        Ok(Some(self.volume_kinds.len() as u32 - 1))
    }

    fn flatten(mut self, tileset: &Object) -> Result<TileTable, Refusal> {
        let Some(root) = tileset.get("root").and_then(Value::as_object) else {
            return Err(Refusal("tileset JSON has no root tile"));
        };

        // The tileset's own fields.
        let geometric_error = match given(tileset, "geometricError") {
            None => f64::NAN,
            Some(Value::Number(x)) => *x,
            Some(_) => return Err(Refusal("a geometricError isn't a number")),
        };
        let mut version = NO_STRING;
        let mut up_axis = NO_STRING;
        if let Some(asset) = tileset.get("asset").and_then(Value::as_object) {
            if let Some(Value::String(s)) = asset.get("version") {
                version = self.string(s)?;
            }
            if let Some(Value::String(s)) = asset.get("gltfUpAxis") {
                up_axis = self.string(s)?;
            }
        }
        // The top-level extensions, as their text in the input: what
        // `JSON.parse` of the whole file would have made of them.
        let mut extensions = NO_STRING;
        if let Some(Value::Object(object)) = tileset.get("extensions") {
            // A viewer parses this text on its main thread, so it is bounded.
            if object.span.len() as u64 > MAX_EXTENSIONS_BYTES {
                return Err(Refusal(
                    "tileset JSON's top-level extensions past MAX_EXTENSIONS_BYTES",
                ));
            }
            let text = self.text;
            extensions = self.string(&text[object.span.clone()])?;
        }
        if let Some(Value::Array(names)) = tileset.get("extensionsRequired") {
            for name in names {
                if let Value::String(s) = name {
                    let reference = self.string(s)?;
                    put(&mut self.required, reference, self.budget)?;
                }
            }
        }

        // The tree, breadth first: row i's children are added as row i is
        // read, so they are one run of rows after every row before them.
        let mut rows: Vec<&Object> = Vec::new();
        put(&mut rows, root, self.budget)?;
        put(&mut self.tiles.parent, NONE, self.budget)?;
        let mut i = 0;
        while i < rows.len() {
            let tile = rows[i];
            let first = rows.len();
            let mut count = 0u32;
            match given(tile, "children") {
                None => {}
                Some(Value::Array(children)) => {
                    for child in children {
                        let Some(child) = child.as_object() else {
                            return Err(Refusal("a tile's child isn't an object"));
                        };
                        if rows.len() as u64 >= MAX_TILES {
                            return Err(Refusal("tileset JSON past MAX_TILES tiles"));
                        }
                        put(&mut rows, child, self.budget)?;
                        put(&mut self.tiles.parent, i as u32, self.budget)?;
                        count += 1;
                    }
                }
                Some(_) => return Err(Refusal("a tile's children aren't an array")),
            }
            let first = if count == 0 { NONE } else { first as u32 };
            put(&mut self.tiles.first_child, first, self.budget)?;
            put(&mut self.tiles.child_count, count, self.budget)?;
            self.tile(tile)?;
            i += 1;
        }
        self.write(geometric_error, version, up_axis, extensions)
    }

    /// Row by row, every field of one tile.
    fn tile(&mut self, tile: &Object) -> Result<(), Refusal> {
        let refine = match given(tile, "refine") {
            None => 0,
            Some(Value::String(s)) if s.eq_ignore_ascii_case("ADD") && s.len() == 3 => REFINE_ADD,
            Some(Value::String(s)) if s.eq_ignore_ascii_case("REPLACE") && s.len() == 7 => {
                REFINE_REPLACE
            }
            // Another string inherits its parent's, as in the old path.
            Some(Value::String(_)) => 0,
            Some(_) => return Err(Refusal("a tile's refine isn't a string")),
        };
        put(&mut self.tiles.flags, refine, self.budget)?;

        let geometric_error = match given(tile, "geometricError") {
            None => f64::NAN,
            Some(Value::Number(x)) => *x,
            Some(_) => return Err(Refusal("a geometricError isn't a number")),
        };
        put(
            &mut self.tiles.geometric_error,
            geometric_error,
            self.budget,
        )?;

        let transform = match tile.get("transform") {
            // Absent where the old path's truthiness test fails.
            None | Some(Value::Null | Value::Bool(false)) => NONE,
            Some(Value::Number(x)) if *x == 0.0 => NONE,
            Some(Value::String(s)) if s.is_empty() => NONE,
            Some(v) => {
                let Some(values) = numbers(v, 16) else {
                    return Err(Refusal("a tile's transform isn't an array of 16 numbers"));
                };
                self.number_run(values, 16)?
            }
        };
        put(&mut self.tiles.transform, transform, self.budget)?;

        let volume = match given(tile, "boundingVolume") {
            Some(v) => self.volume(v)?,
            None => None,
        };
        let Some(volume) = volume else {
            return Err(Refusal("tile has no supported bounding volume"));
        };
        put(&mut self.tiles.volume, volume, self.budget)?;

        let request = match given(tile, "viewerRequestVolume") {
            Some(v) => self.volume(v)?.unwrap_or(NONE),
            None => NONE,
        };
        put(&mut self.tiles.request_volume, request, self.budget)?;

        // 3D Tiles 1.1's `contents`, or 1.0's extension of it (whose
        // earlier drafts named its list `content`); `content` alone when a
        // tile gives it.
        let extensions = tile.get("extensions").and_then(Value::as_object);
        let first = self.content_uri.len() as u32;
        if let Some(content) = given(tile, "content") {
            self.content(content)?;
        } else {
            let multiple = extensions
                .and_then(|e| e.get("3DTILES_multiple_contents"))
                .and_then(Value::as_object);
            let list = given(tile, "contents")
                .or_else(|| multiple.and_then(|m| given(m, "contents")))
                .or_else(|| multiple.and_then(|m| given(m, "content")));
            match list {
                None => {}
                Some(Value::Array(contents)) => {
                    for content in contents {
                        self.content(content)?;
                    }
                }
                Some(_) => return Err(Refusal("a tile's contents aren't an array")),
            }
        }
        let count = self.content_uri.len() as u32 - first;
        let first = if count == 0 { NONE } else { first };
        put(&mut self.tiles.first_content, first, self.budget)?;
        put(&mut self.tiles.content_count, count, self.budget)?;

        let implicit = given(tile, "implicitTiling")
            .or_else(|| extensions.and_then(|e| given(e, "3DTILES_implicit_tiling")));
        let implicit = match implicit {
            None => NONE,
            Some(v) => self.implicit(v)?,
        };
        put(&mut self.tiles.implicit, implicit, self.budget)?;
        Ok(())
    }

    fn content(&mut self, value: &Value) -> Result<(), Refusal> {
        let Some(content) = value.as_object() else {
            return Err(Refusal("a tile's content isn't an object"));
        };
        let uri = match given(content, "uri").or_else(|| given(content, "url")) {
            None => NO_STRING,
            Some(Value::String(s)) => self.string(s)?,
            Some(_) => return Err(Refusal("a content's uri isn't a string")),
        };
        let volume = match given(content, "boundingVolume") {
            Some(v) => self.volume(v)?.unwrap_or(NONE),
            None => NONE,
        };
        put(&mut self.content_uri, uri, self.budget)?;
        put(&mut self.content_volume, volume, self.budget)?;
        Ok(())
    }

    /// An implicit tiling's row. Its fields are kept when they have their
    /// types (0 or `NONE` otherwise): the engine reads only that a tile has
    /// one, and CS-272 reads the rest.
    fn implicit(&mut self, value: &Value) -> Result<u32, Refusal> {
        let object = value.as_object();
        let field = |key: &str| object.and_then(|o| o.get(key));
        let scheme = match field("subdivisionScheme") {
            Some(Value::String(s)) if s == "QUADTREE" => SCHEME_QUADTREE,
            Some(Value::String(s)) if s == "OCTREE" => SCHEME_OCTREE,
            _ => 0,
        };
        let whole = |v: Option<&Value>| match v {
            Some(Value::Number(x)) if x.fract() == 0.0 && *x >= 0.0 && *x < f64::from(NONE) => {
                *x as u32
            }
            _ => 0,
        };
        let subtree_levels = whole(field("subtreeLevels"));
        let available_levels = whole(field("availableLevels"));
        let subtrees = match field("subtrees")
            .and_then(Value::as_object)
            .and_then(|s| s.get("uri"))
        {
            Some(Value::String(s)) => self.string(s)?,
            _ => NO_STRING,
        };
        put(&mut self.implicit_scheme, scheme, self.budget)?;
        put(
            &mut self.implicit_subtree_levels,
            subtree_levels,
            self.budget,
        )?;
        put(
            &mut self.implicit_available_levels,
            available_levels,
            self.budget,
        )?;
        put(&mut self.implicit_subtrees, subtrees, self.budget)?;
        Ok(self.implicit_scheme.len() as u32 - 1)
    }

    fn write(
        self,
        geometric_error: f64,
        version: StringRef,
        up_axis: StringRef,
        extensions: StringRef,
    ) -> Result<TileTable, Refusal> {
        let ascii = self.strings.is_ascii();
        let t = &self.tiles;
        // In the column order of `column`.
        let columns: [Column; COLUMN_COUNT] = [
            Column::Bytes(&self.strings),
            Column::F64(&self.numbers),
            Column::U32(&t.parent),
            Column::U32(&t.first_child),
            Column::U32(&t.child_count),
            Column::U32(&t.flags),
            Column::F64(&t.geometric_error),
            Column::U32(&t.transform),
            Column::U32(&t.volume),
            Column::U32(&t.request_volume),
            Column::U32(&t.first_content),
            Column::U32(&t.content_count),
            Column::U32(&t.implicit),
            Column::U32(&self.volume_kinds),
            Column::U32(&self.volume_numbers),
            Column::Offsets(&self.content_uri),
            Column::Lengths(&self.content_uri),
            Column::U32(&self.content_volume),
            Column::U32(&self.implicit_scheme),
            Column::U32(&self.implicit_subtree_levels),
            Column::U32(&self.implicit_available_levels),
            Column::Offsets(&self.implicit_subtrees),
            Column::Lengths(&self.implicit_subtrees),
            Column::Offsets(&self.required),
            Column::Lengths(&self.required),
        ];
        debug_assert_eq!(column::REQUIRED_EXTENSION_BYTES + 1, COLUMN_COUNT);

        let align = |n: u64| n.div_ceil(u64::from(ALIGN)) * u64::from(ALIGN);
        let mut places = [(0u32, 0u32); COLUMN_COUNT];
        let mut end = u64::from(HEADER_BYTES);
        for (place, c) in places.iter_mut().zip(&columns) {
            end = align(end);
            *place = (end as u32, c.count() as u32);
            end += c.bytes();
            if end > u64::from(u32::MAX) {
                return Err(Refusal("a tile table past 4 GiB"));
            }
        }
        let total = align(end);
        self.budget.charge(total)?;
        let mut words = Vec::new();
        words
            .try_reserve_exact((total / 8) as usize)
            .map_err(|_| Refusal("out of memory"))?;
        words.resize((total / 8) as usize, 0u64);
        let mut table = TileTable {
            words: words.into_boxed_slice(),
            bytes: total as usize,
        };
        let out = table.bytes_mut();
        let mut put = |at: usize, bytes: &[u8]| out[at..at + bytes.len()].copy_from_slice(bytes);
        put(0, &MAGIC.to_le_bytes());
        put(4, &VERSION_MAJOR.to_le_bytes());
        put(6, &VERSION_MINOR.to_le_bytes());
        put(8, &HEADER_BYTES.to_le_bytes());
        put(12, &(total as u32).to_le_bytes());
        put(16, &geometric_error.to_le_bytes());
        put(24, &u32::from(ascii).to_le_bytes());
        put(28, &(COLUMN_COUNT as u32).to_le_bytes());
        for (at, (offset, length)) in [(32, version), (40, up_axis), (48, extensions)] {
            put(at, &offset.to_le_bytes());
            put(at + 4, &length.to_le_bytes());
        }
        for (i, (offset, count)) in places.iter().enumerate() {
            put(64 + 8 * i, &offset.to_le_bytes());
            put(68 + 8 * i, &count.to_le_bytes());
        }
        for ((offset, _), c) in places.iter().zip(&columns) {
            c.write(&mut out[*offset as usize..]);
        }
        Ok(table)
    }
}

enum Column<'a> {
    Bytes(&'a [u8]),
    U32(&'a [u32]),
    F64(&'a [f64]),
    /// The offsets of string references, as u32s.
    Offsets(&'a [StringRef]),
    /// Their lengths, as u32s.
    Lengths(&'a [StringRef]),
}

impl Column<'_> {
    fn count(&self) -> usize {
        match self {
            Column::Bytes(v) => v.len(),
            Column::U32(v) => v.len(),
            Column::F64(v) => v.len(),
            Column::Offsets(v) | Column::Lengths(v) => v.len(),
        }
    }

    fn bytes(&self) -> u64 {
        match self {
            Column::Bytes(v) => v.len() as u64,
            Column::U32(v) => 4 * v.len() as u64,
            Column::F64(v) => 8 * v.len() as u64,
            Column::Offsets(v) | Column::Lengths(v) => 4 * v.len() as u64,
        }
    }

    fn write(&self, out: &mut [u8]) {
        match self {
            Column::Bytes(v) => out[..v.len()].copy_from_slice(v),
            Column::U32(v) => {
                for (chunk, x) in out.as_chunks_mut::<4>().0.iter_mut().zip(v.iter()) {
                    chunk.copy_from_slice(&x.to_le_bytes());
                }
            }
            Column::F64(v) => {
                for (chunk, x) in out.as_chunks_mut::<8>().0.iter_mut().zip(v.iter()) {
                    chunk.copy_from_slice(&x.to_le_bytes());
                }
            }
            Column::Offsets(v) => {
                for (chunk, x) in out.as_chunks_mut::<4>().0.iter_mut().zip(v.iter()) {
                    chunk.copy_from_slice(&x.0.to_le_bytes());
                }
            }
            Column::Lengths(v) => {
                for (chunk, x) in out.as_chunks_mut::<4>().0.iter_mut().zip(v.iter()) {
                    chunk.copy_from_slice(&x.1.to_le_bytes());
                }
            }
        }
    }
}
