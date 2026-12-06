//! The MVT reader (CS-1798) on tiles written here: a host opens a source by
//! URL template, asks for a tile and reads it back field for field; then the
//! refusals of hostile tiles, each within a stated limit, and a seeded run
//! of mutated tiles that must refuse or decode, never panic.

mod common;

use cesium_decoded_tile::{
    Budget, ComponentType, EPSG_4979, Mode, Placement, PropertyType, PropertyView, Refusal,
    TileView,
};
use cesium_math::Ellipsoid;
use cesium_source::mvt::{self, KIND, MAX_MVT_BYTES, decode_mvt};
use cesium_source::{Need, Step, TileKey, TileStep, gzip, reader};
use common::*;

fn decode(bytes: &[u8]) -> Result<cesium_decoded_tile::DecodedTile, Refusal> {
    decode_mvt(KEY, bytes, &mut Budget::job())
}

/// Longitude and latitude of tile units, by Web Mercator's inverse with
/// the standard library's functions (the reader uses the math crate's).
fn expected_degrees(key: TileKey, extent: f64, px: f64, py: f64) -> [f64; 2] {
    let n = f64::from(1u32 << key.level);
    let fx = (f64::from(key.x) + px / extent) / n;
    let fy = (f64::from(key.y) + py / extent) / n;
    let lat = (std::f64::consts::PI * (1.0 - 2.0 * fy))
        .sinh()
        .atan()
        .to_degrees();
    [fx * 360.0 - 180.0, lat]
}

fn bits(p: &PropertyView) -> Option<Vec<bool>> {
    p.validity.map(|v| {
        (0..v.bytes.len() * 8)
            .map(|i| v.bytes[i / 8] & (1 << (i % 8)) != 0)
            .collect()
    })
}

fn texts(p: &PropertyView) -> Vec<String> {
    let offsets = p.offsets.unwrap().to_u32().unwrap();
    offsets
        .windows(2)
        .map(|w| String::from_utf8(p.values.bytes[w[0] as usize..w[1] as usize].to_vec()).unwrap())
        .collect()
}

fn u64s(p: &PropertyView) -> Vec<u64> {
    p.values
        .bytes
        .chunks(8)
        .map(|c| u64::from_le_bytes(c.try_into().unwrap()))
        .collect()
}

fn i64s(p: &PropertyView) -> Vec<i64> {
    p.values
        .bytes
        .chunks(8)
        .map(|c| i64::from_le_bytes(c.try_into().unwrap()))
        .collect()
}

/// U64s, little-endian.
fn ids_of(bytes: &[u8]) -> Vec<u64> {
    bytes
        .chunks(8)
        .map(|c| u64::from_le_bytes(c.try_into().unwrap()))
        .collect()
}

/// The first `rows` bits of a bitmap.
fn first_bits(bytes: &[u8], rows: usize) -> Vec<bool> {
    (0..rows)
        .map(|i| bytes[i / 8] & (1 << (i % 8)) != 0)
        .collect()
}

/// The first `rows` bits of a validity, or `None`.
fn validity(p: &PropertyView, rows: usize) -> Option<Vec<bool>> {
    bits(p).map(|mut b| {
        b.truncate(rows);
        b
    })
}

