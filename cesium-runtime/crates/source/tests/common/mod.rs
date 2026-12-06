//! Writers for the readers' tests (CS-1798): MVT tiles and PMTiles archives
//! made here, from the specifications, never downloaded. The recorded tile
//! and archive in `fixtures/` are written by these (`tests/fixtures.rs`).
#![allow(dead_code)]

use cesium_source::gzip;
use cesium_source::pmtiles::tile_id;
use cesium_source::{Need, TileKey};

// --- Protobuf ---------------------------------------------------------------

pub fn varint(out: &mut Vec<u8>, mut v: u64) {
    while v >= 0x80 {
        out.push((v as u8) | 0x80);
        v >>= 7;
    }
    out.push(v as u8);
}

pub fn field_varint(out: &mut Vec<u8>, number: u32, v: u64) {
    varint(out, u64::from(number) << 3);
    varint(out, v);
}

pub fn field_bytes(out: &mut Vec<u8>, number: u32, bytes: &[u8]) {
    varint(out, (u64::from(number) << 3) | 2);
    varint(out, bytes.len() as u64);
    out.extend_from_slice(bytes);
}

pub fn packed(values: &[u32]) -> Vec<u8> {
    let mut out = Vec::new();
    for &v in values {
        varint(&mut out, u64::from(v));
    }
    out
}

// --- MVT --------------------------------------------------------------------

