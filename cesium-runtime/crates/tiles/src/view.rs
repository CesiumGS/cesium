//! Reads a tile table back, checking it first: the header's magic, version
//! and sizes, every column inside the table, every row reference inside
//! its column, and every string inside the strings. After [`TableView::new`]
//! succeeds, no accessor can read outside the table.

use cesium_decoded_tile::Refusal;

use crate::{
    ALIGN, COLUMN_COUNT, HEADER_BYTES, MAGIC, MAX_EXTENSIONS_BYTES, NONE, VERSION_MAJOR,
    VOLUME_BOX, VOLUME_REGION, VOLUME_SPHERE, column,
};

/// A checked tile table.
#[derive(Debug)]
pub struct TableView<'a> {
    bytes: &'a [u8],
    columns: [(usize, usize); COLUMN_COUNT],
}

/// A bounding volume's numbers, for each kind it gives.
#[derive(Debug, PartialEq)]
pub struct VolumeView {
    pub r#box: Option<[f64; 12]>,
    pub region: Option<[f64; 6]>,
    pub sphere: Option<[f64; 4]>,
}

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().expect("4 bytes"))
}

fn f64_at(bytes: &[u8], at: usize) -> f64 {
    f64::from_le_bytes(bytes[at..at + 8].try_into().expect("8 bytes"))
}

const BAD: Refusal = Refusal("not a tile table these readers read");

/// Each column's element size in bytes.
const SIZES: [usize; COLUMN_COUNT] = {
    let mut sizes = [4; COLUMN_COUNT];
    sizes[column::STRINGS] = 1;
    sizes[column::NUMBERS] = 8;
    sizes[column::TILE_GEOMETRIC_ERROR] = 8;
    sizes
};