#[test]
fn a_host_opens_a_template_asks_for_a_tile_and_reads_it_back_field_for_field() {
    let r = reader(KIND).unwrap();
    let mut budget = Budget::job();
    let Step::Ready { index } = r.open(&[], &mut budget).unwrap() else {
        panic!("an MVT source is ready at open");
    };
    let TileStep::Tile(needs) = r.tile(&index, KEY, &mut budget).unwrap() else {
        panic!("a tile's needs");
    };
    assert_eq!(
        needs,
        vec![Need::Tile {
            resource: 0,
            key: KEY
        }]
    );
    let bytes = tile_bytes(&sample());
    let tile = r.decode(&index, KEY, &[&bytes], &mut budget).unwrap();
    let view = TileView::parse(tile.as_bytes()).unwrap();

    // The origin: the tile's center at height 0.
    let n = f64::from(1u32 << KEY.level);
    let center_lat = (std::f64::consts::PI * (1.0 - 2.0 * (f64::from(KEY.y) + 0.5) / n))
        .sinh()
        .atan()
        .to_degrees();
    let center = [
        (f64::from(KEY.x) + 0.5) / n * 360.0 - 180.0,
        center_lat,
        0.0,
    ];
    let placement = Placement::at_degrees(Ellipsoid::WGS84, center).unwrap();
    for (o, p) in view.origin.iter().zip(placement.origin()) {
        assert!((o - p).abs() < 1e-6, "origin");
    }
    assert_eq!(view.source_crs, EPSG_4979);

    let meshes = view.meshes().unwrap();
    let tables = view.property_tables().unwrap();
    let names: Vec<&str> = meshes.iter().map(|m| m.0).collect();
    assert_eq!(names, ["places", "roads", "water"]);
    assert_eq!(
        tables.iter().map(|t| (t.0, t.1)).collect::<Vec<_>>(),
        [("places", 3), ("roads", 3), ("water", 2)]
    );

    // Geometry: each layer's vertices, feature IDs and indices, and every
    // position checked against Web Mercator's inverse.
    let layers = sample();
    type Expected = (Mode, Vec<(i64, i64)>, Vec<u32>, Option<Vec<u32>>);
    let expect: [Expected; 3] = [
        (
            Mode::Points,
            vec![(100, 200), (4000, 4100), (-50, 30), (2048, 2048)],
            vec![0, 1, 1, 2],
            None,
        ),
        (
            Mode::LineStrip,
            vec![
                (0, 0),
                (256, 100),
                (520, 300),
                (10, 10),
                (20, 20),
                (30, 400),
                (300, 410),
                (310, 500),
            ],
            vec![0, 0, 0, 1, 1, 1, 1, 1],
            Some(vec![0, 1, 2, u32::MAX, 3, 4, u32::MAX, 5, 6, 7]),
        ),
        (
            Mode::LineLoop,
            vec![
                (100, 100),
                (1000, 100),
                (1000, 1000),
                (100, 1000),
                (400, 400),
                (400, 600),
                (600, 600),
                (600, 400),
                (2000, 2000),
                (2500, 2000),
                (2500, 2500),
                (3000, 3000),
                (3500, 3000),
                (3500, 3500),
            ],
            vec![0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1],
            Some(vec![
                0,
                1,
                2,
                3,
                u32::MAX,
                4,
                5,
                6,
                7,
                u32::MAX,
                8,
                9,
                10,
                u32::MAX,
                11,
                12,
                13,
            ]),
        ),
    ];
    for (l, (mode, vertices, ids, indices)) in expect.iter().enumerate() {
        let (_, primitives) = &meshes[l];
        assert_eq!(primitives.len(), 1);
        let p = &primitives[0];
        assert_eq!(p.mode, *mode);
        assert_eq!(p.restart, indices.is_some());
        assert_eq!(p.indices.map(|i| i.to_u32().unwrap()), *indices);
        let semantic = |s: &str| p.attributes.iter().find(|(n, _)| *n == s).unwrap().1;
        let (position, source, feature) = (
            semantic("POSITION"),
            semantic("_SOURCE_POSITION"),
            semantic("_FEATURE_ID_0"),
        );
        assert_eq!(
            (position.component_type, position.components),
            (ComponentType::F32, 3)
        );
        assert_eq!(
            (source.component_type, source.components),
            (ComponentType::F64, 3)
        );
        assert_eq!(feature.to_u32().unwrap(), *ids);
        let positions = position.to_f64();
        let sources = source.to_f64();
        let extent = f64::from(layers[l].extent.unwrap_or(4096));
        assert_eq!(position.count as usize, vertices.len());
        for (v, &(px, py)) in vertices.iter().enumerate() {
            let s = [sources[3 * v], sources[3 * v + 1], sources[3 * v + 2]];
            let [lon, lat] = expected_degrees(KEY, extent, px as f64, py as f64);
            assert!(
                (s[0] - lon).abs() < 1e-9 && (s[1] - lat).abs() < 1e-9 && s[2] == 0.0,
                "vertex {v} of layer {l}"
            );
            let offset = placement.offset_degrees(s).unwrap();
            for c in 0..3 {
                // The reader's center comes from the math crate's functions,
                // which may differ from the standard library's in the last
                // bits: within a millimeter.
                assert!((positions[3 * v + c] - f64::from(offset[c])).abs() < 1e-3);
            }
        }
        assert_eq!(p.feature_ids.len(), 1);
        assert_eq!(p.feature_ids[0].property_table, Some(l as u32));
        assert_eq!(p.feature_ids[0].feature_count, tables[l].1);
    }

    // The places table: the features' ids in the table's source IDs, then a
    // column for every key in key order.
    let (ids, id_validity) = view.source_ids(0).unwrap().unwrap();
    assert_eq!(ids.component_type, ComponentType::U64);
    assert_eq!(ids_of(&ids.bytes), [10, 11, 0]);
    assert_eq!(
        first_bits(id_validity.unwrap().bytes, 3),
        [true, true, false]
    );
    let props = &tables[0].2;
    let names: Vec<&str> = props.iter().map(|p| p.name).collect();
    assert_eq!(names, ["name", "rank", "capital", "population", "mixed"]);
    assert_eq!(props[0].kind, PropertyType::String);
    // A feature that names a key twice: the first value counts.
    assert_eq!(texts(&props[0]), ["Harbor", "Ridge", ""]);
    assert_eq!(validity(&props[0], 3), Some(vec![true, true, false]));
    assert_eq!(
        (props[1].kind, props[1].values.component_type),
        (PropertyType::Scalar, ComponentType::I64)
    );
    assert_eq!(i64s(&props[1]), [-3, 7, 7]);
    assert_eq!(props[1].validity.map(|v| v.count), None);
    assert_eq!(props[2].kind, PropertyType::Boolean);
    assert_eq!(props[2].values.bytes[0] & 0b111, 0b001);
    assert_eq!(validity(&props[2], 3), Some(vec![true, true, false]));
    assert_eq!(
        (props[3].kind, props[3].values.component_type),
        (PropertyType::Scalar, ComponentType::U64)
    );
    assert_eq!(u64s(&props[3]), [u64::MAX, 12, 0]);
    assert_eq!(props[4].kind, PropertyType::String);
    assert_eq!(texts(&props[4]), ["1.5", "north", ""]);

    // The roads table: text, integers, and numbers with a float among them.
    let (ids, id_validity) = view.source_ids(1).unwrap().unwrap();
    assert_eq!(ids_of(&ids.bytes), [1, 2, 3]);
    assert!(id_validity.is_none());
    let props = &tables[1].2;
    let names: Vec<&str> = props.iter().map(|p| p.name).collect();
    assert_eq!(names, ["class", "lanes", "width"]);
    assert_eq!(texts(&props[0]), ["primary", "", "primary"]);
    assert_eq!(validity(&props[0], 3), Some(vec![true, false, true]));
    assert_eq!(i64s(&props[1]), [2, 0, 0]);
    assert_eq!(props[2].values.component_type, ComponentType::F64);
    assert_eq!(props[2].values.to_f64(), [7.25, 3.5, 0.0]);
    assert_eq!(validity(&props[2], 3), Some(vec![true, true, false]));

    // The water table: no ids, so no source IDs.
    assert!(view.source_ids(2).unwrap().is_none());
    let props = &tables[2].2;
    assert_eq!(props.iter().map(|p| p.name).collect::<Vec<_>>(), ["kind"]);
    assert_eq!(texts(&props[0]), ["lake", "pond"]);
}

