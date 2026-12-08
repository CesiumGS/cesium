//! Tileset JSON in, a tile table out, read back field for field through
//! `TableView`; and the refusals, each fixed text.

use cesium_3d_tiles::{
    FLAG_ASCII, MAX_TILES, NONE, REFINE_ADD, REFINE_REPLACE, SCHEME_OCTREE, TableView, TileTable,
    VERSION_MAJOR, VERSION_MINOR, decode_tileset,
};
use cesium_decoded_tile::{Budget, Refusal};

fn decode(json: &str) -> Result<TileTable, Refusal> {
    decode_tileset(json.as_bytes(), &mut Budget::job())
}

const TILESET: &str = r#"{
  "asset": {"version": "1.1", "gltfUpAxis": "Z"},
  "geometricError": 500,
  "extensionsRequired": ["3DTILES_content_gltf", "EXT_x"],
  "extensions": {"3DTILES_ellipsoid": {"body": "MOON", "radii": [1737400, 1737400, 1737400]}},
  "root": {
    "boundingVolume": {"region": [-1.3, 0.6, -1.2, 0.7, 0, 100]},
    "geometricError": 100,
    "refine": "add",
    "transform": [1,0,0,0, 0,1,0,0, 0,0,1,0, 10,20,30,1],
    "content": {"uri": "root.b3dm", "boundingVolume": {"sphere": [0, 0, 0, 5]}},
    "children": [
      {
        "boundingVolume": {"box": [0,0,0, 1,0,0, 0,1,0, 0,0,1]},
        "geometricError": 10,
        "viewerRequestVolume": {"sphere": [1, 2, 3, 4]},
        "children": [
          {"boundingVolume": {"sphere": [0,0,0,1]}, "geometricError": 0, "content": {"url": "deep.glb"}}
        ]
      },
      {
        "boundingVolume": {"box": [0,0,0, 2,0,0, 0,2,0, 0,0,2], "sphere": [0,0,0,3]},
        "refine": "REPLACE",
        "contents": [{"uri": "a.glb"}, {"uri": "b.glb"}]
      },
      {
        "boundingVolume": {"box": [0,0,0, 1,0,0, 0,1,0, 0,0,1, 99]},
        "geometricError": 5,
        "refine": "Sideways",
        "implicitTiling": {"subdivisionScheme": "OCTREE", "subtreeLevels": 3, "availableLevels": 6, "subtrees": {"uri": "s/{level}/{x}/{y}/{z}.subtree"}},
        "content": {"uri": "c/{level}/{x}/{y}/{z}.glb"}
      }
    ]
  }
}"#;