impl<'a> TableView<'a> {
    /// Checks `bytes` as a tile table of this major version. Any bytes at
    /// all are refused or read, never a panic: the sizes are checked in
    /// u64, so a 32-bit target can't overflow them.
    pub fn new(bytes: &'a [u8]) -> Result<TableView<'a>, Refusal> {
        // This version's whole header, descriptors included, before any of
        // it is read.
        if bytes.len() < HEADER_BYTES as usize || u32_at(bytes, 0) != MAGIC {
            return Err(BAD);
        }
        if u16::from_le_bytes([bytes[4], bytes[5]]) != VERSION_MAJOR {
            return Err(Refusal("a tile table of another major version"));
        }
        let header = u64::from(u32_at(bytes, 8));
        let total = u64::from(u32_at(bytes, 12));
        let count = u64::from(u32_at(bytes, 28));
        if header < u64::from(HEADER_BYTES)
            || count < COLUMN_COUNT as u64
            || header < 64 + 8 * count
            || header > total
            || total != bytes.len() as u64
            || total % u64::from(ALIGN) != 0
        {
            return Err(BAD);
        }
        let mut columns = [(0, 0); COLUMN_COUNT];
        for (i, place) in columns.iter_mut().enumerate() {
            let offset = u64::from(u32_at(bytes, 64 + 8 * i));
            let n = u64::from(u32_at(bytes, 68 + 8 * i));
            // At most 2^32 · 8 + 2^32: no overflow in u64.
            let end = offset + n * SIZES[i] as u64;
            if offset < header || offset % u64::from(ALIGN) != 0 || end > total {
                return Err(BAD);
            }
            // Both fit in usize: `end` is within `bytes`.
            *place = (offset as usize, n as usize);
        }
        let view = TableView { bytes, columns };
        view.check()?;
        Ok(view)
    }

    fn count(&self, c: usize) -> usize {
        self.columns[c].1
    }

    fn u32(&self, c: usize, row: usize) -> u32 {
        u32_at(self.bytes, self.columns[c].0 + 4 * row)
    }

    fn f64(&self, c: usize, row: usize) -> f64 {
        f64_at(self.bytes, self.columns[c].0 + 8 * row)
    }

    fn check(&self) -> Result<(), Refusal> {
        let tiles = self.count(column::TILE_PARENT);
        let volumes = self.count(column::VOLUME_KINDS);
        let contents = self.count(column::CONTENT_URI);
        let implicits = self.count(column::IMPLICIT_SCHEME);
        let numbers = self.count(column::NUMBERS);
        let strings = self.count(column::STRINGS);
        let same = |cs: &[usize], n: usize| cs.iter().all(|&c| self.count(c) == n);
        if tiles == 0
            || !same(
                &(column::TILE_PARENT..=column::TILE_IMPLICIT).collect::<Vec<_>>(),
                tiles,
            )
            || !same(&[column::VOLUME_NUMBERS], volumes)
            || !same(
                &[column::CONTENT_URI_BYTES, column::CONTENT_VOLUME],
                contents,
            )
            || !same(
                &(column::IMPLICIT_SCHEME..=column::IMPLICIT_SUBTREES_BYTES).collect::<Vec<_>>(),
                implicits,
            )
            || self.count(column::REQUIRED_EXTENSION_BYTES)
                != self.count(column::REQUIRED_EXTENSION)
        {
            return Err(BAD);
        }
        let string = |offset: u32, length: u32| {
            offset == NONE || (offset as u64 + length as u64) <= strings as u64
        };
        let within = |value: u32, n: usize| value == NONE || (value as usize) < n;
        for at in [32, 40, 48] {
            if !string(u32_at(self.bytes, at), u32_at(self.bytes, at + 4)) {
                return Err(BAD);
            }
        }
        if u32_at(self.bytes, 48) != NONE
            && u64::from(u32_at(self.bytes, 52)) > MAX_EXTENSIONS_BYTES
        {
            return Err(Refusal(
                "a tile table's extensions past MAX_EXTENSIONS_BYTES",
            ));
        }
        for row in 0..tiles {
            let parent = self.u32(column::TILE_PARENT, row);
            // Breadth first: the root alone has no parent, and every parent
            // comes before its children, whose run follows every row before.
            if (row == 0) != (parent == NONE) || (row > 0 && parent as usize >= row) {
                return Err(BAD);
            }
            let first = self.u32(column::TILE_FIRST_CHILD, row);
            let children = self.u32(column::TILE_CHILD_COUNT, row) as u64;
            if (first == NONE) != (children == 0)
                || (first != NONE
                    && (first as usize <= row || first as u64 + children > tiles as u64))
            {
                return Err(BAD);
            }
            let first = self.u32(column::TILE_FIRST_CONTENT, row);
            let n = self.u32(column::TILE_CONTENT_COUNT, row) as u64;
            if (first == NONE) != (n == 0) || (first != NONE && first as u64 + n > contents as u64)
            {
                return Err(BAD);
            }
            let transform = self.u32(column::TILE_TRANSFORM, row);
            if transform != NONE && transform as u64 + 16 > numbers as u64 {
                return Err(BAD);
            }
            if (self.u32(column::TILE_VOLUME, row) as usize) >= volumes
                || !within(self.u32(column::TILE_REQUEST_VOLUME, row), volumes)
                || !within(self.u32(column::TILE_IMPLICIT, row), implicits)
            {
                return Err(BAD);
            }
        }
        // The child ranges are one partition of the rows after the root:
        // their counts sum to tiles − 1, and every row in a tile's range
        // names that tile as its parent. So each row is in exactly one
        // range, its parent's, and the check is linear in the tiles.
        let children: u64 = (0..tiles)
            .map(|row| u64::from(self.u32(column::TILE_CHILD_COUNT, row)))
            .sum();
        if children != tiles as u64 - 1 {
            return Err(BAD);
        }
        for row in 0..tiles {
            for child in self.children(row) {
                if self.u32(column::TILE_PARENT, child) as usize != row {
                    return Err(BAD);
                }
            }
        }
        for row in 0..volumes {
            let kinds = self.u32(column::VOLUME_KINDS, row);
            let need = [(VOLUME_BOX, 12), (VOLUME_REGION, 6), (VOLUME_SPHERE, 4)]
                .iter()
                .filter(|(k, _)| kinds & k != 0)
                .map(|(_, n)| n)
                .sum::<u64>();
            // A volume of only kinds this version doesn't know is refused:
            // it has no numbers a reader can use.
            if need == 0 || self.u32(column::VOLUME_NUMBERS, row) as u64 + need > numbers as u64 {
                return Err(BAD);
            }
        }
        for row in 0..contents {
            if !string(
                self.u32(column::CONTENT_URI, row),
                self.u32(column::CONTENT_URI_BYTES, row),
            ) || !within(self.u32(column::CONTENT_VOLUME, row), volumes)
            {
                return Err(BAD);
            }
        }
        for row in 0..implicits {
            if !string(
                self.u32(column::IMPLICIT_SUBTREES, row),
                self.u32(column::IMPLICIT_SUBTREES_BYTES, row),
            ) {
                return Err(BAD);
            }
        }
        for row in 0..self.count(column::REQUIRED_EXTENSION) {
            let offset = self.u32(column::REQUIRED_EXTENSION, row);
            if offset == NONE || !string(offset, self.u32(column::REQUIRED_EXTENSION_BYTES, row)) {
                return Err(BAD);
            }
        }
        Ok(())
    }

    fn string(&self, offset: u32, length: u32) -> Option<&'a str> {
        if offset == NONE {
            return None;
        }
        let start = self.columns[column::STRINGS].0 + offset as usize;
        // The runtime writes UTF-8; a table from elsewhere may not be.
        std::str::from_utf8(&self.bytes[start..start + length as usize]).ok()
    }

    /// How many tiles: rows `0 .. tiles()`, the root first.
    pub fn tiles(&self) -> usize {
        self.count(column::TILE_PARENT)
    }

    /// The tileset's geometric error; NaN when not given.
    pub fn geometric_error(&self) -> f64 {
        f64_at(self.bytes, 16)
    }

    /// The header's flags (`FLAG_*`).
    pub fn flags(&self) -> u32 {
        u32_at(self.bytes, 24)
    }