#[test]
fn reads_a_gzipd_tile_as_the_same_tile_and_no_bytes_as_an_empty_one() {
    let bytes = tile_bytes(&sample());
    let plain = decode(&bytes).unwrap();
    let zipped = decode(&gzip::compress(&bytes)).unwrap();
    assert_eq!(plain.as_bytes(), zipped.as_bytes());
    let empty = decode(&[]).unwrap();
    let view = TileView::parse(empty.as_bytes()).unwrap();
    assert!(view.meshes().unwrap().is_empty());
    // A layer with no features, or none with geometry, is left out.
    let mut bare = Layer::new("bare");
    bare.features = vec![Feature {
        kind: 0,
        ..Default::default()
    }];
    let view_bytes = decode(&tile_bytes(&[bare, Layer::new("none")])).unwrap();
    assert!(
        TileView::parse(view_bytes.as_bytes())
            .unwrap()
            .meshes()
            .unwrap()
            .is_empty()
    );
}

#[test]
fn takes_its_levels_from_the_options_and_refuses_keys_outside_them() {
    let r = reader(KIND).unwrap();
    let mut b = Budget::job();
    let mut options = 3u32.to_le_bytes().to_vec();
    options.extend_from_slice(&12u32.to_le_bytes());
    let Step::Ready { index } = r.open(&options, &mut b).unwrap() else {
        panic!()
    };
    assert!(r.tile(&index, KEY, &mut b).is_ok());
    let deep = TileKey {
        level: 13,
        x: 0,
        y: 0,
    };
    assert_eq!(
        r.tile(&index, deep, &mut b),
        Err(Refusal("a tile past the source's levels"))
    );
    let outside = TileKey {
        level: 2,
        x: 4,
        y: 0,
    };
    assert_eq!(
        r.tile(&index, outside, &mut b),
        Err(Refusal("a tile key outside the Web Mercator quadtree"))
    );
    assert!(r.open(&[1, 2, 3], &mut b).is_err());
    let mut backwards = 5u32.to_le_bytes().to_vec();
    backwards.extend_from_slice(&4u32.to_le_bytes());
    assert!(r.open(&backwards, &mut b).is_err());
    let mut past = 0u32.to_le_bytes().to_vec();
    past.extend_from_slice(&31u32.to_le_bytes());
    assert!(r.open(&past, &mut b).is_err());
    // A forged index, and a feed, which an MVT source never takes.
    assert!(r.tile(&index[..15], KEY, &mut b).is_err());
    assert!(r.feed(&[], 0, &[], &mut b).is_err());
    assert!(r.decode(&index, KEY, &[], &mut b).is_err());
}