/// A value in a layer's value list.
#[derive(Clone, Debug, PartialEq)]
pub enum V {
    S(&'static str),
    Text(String),
    F(f32),
    D(f64),
    I(i64),
    U(u64),
    Z(i64),
    B(bool),
}

pub fn value_bytes(v: &V) -> Vec<u8> {
    let mut out = Vec::new();
    match v {
        V::S(s) => field_bytes(&mut out, 1, s.as_bytes()),
        V::Text(s) => field_bytes(&mut out, 1, s.as_bytes()),
        V::F(x) => {
            out.push((2 << 3) | 5);
            out.extend_from_slice(&x.to_le_bytes());
        }
        V::D(x) => {
            out.push((3 << 3) | 1);
            out.extend_from_slice(&x.to_le_bytes());
        }
        V::I(x) => field_varint(&mut out, 4, *x as u64),
        V::U(x) => field_varint(&mut out, 5, *x),
        V::Z(x) => field_varint(&mut out, 6, ((x << 1) ^ (x >> 63)) as u64),
        V::B(x) => field_varint(&mut out, 7, u64::from(*x)),
    }
    out
}

pub const POINT: u64 = 1;
pub const LINESTRING: u64 = 2;
pub const POLYGON: u64 = 3;

#[derive(Clone, Debug, Default)]
pub struct Feature {
    pub id: Option<u64>,
    pub kind: u64,
    pub tags: Vec<u32>,
    pub geometry: Vec<u32>,
}

#[derive(Clone, Debug)]
pub struct Layer {
    pub name: &'static str,
    pub version: u64,
    pub extent: Option<u32>,
    pub keys: Vec<&'static str>,
    pub values: Vec<V>,
    pub features: Vec<Feature>,
}

impl Layer {
    pub fn new(name: &'static str) -> Layer {
        Layer {
            name,
            version: 2,
            extent: None,
            keys: Vec::new(),
            values: Vec::new(),
            features: Vec::new(),
        }
    }
}

pub fn feature_bytes(f: &Feature) -> Vec<u8> {
    let mut out = Vec::new();
    if let Some(id) = f.id {
        field_varint(&mut out, 1, id);
    }
    if !f.tags.is_empty() {
        field_bytes(&mut out, 2, &packed(&f.tags));
    }
    field_varint(&mut out, 3, f.kind);
    if !f.geometry.is_empty() {
        field_bytes(&mut out, 4, &packed(&f.geometry));
    }
    out
}

pub fn layer_bytes(l: &Layer) -> Vec<u8> {
    let mut out = Vec::new();
    field_varint(&mut out, 15, l.version);
    field_bytes(&mut out, 1, l.name.as_bytes());
    for f in &l.features {
        field_bytes(&mut out, 2, &feature_bytes(f));
    }
    for k in &l.keys {
        field_bytes(&mut out, 3, k.as_bytes());
    }
    for v in &l.values {
        field_bytes(&mut out, 4, &value_bytes(v));
    }
    if let Some(e) = l.extent {
        field_varint(&mut out, 5, u64::from(e));
    }
    out
}

pub fn tile_bytes(layers: &[Layer]) -> Vec<u8> {
    let mut out = Vec::new();
    for l in layers {
        field_bytes(&mut out, 3, &layer_bytes(l));
    }
    out
}

pub fn command(id: u32, count: u32) -> u32 {
    (id & 7) | (count << 3)
}

pub fn zz(v: i64) -> u32 {
    ((v << 1) ^ (v >> 63)) as u32
}

/// A geometry's commands from its parts, as the spec encodes them: for
/// points, one MoveTo of every point; for lines, MoveTo then LineTo per
/// line; for polygons, MoveTo, LineTo and ClosePath per ring.
pub fn encode(kind: u64, parts: &[Vec<(i64, i64)>]) -> Vec<u32> {
    let mut out = Vec::new();
    let (mut cx, mut cy) = (0i64, 0i64);
    let mut delta = |out: &mut Vec<u32>, (x, y): (i64, i64)| {
        out.push(zz(x - cx));
        out.push(zz(y - cy));
        cx = x;
        cy = y;
    };
    if kind == POINT {
        let all: Vec<_> = parts.iter().flatten().copied().collect();
        out.push(command(1, all.len() as u32));
        for p in all {
            delta(&mut out, p);
        }
        return out;
    }
    for part in parts {
        out.push(command(1, 1));
        delta(&mut out, part[0]);
        out.push(command(2, (part.len() - 1) as u32));
        for &p in &part[1..] {
            delta(&mut out, p);
        }
        if kind == POLYGON {
            out.push(command(7, 1));
        }
    }
    out
}

/// A feature with its geometry from parts.
pub fn feature(id: Option<u64>, kind: u64, tags: &[u32], parts: &[Vec<(i64, i64)>]) -> Feature {
    Feature {
        id,
        kind,
        tags: tags.to_vec(),
        geometry: encode(kind, parts),
    }
}

/// The recorded tile's key: a level-10 tile, somewhere in the middle latitudes.
pub const KEY: TileKey = TileKey {
    level: 10,
    x: 301,
    y: 385,
};

/// The sample tile's layers: points, lines and polygons (one with a hole and
/// one a multipolygon), every value kind, a key with mixed values, a key one
/// feature names twice, ids on some features, and a feature of unknown type.
pub fn sample() -> Vec<Layer> {
    let mut places = Layer::new("places");
    places.keys = vec!["name", "rank", "capital", "population", "mixed"];
    places.values = vec![
        V::S("Harbor"), // 0
        V::S("Ridge"),  // 1
        V::I(-3),       // 2
        V::Z(7),        // 3
        V::B(true),     // 4
        V::B(false),    // 5
        V::U(u64::MAX), // 6: past i64::MAX
        V::U(12),       // 7
        V::F(1.5),      // 8
        V::S("north"),  // 9
    ];
    places.features = vec![
        feature(
            Some(10),
            POINT,
            &[0, 0, 1, 2, 2, 4, 3, 6, 4, 8],
            &[vec![(100, 200)]],
        ),
        feature(
            Some(11),
            POINT,
            &[0, 1, 1, 3, 2, 5, 3, 7, 4, 9, 0, 0],
            &[vec![(4000, 4100), (-50, 30)]],
        ),
        feature(None, POINT, &[1, 3], &[vec![(2048, 2048)]]),
    ];

    let mut roads = Layer::new("roads");
    roads.extent = Some(512);
    roads.keys = vec!["class", "lanes", "width"];
    roads.values = vec![V::S("primary"), V::I(2), V::D(7.25), V::F(3.5)];
    roads.features = vec![
        feature(
            Some(1),
            LINESTRING,
            &[0, 0, 1, 1, 2, 2],
            &[vec![(0, 0), (256, 100), (520, 300)]],
        ),
        feature(
            Some(2),
            LINESTRING,
            &[2, 3],
            &[
                vec![(10, 10), (20, 20)],
                vec![(30, 400), (300, 410), (310, 500)],
            ],
        ),
        Feature {
            id: Some(3),
            kind: 0,
            tags: vec![0, 0],
            geometry: Vec::new(),
        },
    ];

    let mut water = Layer::new("water");
    water.keys = vec!["kind"];
    water.values = vec![V::S("lake"), V::S("pond")];
    water.features = vec![
        feature(
            None,
            POLYGON,
            &[0, 0],
            &[
                vec![(100, 100), (1000, 100), (1000, 1000), (100, 1000)], // exterior: positive area, Y down
                vec![(400, 400), (400, 600), (600, 600), (600, 400)],     // hole
            ],
        ),
        feature(
            None,
            POLYGON,
            &[0, 1],
            &[
                vec![(2000, 2000), (2500, 2000), (2500, 2500)],
                vec![(3000, 3000), (3500, 3000), (3500, 3500)],
            ],
        ),
    ];
    vec![places, roads, water]
}

/// The second recorded tile's layers, for the archive's other key.
pub fn neighbor() -> Vec<Layer> {
    let mut l = Layer::new("places");
    l.keys = vec!["name"];
    l.values = vec![V::S("Cove")];
    l.features = vec![feature(Some(20), POINT, &[0, 0], &[vec![(10, 10)]])];
    vec![l]
}

// --- PMTiles ----------------------------------------------------------------

/// A directory entry: tile ID, offset, length, run length.
pub type Entry = (u64, u64, u32, u32);

/// A directory's bytes, as the specification lays them out, uncompressed.
pub fn directory(entries: &[Entry]) -> Vec<u8> {
    let mut out = Vec::new();
    varint(&mut out, entries.len() as u64);
    let mut last = 0;
    for e in entries {
        varint(&mut out, e.0 - last);
        last = e.0;
    }
    for e in entries {
        varint(&mut out, u64::from(e.3));
    }
    for e in entries {
        varint(&mut out, u64::from(e.2));
    }
    for (i, e) in entries.iter().enumerate() {
        if i > 0 && e.1 == entries[i - 1].1 + u64::from(entries[i - 1].2) {
            varint(&mut out, 0);
        } else {
            varint(&mut out, e.1 + 1);
        }
    }
    out
}

pub struct Archive {
    pub bytes: Vec<u8>,
    pub leaf_offset: u64,
    pub data_offset: u64,
}

/// A PMTiles archive of `tiles` (any order; tiles with the same bytes at
/// consecutive IDs share one run). With `leaf_size`, the entries go in leaf
/// directories of that many, and the root points to them. `gzip`: the
/// directories and tiles are gzip'd.
pub fn archive(tiles: &[(TileKey, Vec<u8>)], leaf_size: Option<usize>, gzip_on: bool) -> Archive {
    let mut tiles: Vec<(u64, Vec<u8>)> = tiles
        .iter()
        .map(|(k, b)| {
            (
                tile_id(*k).unwrap(),
                if gzip_on {
                    gzip::compress(b)
                } else {
                    b.clone()
                },
            )
        })
        .collect();
    tiles.sort_by_key(|t| t.0);
    let mut data = Vec::new();
    let mut entries: Vec<Entry> = Vec::new();
    for (id, bytes) in &tiles {
        if let Some(last) = entries.last_mut() {
            let same = data[last.1 as usize..last.1 as usize + last.2 as usize] == bytes[..];
            if same && last.0 + u64::from(last.3) == *id {
                last.3 += 1;
                continue;
            }
        }
        entries.push((*id, data.len() as u64, bytes.len() as u32, 1));
        data.extend_from_slice(bytes);
    }
    let pack = |d: Vec<u8>| if gzip_on { gzip::compress(&d) } else { d };
    let (root, leaves) = match leaf_size {
        None => (pack(directory(&entries)), Vec::new()),
        Some(n) => {
            let mut leaves = Vec::new();
            let mut root = Vec::new();
            for chunk in entries.chunks(n) {
                let leaf = pack(directory(chunk));
                root.push((chunk[0].0, leaves.len() as u64, leaf.len() as u32, 0));
                leaves.extend_from_slice(&leaf);
            }
            (pack(directory(&root)), leaves)
        }
    };
    let metadata = pack(br#"{"vector_layers":[]}"#.to_vec());
    let root_offset = 127u64;
    let metadata_offset = root_offset + root.len() as u64;
    let leaf_offset = metadata_offset + metadata.len() as u64;
    let data_offset = leaf_offset + leaves.len() as u64;
    let mut h = b"PMTiles".to_vec();
    h.push(3);
    for v in [
        root_offset,
        root.len() as u64,
        metadata_offset,
        metadata.len() as u64,
        leaf_offset,
        leaves.len() as u64,
        data_offset,
        data.len() as u64,
        tiles.len() as u64,
        entries.len() as u64,
        entries.len() as u64,
    ] {
        h.extend_from_slice(&v.to_le_bytes());
    }
    let c = if gzip_on { 2 } else { 1 };
    // clustered, internal compression, tile compression, tile type (MVT),
    // min zoom, max zoom; bounds, center zoom and center.
    h.extend_from_slice(&[1, c, c, 1, 0, 14]);
    for v in [-1_800_000_000i32, -850_511_287, 1_800_000_000, 850_511_287] {
        h.extend_from_slice(&v.to_le_bytes());
    }
    h.push(0);
    h.extend_from_slice(&0i32.to_le_bytes());
    h.extend_from_slice(&0i32.to_le_bytes());
    assert_eq!(h.len(), 127);
    let mut bytes = h;
    bytes.extend_from_slice(&root);
    bytes.extend_from_slice(&metadata);
    bytes.extend_from_slice(&leaves);
    bytes.extend_from_slice(&data);
    Archive {
        bytes,
        leaf_offset,
        data_offset,
    }
}

/// The host's fetch of a range need from bytes in memory; a range past the
/// end gives what there is, as an HTTP range request does.
pub fn fetch(bytes: &[u8], need: &Need) -> Vec<u8> {
    match *need {
        Need::Range { start, length, .. } => {
            let start = start.min(bytes.len() as u64) as usize;
            let end = (start as u64)
                .saturating_add(length)
                .min(bytes.len() as u64) as usize;
            bytes[start..end].to_vec()
        }
        _ => panic!("a range need"),
    }
}

/// A seeded generator for mutations.
pub struct Rng(pub u64);

impl Rng {
    pub fn next(&mut self) -> u64 {
        // xorshift64*
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_f491_4f6c_dd1d)
    }

    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }

    /// `bytes` with a few random changes: flipped bits, changed bytes, a
    /// cut, or a run copied over another place.
    pub fn mutate(&mut self, bytes: &[u8]) -> Vec<u8> {
        let mut out = bytes.to_vec();
        for _ in 0..1 + self.below(4) {
            if out.is_empty() {
                break;
            }
            let at = self.below(out.len());
            match self.below(4) {
                0 => out[at] ^= 1 << self.below(8),
                1 => out[at] = self.next() as u8,
                2 => out.truncate(at),
                _ => {
                    let from = self.below(out.len());
                    let n = self.below(16).min(out.len() - from).min(out.len() - at);
                    let run = out[from..from + n].to_vec();
                    out[at..at + n].copy_from_slice(&run);
                }
            }
        }
        out
    }
}