    fn header_string(&self, at: usize) -> Option<&'a str> {
        self.string(u32_at(self.bytes, at), u32_at(self.bytes, at + 4))
    }

    /// `asset.version`.
    pub fn asset_version(&self) -> Option<&'a str> {
        self.header_string(32)
    }

    /// `asset.gltfUpAxis`.
    pub fn gltf_up_axis(&self) -> Option<&'a str> {
        self.header_string(40)
    }

    /// The top-level `extensions`, as their JSON text.
    pub fn extensions(&self) -> Option<&'a str> {
        self.header_string(48)
    }

    /// The names in `extensionsRequired`.
    pub fn required_extensions(&self) -> Vec<&'a str> {
        (0..self.count(column::REQUIRED_EXTENSION))
            .filter_map(|row| {
                self.string(
                    self.u32(column::REQUIRED_EXTENSION, row),
                    self.u32(column::REQUIRED_EXTENSION_BYTES, row),
                )
            })
            .collect()
    }

    /// A tile's parent row; `None` for the root.
    pub fn parent(&self, tile: usize) -> Option<usize> {
        let p = self.u32(column::TILE_PARENT, tile);
        (p != NONE).then_some(p as usize)
    }

    /// A tile's children's rows.
    pub fn children(&self, tile: usize) -> std::ops::Range<usize> {
        let first = self.u32(column::TILE_FIRST_CHILD, tile);
        let n = self.u32(column::TILE_CHILD_COUNT, tile) as usize;
        if first == NONE {
            0..0
        } else {
            first as usize..first as usize + n
        }
    }

    /// A tile's refinement flag (`REFINE_*`, 0 for its parent's).
    pub fn refine(&self, tile: usize) -> u32 {
        self.u32(column::TILE_FLAGS, tile) & 3
    }

    /// A tile's geometric error; NaN when not given.
    pub fn tile_geometric_error(&self, tile: usize) -> f64 {
        self.f64(column::TILE_GEOMETRIC_ERROR, tile)
    }

    /// A tile's transform, column-major, as written.
    pub fn transform(&self, tile: usize) -> Option<[f64; 16]> {
        let at = self.u32(column::TILE_TRANSFORM, tile);
        (at != NONE).then(|| std::array::from_fn(|i| self.f64(column::NUMBERS, at as usize + i)))
    }

    fn volume_row(&self, row: u32) -> Option<VolumeView> {
        if row == NONE {
            return None;
        }
        let kinds = self.u32(column::VOLUME_KINDS, row as usize);
        let mut at = self.u32(column::VOLUME_NUMBERS, row as usize) as usize;
        let mut take = |kind: u32, n: usize| {
            (kinds & kind != 0).then(|| {
                let values: Vec<f64> = (0..n).map(|i| self.f64(column::NUMBERS, at + i)).collect();
                at += n;
                values
            })
        };
        Some(VolumeView {
            r#box: take(VOLUME_BOX, 12).map(|v| v.try_into().expect("12")),
            region: take(VOLUME_REGION, 6).map(|v| v.try_into().expect("6")),
            sphere: take(VOLUME_SPHERE, 4).map(|v| v.try_into().expect("4")),
        })
    }

    /// A tile's bounding volume.
    pub fn volume(&self, tile: usize) -> VolumeView {
        self.volume_row(self.u32(column::TILE_VOLUME, tile))
            .expect("every tile has one, checked")
    }

    /// A tile's viewer request volume.
    pub fn request_volume(&self, tile: usize) -> Option<VolumeView> {
        self.volume_row(self.u32(column::TILE_REQUEST_VOLUME, tile))
    }

    /// A tile's contents' rows.
    pub fn contents(&self, tile: usize) -> std::ops::Range<usize> {
        let first = self.u32(column::TILE_FIRST_CONTENT, tile);
        let n = self.u32(column::TILE_CONTENT_COUNT, tile) as usize;
        if first == NONE {
            0..0
        } else {
            first as usize..first as usize + n
        }
    }

    /// A content's URI.
    pub fn content_uri(&self, content: usize) -> Option<&'a str> {
        self.string(
            self.u32(column::CONTENT_URI, content),
            self.u32(column::CONTENT_URI_BYTES, content),
        )
    }

    /// A content's bounding volume.
    pub fn content_volume(&self, content: usize) -> Option<VolumeView> {
        self.volume_row(self.u32(column::CONTENT_VOLUME, content))
    }

    /// A tile's implicit tiling: (scheme, subtree levels, available levels,
    /// subtrees' URI template).
    pub fn implicit(&self, tile: usize) -> Option<(u32, u32, u32, Option<&'a str>)> {
        let row = self.u32(column::TILE_IMPLICIT, tile);
        (row != NONE).then(|| {
            let row = row as usize;
            (
                self.u32(column::IMPLICIT_SCHEME, row),
                self.u32(column::IMPLICIT_SUBTREE_LEVELS, row),
                self.u32(column::IMPLICIT_AVAILABLE_LEVELS, row),
                self.string(
                    self.u32(column::IMPLICIT_SUBTREES, row),
                    self.u32(column::IMPLICIT_SUBTREES_BYTES, row),
                ),
            )
        })
    }
}