/// A tile of one layer with one feature of `kind` and these commands.
fn one(kind: u64, geometry: Vec<u32>) -> Vec<u8> {
    let mut l = Layer::new("l");
    l.features = vec![Feature {
        kind,
        geometry,
        ..Default::default()
    }];
    tile_bytes(&[l])
}

#[test]
fn refuses_broken_geometry_commands_by_name() {
    let broken = Err(Refusal(
        "an MVT geometry whose commands don't match its type",
    ));
    let cases: Vec<(u64, Vec<u32>, Result<(), Refusal>)> = vec![
        // A MoveTo of 2^29 - 1 points with no parameters after it.
        (
            POINT,
            vec![command(1, (1 << 29) - 1)],
            Err(Refusal("an MVT geometry that ends inside a command")),
        ),
        (POINT, vec![command(1, 0)], broken),
        (POINT, vec![command(2, 1), 0, 0], broken),
        (LINESTRING, vec![command(1, 1), 0, 0], broken),
        (LINESTRING, vec![command(1, 2), 0, 0, 2, 2], broken),
        (LINESTRING, vec![command(2, 1), 2, 2], broken),
        (
            POLYGON,
            vec![command(1, 1), 0, 0, command(2, 1), 2, 2, command(7, 1)],
            Err(Refusal("an MVT ring of fewer than three vertices")),
        ),
        (
            POLYGON,
            vec![command(1, 1), 0, 0, command(2, 2), 2, 2, 4, 0],
            broken,
        ),
        (
            POLYGON,
            vec![
                command(1, 1),
                0,
                0,
                command(2, 2),
                2,
                2,
                4,
                0,
                command(7, 2),
            ],
            broken,
        ),
        (POLYGON, vec![command(7, 1)], broken),
        (POINT, vec![command(5, 1), 0, 0], broken),
        // Past one tile's width outside the tile.
        (
            POINT,
            vec![command(1, 1), zz(-4097), 0],
            Err(Refusal(
                "an MVT coordinate more than a tile's width outside its tile",
            )),
        ),
        (
            POINT,
            vec![command(1, 2), zz(8192), 0, zz(1), 0],
            Err(Refusal(
                "an MVT coordinate more than a tile's width outside its tile",
            )),
        ),
        (
            4,
            vec![],
            Err(Refusal("an MVT geometry type the spec doesn't have")),
        ),
    ];
    for (kind, geometry, want) in cases {
        let got = decode(&one(kind, geometry.clone())).map(|_| ());
        assert_eq!(got, want, "{kind} {geometry:?}");
    }
    // At the buffer's edge is kept.
    assert!(decode(&one(POINT, vec![command(1, 1), zz(-4096), zz(8192)])).is_ok());
}