#[test]
fn flattens_a_tree_breadth_first_with_every_field() {
    let table = decode(TILESET).unwrap();
    let bytes = table.as_bytes();
    assert_eq!(&bytes[0..4], b"CRTT");
    assert_eq!(u16::from_le_bytes([bytes[4], bytes[5]]), VERSION_MAJOR);
    assert_eq!(u16::from_le_bytes([bytes[6], bytes[7]]), VERSION_MINOR);
    assert_eq!(table.len() % 8, 0);
    let view = TableView::new(bytes).unwrap();

    assert_eq!(view.geometric_error(), 500.0);
    assert_eq!(view.asset_version(), Some("1.1"));
    assert_eq!(view.gltf_up_axis(), Some("Z"));
    assert_eq!(
        view.extensions(),
        Some(r#"{"3DTILES_ellipsoid": {"body": "MOON", "radii": [1737400, 1737400, 1737400]}}"#)
    );
    assert_eq!(
        view.required_extensions(),
        ["3DTILES_content_gltf", "EXT_x"]
    );
    assert_eq!(view.flags() & FLAG_ASCII, FLAG_ASCII);

    // Rows: 0 root; 1, 2, 3 its children; 4 the first child's child.
    assert_eq!(view.tiles(), 5);
    assert_eq!(view.parent(0), None);
    assert_eq!(view.children(0), 1..4);
    assert_eq!(view.children(1), 4..5);
    assert_eq!(view.children(2), 0..0);
    assert_eq!(view.parent(4), Some(1));

    assert_eq!(view.refine(0), REFINE_ADD);
    assert_eq!(view.refine(1), 0);
    assert_eq!(view.refine(2), REFINE_REPLACE);
    assert_eq!(view.refine(3), 0, "another word inherits");
    assert_eq!(view.tile_geometric_error(0), 100.0);
    assert!(view.tile_geometric_error(2).is_nan());
    assert_eq!(
        view.transform(0),
        Some([
            1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 10., 20., 30., 1.
        ])
    );
    assert_eq!(view.transform(1), None);

    let root = view.volume(0);
    assert_eq!(root.region, Some([-1.3, 0.6, -1.2, 0.7, 0.0, 100.0]));
    assert_eq!((root.r#box, root.sphere), (None, None));
    let both = view.volume(2);
    assert!(both.r#box.is_some() && both.sphere == Some([0., 0., 0., 3.]));
    assert_eq!(view.volume(3).r#box.unwrap()[11], 1.0, "the first 12 of 13");
    assert_eq!(
        view.request_volume(1).unwrap().sphere,
        Some([1., 2., 3., 4.])
    );
    assert_eq!(view.request_volume(0), None);

    assert_eq!(view.contents(0).len(), 1);
    let c = view.contents(0).start;
    assert_eq!(view.content_uri(c), Some("root.b3dm"));
    assert_eq!(
        view.content_volume(c).unwrap().sphere,
        Some([0., 0., 0., 5.])
    );
    assert_eq!(
        view.content_uri(view.contents(4).start),
        Some("deep.glb"),
        "`url`, 1.0's"
    );
    let two: Vec<_> = view.contents(2).map(|c| view.content_uri(c)).collect();
    assert_eq!(two, [Some("a.glb"), Some("b.glb")]);
    assert_eq!(view.contents(1), 0..0);

    assert_eq!(
        view.implicit(3),
        Some((SCHEME_OCTREE, 3, 6, Some("s/{level}/{x}/{y}/{z}.subtree")))
    );
    assert_eq!(view.implicit(0), None);
}

#[test]
fn reads_the_extension_forms_of_multiple_contents_and_implicit_tiling() {
    let table = decode(
        r#"{"root": {"boundingVolume": {"sphere": [0,0,0,1]},
          "extensions": {
            "3DTILES_multiple_contents": {"content": [{"uri": "x.glb"}]},
            "3DTILES_implicit_tiling": {"subdivisionScheme": "QUADTREE"}
          }}}"#,
    )
    .unwrap();
    let view = TableView::new(table.as_bytes()).unwrap();
    assert_eq!(view.content_uri(view.contents(0).start), Some("x.glb"));
    assert_eq!(view.implicit(0).map(|i| i.0), Some(1));
    assert!(view.geometric_error().is_nan());
}

#[test]
fn reads_text_as_a_text_decoder_does() {
    // A byte-order mark goes; invalid UTF-8 is U+FFFD; the strings column
    // isn't ASCII then.
    let mut bytes = b"\xEF\xBB\xBF".to_vec();
    bytes.extend_from_slice(
        b"{\"root\": {\"boundingVolume\": {\"sphere\": [0,0,0,1]}, \"content\": {\"uri\": \"a\xFFb.glb\"}}}",
    );
    let table = decode_tileset(&bytes, &mut Budget::job()).unwrap();
    let view = TableView::new(table.as_bytes()).unwrap();
    assert_eq!(view.content_uri(0), Some("a\u{FFFD}b.glb"));
    assert_eq!(view.flags() & FLAG_ASCII, 0);
}

#[test]
fn null_reads_as_absent_as_in_the_old_path() {
    let table = decode(
        r#"{"geometricError": null, "root": {"boundingVolume": {"sphere": [0,0,0,1], "box": null},
           "refine": null, "transform": null, "children": null, "content": null,
           "viewerRequestVolume": null, "geometricError": null}}"#,
    )
    .unwrap();
    let view = TableView::new(table.as_bytes()).unwrap();
    assert_eq!(view.tiles(), 1);
    assert!(view.geometric_error().is_nan());
    assert_eq!(view.transform(0), None);
    assert_eq!(view.volume(0).r#box, None);
    assert_eq!(view.contents(0), 0..0);
}

#[test]
fn refuses_what_it_cant_flatten_with_fixed_text() {
    for (json, why) in [
        ("[]", "tileset JSON isn't an object"),
        ("{}", "tileset JSON has no root tile"),
        (r#"{"root": {}}"#, "tile has no supported bounding volume"),
        (
            r#"{"root": {"boundingVolume": {"cylinder": [1]}}}"#,
            "tile has no supported bounding volume",
        ),
        (
            r#"{"root": {"boundingVolume": {"box": [1, 2]}}}"#,
            "a bounding volume's box, region or sphere isn't an array of enough numbers",
        ),
        (
            r#"{"root": {"boundingVolume": {"sphere": [0, 0, "0", 1]}}}"#,
            "a bounding volume's box, region or sphere isn't an array of enough numbers",
        ),
        (
            r#"{"root": {"boundingVolume": {"sphere": [0,0,0,1]}, "transform": [1, 0]}}"#,
            "a tile's transform isn't an array of 16 numbers",
        ),
        (
            r#"{"root": {"boundingVolume": {"sphere": [0,0,0,1]}, "refine": 1}}"#,
            "a tile's refine isn't a string",
        ),
        (
            r#"{"root": {"boundingVolume": {"sphere": [0,0,0,1]}, "geometricError": "5"}}"#,
            "a geometricError isn't a number",
        ),
        (
            r#"{"root": {"boundingVolume": {"sphere": [0,0,0,1]}, "children": {}}}"#,
            "a tile's children aren't an array",
        ),
        (
            r#"{"root": {"boundingVolume": {"sphere": [0,0,0,1]}, "children": [1]}}"#,
            "a tile's child isn't an object",
        ),
        (
            r#"{"root": {"boundingVolume": {"sphere": [0,0,0,1]}, "content": {"uri": 7}}}"#,
            "a content's uri isn't a string",
        ),
        (r#"{"root": "#, "tileset JSON: ends early"),
    ] {
        assert_eq!(decode(json).unwrap_err(), Refusal(why), "{json}");
    }
}

#[test]
fn a_wide_tree_keeps_each_run_of_children_together() {
    // 1 + 50 + 50 × 4 tiles: every parent's children are one run.
    let leaf = r#"{"boundingVolume": {"sphere": [0,0,0,1]}, "content": {"uri": "l.glb"}}"#;
    let mid = format!(
        r#"{{"boundingVolume": {{"sphere": [0,0,0,2]}}, "children": [{}]}}"#,
        [leaf; 4].join(",")
    );
    let json = format!(
        r#"{{"root": {{"boundingVolume": {{"sphere": [0,0,0,3]}}, "children": [{}]}}}}"#,
        vec![mid.as_str(); 50].join(",")
    );
    let table = decode(&json).unwrap();
    let view = TableView::new(table.as_bytes()).unwrap();
    assert_eq!(view.tiles(), 251);
    for row in 0..view.tiles() {
        for child in view.children(row) {
            assert_eq!(view.parent(child), Some(row));
        }
    }
    assert_eq!(view.children(1), 51..55);
    assert_eq!(view.children(50), 247..251);
}

#[test]
fn refuses_a_tree_past_max_tiles_before_allocating_for_it() {
    // MAX_TILES is far beyond a test's room; a small budget stands in for
    // it, refused as the tree grows.
    let leaf = r#"{"boundingVolume": {"sphere": [0,0,0,1]}}"#;
    let json = format!(
        r#"{{"root": {{"boundingVolume": {{"sphere": [0,0,0,3]}}, "children": [{}]}}}}"#,
        vec![leaf; 10_000].join(",")
    );
    let mut budget = Budget::new(64 * 1024);
    assert_eq!(
        decode_tileset(json.as_bytes(), &mut budget).unwrap_err(),
        Refusal("past the job's byte budget (JOB_BYTES)")
    );
    assert!(MAX_TILES <= u64::from(NONE));
}

#[test]
fn a_table_from_elsewhere_is_checked_before_it_is_read() {
    let table = decode(TILESET).unwrap();
    let good = table.as_bytes().to_vec();
    assert!(TableView::new(&good).is_ok());
    // Another magic, another major, a cut table, and each column's offset
    // pointed past the end.
    let mut bad = good.clone();
    bad[0] = b'X';
    assert!(TableView::new(&bad).is_err());
    let mut bad = good.clone();
    bad[4] = 9;
    assert_eq!(
        TableView::new(&bad).unwrap_err(),
        Refusal("a tile table of another major version")
    );
    assert!(TableView::new(&good[..good.len() - 8]).is_err());
    for column in 0..25 {
        let mut bad = good.clone();
        let at = 64 + 8 * column;
        bad[at..at + 4].copy_from_slice(&(good.len() as u32).to_le_bytes());
        let empty = u32::from_le_bytes(good[at + 4..at + 8].try_into().unwrap()) == 0;
        assert_eq!(TableView::new(&bad).is_err(), !empty, "column {column}");
    }
    // A child that names a parent after it.
    let parents = u32::from_le_bytes(good[64 + 16..64 + 20].try_into().unwrap()) as usize;
    let mut bad = good.clone();
    bad[parents + 4..parents + 8].copy_from_slice(&3u32.to_le_bytes());
    assert!(TableView::new(&bad).is_err());
}

/// A u32 of `bytes` at `at`, and one written there.
fn get(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap())
}
fn set(bytes: &mut [u8], at: usize, value: u32) {
    bytes[at..at + 4].copy_from_slice(&value.to_le_bytes());
}

#[test]
fn a_table_shorter_than_its_header_is_refused_not_read() {
    // The review's case: 64 bytes that claim a 264-byte header, 25 columns
    // and a total of 64. The descriptors would be past the end.
    let mut bytes = vec![0u8; 64];
    bytes[0..4].copy_from_slice(b"CRTT");
    set(&mut bytes, 8, 264);
    set(&mut bytes, 12, 64);
    set(&mut bytes, 28, 25);
    assert!(TableView::new(&bytes).is_err());
    // Every length up to the header's, from a real table's first bytes.
    let good = decode(TILESET).unwrap().as_bytes().to_vec();
    for n in 0..264 {
        let mut cut = good[..n].to_vec();
        if n >= 16 {
            set(&mut cut, 12, n as u32);
        }
        assert!(TableView::new(&cut).is_err(), "{n} bytes");
    }
}

#[test]
fn child_ranges_partition_the_rows_after_the_root() {
    // TILESET's rows: the root's children are 1, 2 and 3; row 1's is 4.
    let good = decode(TILESET).unwrap().as_bytes().to_vec();
    let first = get(&good, 64 + 8 * 3) as usize;
    let count = get(&good, 64 + 8 * 4) as usize;
    assert_eq!(get(&good, count + 4), 1);
    // Row 2 claims row 4 as well: every row is still in its parent's
    // range, but the counts sum to 5 for 4 rows after the root.
    let mut bad = good.clone();
    set(&mut bad, first + 4 * 2, 4);
    set(&mut bad, count + 4 * 2, 1);
    assert!(TableView::new(&bad).is_err());
    // Row 2 takes row 4 from row 1: the sum holds, but row 4's parent is 1.
    set(&mut bad, first + 4, NONE);
    set(&mut bad, count + 4, 0);
    assert!(TableView::new(&bad).is_err());
}

#[test]
fn refuses_top_level_extensions_past_their_cap() {
    let cap = cesium_3d_tiles::MAX_EXTENSIONS_BYTES as usize;
    let tileset = |extensions: &str| {
        format!(
            r#"{{"extensions": {extensions}, "root": {{"boundingVolume": {{"sphere": [0,0,0,1]}}}}}}"#
        )
    };
    // `{"a":"…"}` is 8 bytes around its string.
    let at = tileset(&format!(r#"{{"a":"{}"}}"#, "x".repeat(cap - 8)));
    let view_ok = decode(&at).unwrap();
    assert_eq!(
        TableView::new(view_ok.as_bytes())
            .unwrap()
            .extensions()
            .unwrap()
            .len(),
        cap
    );
    let past = tileset(&format!(r#"{{"a":"{}"}}"#, "x".repeat(cap - 7)));
    assert_eq!(
        decode(&past).unwrap_err(),
        Refusal("tileset JSON's top-level extensions past MAX_EXTENSIONS_BYTES")
    );
}

/// Every accessor of a checked table, on every row: none may panic.
fn read_all(view: &TableView) {
    let _ = (view.asset_version(), view.gltf_up_axis(), view.extensions());
    let _ = (
        view.required_extensions(),
        view.geometric_error(),
        view.flags(),
    );
    for tile in 0..view.tiles() {
        let _ = (
            view.parent(tile),
            view.refine(tile),
            view.tile_geometric_error(tile),
        );
        let _ = (
            view.transform(tile),
            view.volume(tile),
            view.request_volume(tile),
        );
        let _ = view.implicit(tile);
        for child in view.children(tile) {
            assert_eq!(view.parent(child), Some(tile));
        }
        for content in view.contents(tile) {
            let _ = (view.content_uri(content), view.content_volume(content));
        }
    }
}

#[test]
fn truncated_and_mutated_tables_are_refused_or_read_never_a_panic() {
    // Deterministic: a seeded generator over the decoder's own tables.
    let tables = [
        decode(TILESET).unwrap().as_bytes().to_vec(),
        decode(r#"{"root": {"boundingVolume": {"sphere": [0,0,0,1]}}}"#)
            .unwrap()
            .as_bytes()
            .to_vec(),
    ];
    let mut state = 0x2545_f491_4f6c_dd1du64;
    let mut next = |n: usize| {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        (state % n as u64) as usize
    };
    let (mut read, mut refused) = (0, 0);
    for round in 0..20_000 {
        let good = &tables[round % tables.len()];
        let mut bytes = good.clone();
        for _ in 0..1 + next(3) {
            match next(4) {
                0 => {
                    let n = next(bytes.len() + 1);
                    bytes.truncate(n);
                    if n >= 16 {
                        // Keep the stated total in step sometimes.
                        if next(2) == 0 {
                            set(&mut bytes, 12, n as u32);
                        }
                    }
                }
                1 if !bytes.is_empty() => {
                    let at = next(bytes.len());
                    bytes[at] = next(256) as u8;
                }
                _ if bytes.len() >= 4 => {
                    let at = next(bytes.len() / 4) * 4;
                    let len = good.len() as u32;
                    let values = [
                        0,
                        1,
                        2,
                        3,
                        4,
                        8,
                        25,
                        64,
                        264,
                        len,
                        len - 8,
                        0x7fff_ffff,
                        NONE,
                    ];
                    set(&mut bytes, at, values[next(values.len())]);
                }
                _ => {}
            }
        }
        match TableView::new(&bytes) {
            Ok(view) => {
                read_all(&view);
                read += 1;
            }
            Err(_) => refused += 1,
        }
    }
    // Both outcomes are reached, so the mutations exercise the checks.
    assert!(
        read > 100 && refused > 100,
        "read {read}, refused {refused}"
    );
}