#[test]
fn refuses_hostile_layers_tags_and_values_within_their_limits() {
    let base = || {
        let mut l = Layer::new("l");
        l.keys = vec!["k"];
        l.values = vec![V::S("v")];
        l.features = vec![feature(None, POINT, &[0, 0], &[vec![(1, 1)]])];
        l
    };
    let refuse = |l: Layer, want: &'static str| {
        assert_eq!(decode(&tile_bytes(&[l])).map(|_| ()), Err(Refusal(want)))
    };

    let mut l = base();
    l.features[0].tags = vec![0, 1];
    refuse(l, "an MVT tag past its layer's keys or values");
    let mut l = base();
    l.features[0].tags = vec![1, 0];
    refuse(l, "an MVT tag past its layer's keys or values");
    let mut l = base();
    l.features[0].tags = vec![0];
    refuse(l, "an MVT feature with an odd number of tags");
    let mut l = base();
    l.version = 3;
    refuse(l, "an MVT layer of a version other than 1 or 2");
    let mut l = base();
    l.extent = Some(0);
    refuse(l, "an MVT extent of 0 or past MAX_EXTENT");
    let mut l = base();
    l.extent = Some((1 << 20) + 1);
    refuse(l, "an MVT extent of 0 or past MAX_EXTENT");

    // A layer without a name; a value with two fields, or none; text that
    // isn't UTF-8.
    let mut no_name = Vec::new();
    field_bytes(&mut no_name, 2, &feature_bytes(&base().features[0]));
    let mut t = Vec::new();
    field_bytes(&mut t, 3, &no_name);
    assert_eq!(
        decode(&t).map(|_| ()),
        Err(Refusal("an MVT layer without a name"))
    );
    for (value, want) in [
        (
            [value_bytes(&V::S("a")), value_bytes(&V::I(1))].concat(),
            "an MVT value with more than one of its fields",
        ),
        (vec![], "an MVT value with none of its fields"),
        (vec![0x0a, 1, 0xff], "MVT text that isn't UTF-8"),
        (vec![0x10, 1], "an MVT value of the wrong wire type"),
    ] {
        let mut layer = Vec::new();
        field_bytes(&mut layer, 1, b"l");
        field_bytes(&mut layer, 4, &value);
        let mut t = Vec::new();
        field_bytes(&mut t, 3, &layer);
        assert_eq!(decode(&t).map(|_| ()), Err(Refusal(want)));
    }

    // Too many layers: MAX_LAYERS + 1 empty ones.
    let mut t = Vec::new();
    for _ in 0..=mvt::MAX_LAYERS {
        field_bytes(&mut t, 3, &layer_bytes(&Layer::new("x")));
    }
    assert_eq!(
        decode(&t).map(|_| ()),
        Err(Refusal("an MVT tile past MAX_LAYERS"))
    );

    // A layer that names a 1 MiB value from 2,000 features: 2 GiB of text
    // columns from a 1 MiB tile, refused by the job's budget before any of
    // it is allocated.
    let mut l = Layer::new("amplified");
    l.keys = vec!["k"];
    l.values = vec![V::Text("x".repeat(1 << 20))];
    l.features = (0..2000)
        .map(|_| feature(None, POINT, &[0, 0], &[vec![(1, 1)]]))
        .collect();
    let bytes = tile_bytes(&[l]);
    assert!(bytes.len() < (1 << 20) + 50_000);
    assert_eq!(
        decode(&bytes).map(|_| ()),
        Err(Refusal("past the job's byte budget (JOB_BYTES)"))
    );

    // A gzip bomb: MAX_MVT_BYTES + 1 zeros in about 64 KiB, refused by its
    // stated size before anything is inflated.
    let bomb = gzip::compress(&vec![0u8; MAX_MVT_BYTES as usize + 1]);
    assert!(bomb.len() < 100_000);
    assert_eq!(
        decode(&bomb).map(|_| ()),
        Err(Refusal("an MVT tile past MAX_MVT_BYTES"))
    );

    // Protobuf groups, and a field cut short.
    assert!(decode(&[0x1b]).is_err());
    assert!(decode(&[0x1a, 0x05, 0x0a]).is_err());
}

#[test]
fn refuses_or_decodes_every_truncation_and_seeded_mutation_without_panicking() {
    let bytes = tile_bytes(&sample());
    for len in 0..bytes.len() {
        let _ = decode(&bytes[..len]);
    }
    let zipped = gzip::compress(&bytes);
    let mut rng = Rng(0x5eed_1798);
    let (mut ok, mut refused) = (0, 0);
    for i in 0..4000 {
        let source = if i % 4 == 0 { &zipped } else { &bytes };
        match decode(&rng.mutate(source)) {
            Ok(tile) => {
                ok += 1;
                // What decodes reads back.
                TileView::parse(tile.as_bytes()).unwrap().meshes().unwrap();
            }
            Err(_) => refused += 1,
        }
    }
    assert!(ok > 0 && refused > 0, "{ok} decoded, {refused} refused");
}

#[test]
fn a_key_named_id_or_mvt_id_is_a_column_beside_the_features_ids() {
    // Keys named as the feature's id, and as the old reserved column, with
    // features that have ids: both are plain columns, and the ids stay in
    // the table's source IDs.
    let mut l = Layer::new("named");
    l.keys = vec!["id", "mvt:id"];
    l.values = vec![V::S("parcel-7"), V::I(99)];
    l.features = vec![
        feature(Some(42), POINT, &[0, 0, 1, 1], &[vec![(1, 1)]]),
        feature(None, POINT, &[1, 1], &[vec![(2, 2)]]),
    ];
    let tile = decode(&tile_bytes(&[l])).unwrap();
    let view = TileView::parse(tile.as_bytes()).unwrap();
    let tables = view.property_tables().unwrap();
    let props = &tables[0].2;
    let names: Vec<&str> = props.iter().map(|p| p.name).collect();
    assert_eq!(names, ["id", "mvt:id"]);
    assert_eq!(texts(&props[0]), ["parcel-7", ""]);
    assert_eq!(i64s(&props[1]), [99, 99]);
    let (ids, id_validity) = view.source_ids(0).unwrap().unwrap();
    assert_eq!(ids_of(&ids.bytes), [42, 0]);
    assert_eq!(first_bits(id_validity.unwrap().bytes, 2), [true, false]);
}
