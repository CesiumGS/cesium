//! The source framework end to end on the test archive: the host's side of
//! open, feed, tile and decode, and the decoded tile read back field for
//! field; then the refusals: forged counts, a tampered index, short bytes.

use cesium_decoded_tile::{
    Budget, ComponentType, EPSG_4979, Mode, Placement, PropertyType, Refusal, TileView,
};
use cesium_math::Ellipsoid;
use cesium_source::test_archive::{BOOL, F64, I64, KIND, LINES, POINTS, STRING, TRIANGLES};
use cesium_source::{Need, Step, TileKey, reader};

/// A property value in a feature, or none.
#[derive(Clone, Debug, PartialEq)]
enum Value {
    F(f64),
    I(i64),
    B(bool),
    S(&'static str),
}

struct Feature {
    values: Vec<Option<Value>>,
    parts: Vec<Vec<[f64; 3]>>,
}

struct Layer {
    name: &'static str,
    geometry: u8,
    properties: Vec<(&'static str, u8)>,
    features: Vec<Feature>,
}

fn str_bytes(out: &mut Vec<u8>, s: &str) {
    out.extend_from_slice(&(s.len() as u32).to_le_bytes());
    out.extend_from_slice(s.as_bytes());
}

fn tile_bytes(layers: &[Layer]) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(&(layers.len() as u32).to_le_bytes());
    for layer in layers {
        str_bytes(&mut out, layer.name);
        out.push(layer.geometry);
        out.extend_from_slice(&(layer.properties.len() as u32).to_le_bytes());
        for (name, kind) in &layer.properties {
            str_bytes(&mut out, name);
            out.push(*kind);
        }
        out.extend_from_slice(&(layer.features.len() as u32).to_le_bytes());
        for feature in &layer.features {
            for value in &feature.values {
                match value {
                    None => out.push(0),
                    Some(v) => {
                        out.push(1);
                        match v {
                            Value::F(x) => out.extend_from_slice(&x.to_le_bytes()),
                            Value::I(x) => out.extend_from_slice(&x.to_le_bytes()),
                            Value::B(x) => out.push(u8::from(*x)),
                            Value::S(x) => str_bytes(&mut out, x),
                        }
                    }
                }
            }
            out.extend_from_slice(&(feature.parts.len() as u32).to_le_bytes());
            for part in &feature.parts {
                out.extend_from_slice(&(part.len() as u32).to_le_bytes());
                for v in part {
                    for c in v {
                        out.extend_from_slice(&c.to_le_bytes());
                    }
                }
            }
        }
    }
    out
}

/// An archive of `tiles`, sorted by key, with the directory after them.
fn archive(tiles: &[(TileKey, Vec<u8>)]) -> Vec<u8> {
    let mut body = Vec::new();
    let mut directory = Vec::new();
    for (key, bytes) in tiles {
        let start = 32 + body.len() as u64;
        for v in [key.level, key.x, key.y, 0] {
            directory.extend_from_slice(&v.to_le_bytes());
        }
        directory.extend_from_slice(&start.to_le_bytes());
        directory.extend_from_slice(&(bytes.len() as u64).to_le_bytes());
        body.extend_from_slice(bytes);
    }
    let mut out = Vec::new();
    out.extend_from_slice(b"CRTA");
    for v in [1u32, tiles.len() as u32, 0] {
        out.extend_from_slice(&v.to_le_bytes());
    }
    out.extend_from_slice(&(32 + body.len() as u64).to_le_bytes());
    out.extend_from_slice(&(directory.len() as u64).to_le_bytes());
    out.extend_from_slice(&body);
    out.extend_from_slice(&directory);
    out
}

/// The host's fetch: a need's bytes from the archive in memory.
fn fetch(archive: &[u8], need: &Need) -> Vec<u8> {
    match *need {
        Need::Range {
            resource: 0,
            start,
            length,
        } => archive[start as usize..(start + length) as usize].to_vec(),
        other => panic!("the test archive asked for {other:?}"),
    }
}

/// Opens the archive as a host does, returning the index.
fn open(archive: &[u8]) -> Result<Vec<u8>, Refusal> {
    let r = reader(KIND).unwrap();
    let mut budget = Budget::job();
    let mut step = r.open(&[], &mut budget)?;
    let mut fetches = 0;
    loop {
        match step {
            Step::Ready { index } => return Ok(index),
            Step::Needs { state, needs } => {
                assert_eq!(needs.len(), 1);
                fetches += 1;
                assert!(fetches <= 2, "the archive opens in two fetches");
                step = r.feed(&state, 0, &fetch(archive, &needs[0]), &mut budget)?;
            }
        }
    }
}

fn sample() -> Vec<Layer> {
    vec![
        Layer {
            name: "roads",
            geometry: LINES,
            properties: vec![
                ("name", STRING),
                ("lanes", I64),
                ("width", F64),
                ("lit", BOOL),
            ],
            features: vec![
                Feature {
                    values: vec![
                        Some(Value::S("Main Street")),
                        Some(Value::I(4)),
                        Some(Value::F(12.5)),
                        Some(Value::B(true)),
                    ],
                    parts: vec![
                        vec![
                            [-75.6, 40.04, 10.0],
                            [-75.59, 40.041, 11.0],
                            [-75.58, 40.042, 12.0],
                        ],
                        vec![[-75.61, 40.03, 0.0], [-75.6, 40.03, 0.0]],
                    ],
                },
                Feature {
                    values: vec![None, Some(Value::I(-2)), None, Some(Value::B(false))],
                    parts: vec![vec![[-75.55, 40.01, 0.0], [-75.54, 40.02, 5.5]]],
                },
            ],
        },
        Layer {
            name: "wells",
            geometry: POINTS,
            properties: vec![("depth", F64)],
            features: vec![
                Feature {
                    values: vec![Some(Value::F(-120.25))],
                    parts: vec![vec![[-75.5, 40.0, 3.0]]],
                },
                Feature {
                    values: vec![Some(Value::F(f64::MAX))],
                    parts: vec![vec![[-75.49, 40.001, 4.0], [-75.48, 40.002, 4.5]]],
                },
            ],
        },
        Layer {
            name: "lots",
            geometry: TRIANGLES,
            properties: vec![],
            features: vec![Feature {
                values: vec![],
                parts: vec![vec![
                    [-75.5, 40.0, 0.0],
                    [-75.49, 40.0, 0.0],
                    [-75.49, 40.01, 0.0],
                ]],
            }],
        },
    ]
}

/// The tile at level 7 that holds the sample: 180/128 degrees a side.
const KEY: TileKey = TileKey {
    level: 7,
    x: 74,
    y: 35,
};

fn center(key: TileKey) -> [f64; 3] {
    let w = 180.0 / f64::from(1u32 << key.level);
    [
        -180.0 + (f64::from(key.x) + 0.5) * w,
        90.0 - (f64::from(key.y) + 0.5) * w,
        0.0,
    ]
}

#[test]
fn a_host_opens_the_archive_asks_for_a_tile_and_reads_it_back_field_for_field() {
    let layers = sample();
    let other = TileKey {
        level: 7,
        x: 75,
        y: 35,
    };
    let bytes = archive(&[(KEY, tile_bytes(&layers)), (other, tile_bytes(&[]))]);
    let index = open(&bytes).unwrap();

    let r = reader(KIND).unwrap();
    let mut budget = Budget::job();
    let needs = r
        .tile(&index, KEY, &mut budget)
        .unwrap()
        .tile_needs()
        .unwrap();
    assert_eq!(needs.len(), 1);
    let part = fetch(&bytes, &needs[0]);
    let tile = r.decode(&index, KEY, &[&part], &mut budget).unwrap();
    assert_eq!(tile.as_ptr() as usize % 8, 0);
    assert_eq!(tile.len() % 8, 0);

    let view = TileView::parse(tile.as_bytes()).unwrap();
    let placement = Placement::at_degrees(Ellipsoid::WGS84, center(KEY)).unwrap();
    assert_eq!(view.origin, placement.origin());
    assert_eq!(view.source_crs, EPSG_4979);

    let meshes = view.meshes().unwrap();
    let tables = view.property_tables().unwrap();
    assert_eq!(meshes.len(), layers.len());
    assert_eq!(tables.len(), layers.len());
    for (l, layer) in layers.iter().enumerate() {
        let (name, primitives) = &meshes[l];
        assert_eq!(*name, layer.name);
        assert_eq!(primitives.len(), 1);
        let p = &primitives[0];
        let mode = match layer.geometry {
            POINTS => Mode::Points,
            LINES => Mode::LineStrip,
            _ => Mode::Triangles,
        };
        assert_eq!(p.mode, mode);
        assert_eq!(p.restart, layer.geometry == LINES);

        // Positions: each vertex's float32 offset is its source position's,
        // placed from the origin; the source column is the archive's own.
        let semantic = |s: &str| p.attributes.iter().find(|(n, _)| *n == s).unwrap().1;
        let position = semantic("POSITION");
        let source = semantic("_SOURCE_POSITION");
        let ids = semantic("_FEATURE_ID_0");
        assert_eq!(
            (position.component_type, position.components),
            (ComponentType::F32, 3)
        );
        assert_eq!(
            (source.component_type, source.components),
            (ComponentType::F64, 3)
        );
        let positions = position.to_f64();
        let sources = source.to_f64();
        let ids = ids.to_u32().unwrap();
        let mut v = 0;
        let mut expected_indices = Vec::new();
        for (f, feature) in layer.features.iter().enumerate() {
            for part in &feature.parts {
                if layer.geometry == LINES && v > 0 {
                    expected_indices.push(u32::MAX);
                }
                for vertex in part {
                    assert_eq!(&sources[3 * v..3 * v + 3], vertex);
                    let offset = placement.offset_degrees(*vertex).unwrap();
                    for c in 0..3 {
                        assert_eq!(positions[3 * v + c], f64::from(offset[c]));
                    }
                    assert_eq!(ids[v], f as u32);
                    expected_indices.push(v as u32);
                    v += 1;
                }
            }
        }
        assert_eq!(position.count as usize, v);
        if layer.geometry == LINES {
            assert_eq!(p.indices.unwrap().to_u32().unwrap(), expected_indices);
        } else {
            assert!(p.indices.is_none());
        }

        // The feature ID set names this layer's table.
        assert_eq!(p.feature_ids.len(), 1);
        let set = &p.feature_ids[0];
        assert_eq!(set.feature_count as usize, layer.features.len());
        assert_eq!(set.property_table, Some(l as u32));
        assert_eq!(set.null_feature_id, None);

        // The table: one row per feature, every value and every absence.
        let (table_name, rows, properties) = &tables[l];
        assert_eq!(*table_name, layer.name);
        assert_eq!(*rows as usize, layer.features.len());
        assert_eq!(properties.len(), layer.properties.len());
        for (q, (pname, kind)) in layer.properties.iter().enumerate() {
            let property = &properties[q];
            assert_eq!(property.name, *pname);
            let present: Vec<bool> = layer
                .features
                .iter()
                .map(|f| f.values[q].is_some())
                .collect();
            match &property.validity {
                None => assert!(present.iter().all(|&p| p)),
                Some(bits) => {
                    for (row, &has) in present.iter().enumerate() {
                        assert_eq!(bits.bytes[row / 8] & (1 << (row % 8)) != 0, has);
                    }
                }
            }
            for (row, feature) in layer.features.iter().enumerate() {
                let Some(value) = &feature.values[q] else {
                    continue;
                };
                match (*kind, value) {
                    (F64, Value::F(x)) => {
                        assert_eq!(property.kind, PropertyType::Scalar);
                        assert_eq!(property.values.component_type, ComponentType::F64);
                        assert_eq!(property.values.to_f64()[row], *x);
                    }
                    (I64, Value::I(x)) => {
                        assert_eq!(property.values.component_type, ComponentType::I64);
                        let at = 8 * row;
                        let got = i64::from_le_bytes(
                            property.values.bytes[at..at + 8].try_into().unwrap(),
                        );
                        assert_eq!(got, *x);
                    }
                    (BOOL, Value::B(x)) => {
                        assert_eq!(property.kind, PropertyType::Boolean);
                        assert_eq!(property.values.bytes[row / 8] & (1 << (row % 8)) != 0, *x);
                    }
                    (STRING, Value::S(x)) => {
                        assert_eq!(property.kind, PropertyType::String);
                        let offsets = property.offsets.unwrap().to_u32().unwrap();
                        let text = &property.values.bytes
                            [offsets[row] as usize..offsets[row + 1] as usize];
                        assert_eq!(std::str::from_utf8(text).unwrap(), *x);
                    }
                    other => panic!("a sample value of the wrong kind: {other:?}"),
                }
            }
        }
    }

    // The empty tile decodes too: a header and nothing else.
    let needs = r
        .tile(&index, other, &mut budget)
        .unwrap()
        .tile_needs()
        .unwrap();
    let empty = r
        .decode(&index, other, &[&fetch(&bytes, &needs[0])], &mut budget)
        .unwrap();
    let view = TileView::parse(empty.as_bytes()).unwrap();
    assert!(view.meshes().unwrap().is_empty());
}

#[test]
fn positions_round_to_float32_within_the_stated_bound_and_the_source_column_keeps_float64() {
    // A vertex about 60 km from its level-7 tile's center, where float32
    // rounding is largest of any vertex here: within half a float32 step
    // (2^-24 of the offset, under 4 mm at 2^16 m).
    let corner = [-75.9374, 39.9374, 1234.5678];
    let layers = vec![Layer {
        name: "far",
        geometry: POINTS,
        properties: vec![],
        features: vec![Feature {
            values: vec![],
            parts: vec![vec![corner]],
        }],
    }];
    let bytes = archive(&[(KEY, tile_bytes(&layers))]);
    let index = open(&bytes).unwrap();
    let r = reader(KIND).unwrap();
    let mut budget = Budget::job();
    let part = fetch(
        &bytes,
        &r.tile(&index, KEY, &mut budget)
            .unwrap()
            .tile_needs()
            .unwrap()[0],
    );
    let tile = r.decode(&index, KEY, &[&part], &mut budget).unwrap();
    let view = TileView::parse(tile.as_bytes()).unwrap();
    let meshes = view.meshes().unwrap();
    let p = &meshes[0].1[0];
    let position = p.attributes[0].1.to_f64();
    let source = p.attributes[2].1.to_f64();
    assert_eq!(source, corner);
    let exact = Ellipsoid::WGS84.cartographic_to_cartesian(&cesium_math::Cartographic {
        longitude: corner[0].to_radians(),
        latitude: corner[1].to_radians(),
        height: corner[2],
    });
    for c in 0..3 {
        let offset = exact[c] - view.origin[c];
        let half_step = f64::from(f32::EPSILON) / 2.0 * offset.abs();
        assert!(
            (position[c] - offset).abs() <= half_step,
            "axis {c}: {} vs {offset}",
            position[c]
        );
    }
}

#[test]
fn a_forged_count_is_refused_before_anything_is_allocated_for_it() {
    // A layer that states 2^24 features in a few bytes.
    let mut tile = Vec::new();
    tile.extend_from_slice(&1u32.to_le_bytes());
    str_bytes(&mut tile, "forged");
    tile.push(POINTS);
    tile.extend_from_slice(&0u32.to_le_bytes());
    tile.extend_from_slice(&(1u32 << 24).to_le_bytes());
    let bytes = archive(&[(KEY, tile)]);
    let index = open(&bytes).unwrap();
    let r = reader(KIND).unwrap();
    // A budget of one byte: any allocation sized by the count would be refused
    // as past the budget; the count is refused first, against the bytes left.
    let mut budget = Budget::new(1);
    let part = fetch(
        &bytes,
        &r.tile(&index, KEY, &mut Budget::job())
            .unwrap()
            .tile_needs()
            .unwrap()[0],
    );
    assert_eq!(
        r.decode(&index, KEY, &[&part], &mut budget).unwrap_err(),
        Refusal("a source's bytes end before what they state")
    );
    assert_eq!(budget.left(), 1);

    // Past the named limit, the limit is named.
    let mut tile = Vec::new();
    tile.extend_from_slice(&1u32.to_le_bytes());
    str_bytes(&mut tile, "forged");
    tile.push(POINTS);
    tile.extend_from_slice(&0u32.to_le_bytes());
    tile.extend_from_slice(&((1u32 << 24) + 1).to_le_bytes());
    let bytes = archive(&[(KEY, tile)]);
    let index = open(&bytes).unwrap();
    let part = fetch(
        &bytes,
        &r.tile(&index, KEY, &mut Budget::job())
            .unwrap()
            .tile_needs()
            .unwrap()[0],
    );
    assert_eq!(
        r.decode(&index, KEY, &[&part], &mut Budget::job())
            .unwrap_err(),
        Refusal("a layer past MAX_FEATURES")
    );
}

#[test]
fn a_header_that_states_too_many_tiles_or_a_directory_that_doesnt_match_is_refused() {
    let r = reader(KIND).unwrap();
    let mut header = Vec::new();
    header.extend_from_slice(b"CRTA");
    for v in [1u32, (1 << 20) + 1, 0] {
        header.extend_from_slice(&v.to_le_bytes());
    }
    header.extend_from_slice(&32u64.to_le_bytes());
    header.extend_from_slice(&(((1u64 << 20) + 1) * 32).to_le_bytes());
    assert_eq!(
        r.feed(&[], 0, &header, &mut Budget::job()).unwrap_err(),
        Refusal("a test archive past MAX_TILES")
    );
    header[8..12].copy_from_slice(&3u32.to_le_bytes());
    assert_eq!(
        r.feed(&[], 0, &header, &mut Budget::job()).unwrap_err(),
        Refusal("a test archive's directory doesn't match its tile count")
    );
    assert_eq!(
        r.feed(&[], 0, &header[..31], &mut Budget::job())
            .unwrap_err(),
        Refusal("not a test archive")
    );
    assert_eq!(
        r.feed(&[], 1, &header, &mut Budget::job()).unwrap_err(),
        Refusal("bytes for a need the step didn't list")
    );
}

#[test]
fn an_index_tampered_with_on_the_host_is_checked_again_and_refused() {
    let bytes = archive(&[(KEY, tile_bytes(&sample()))]);
    let mut index = open(&bytes).unwrap();
    let r = reader(KIND).unwrap();
    // The tile's length, made to run past u64.
    let length_at = 4 + 24;
    index[length_at..length_at + 8].copy_from_slice(&u64::MAX.to_le_bytes());
    assert_eq!(
        r.tile(&index, KEY, &mut Budget::job()).unwrap_err(),
        Refusal("a tile past MAX_TILE_SOURCE_BYTES")
    );
    // A count that the index's bytes don't hold.
    let mut short = open(&bytes).unwrap();
    short[0..4].copy_from_slice(&2u32.to_le_bytes());
    assert!(r.tile(&short, KEY, &mut Budget::job()).is_err());
    // A key outside the quadtree.
    let mut outside = open(&bytes).unwrap();
    outside[4..8].copy_from_slice(&31u32.to_le_bytes());
    assert_eq!(
        r.tile(&outside, KEY, &mut Budget::job()).unwrap_err(),
        Refusal("a tile key outside the geographic quadtree")
    );
}

#[test]
fn every_truncation_of_a_tile_is_refused_and_none_panics() {
    let bytes = archive(&[(KEY, tile_bytes(&sample()))]);
    let index = open(&bytes).unwrap();
    let r = reader(KIND).unwrap();
    let part = fetch(
        &bytes,
        &r.tile(&index, KEY, &mut Budget::job())
            .unwrap()
            .tile_needs()
            .unwrap()[0],
    );
    for cut in 0..part.len() {
        // The directory says how long the tile is, so a shorter one is refused
        // as not matching; the tile's own counts are checked by a decode of the
        // short bytes under an index that agrees with them.
        let short = &part[..cut];
        let fixed = archive(&[(KEY, short.to_vec())]);
        let fixed_index = open(&fixed).unwrap();
        assert!(
            r.decode(&fixed_index, KEY, &[short], &mut Budget::job())
                .is_err(),
            "cut at {cut}"
        );
        assert!(r.decode(&index, KEY, &[short], &mut Budget::job()).is_err());
    }
}

#[test]
fn seeded_byte_flips_in_a_tile_body_are_refused_or_decoded_and_none_panics() {
    let bytes = archive(&[(KEY, tile_bytes(&sample()))]);
    let index = open(&bytes).unwrap();
    let r = reader(KIND).unwrap();
    let part = fetch(
        &bytes,
        &r.tile(&index, KEY, &mut Budget::job())
            .unwrap()
            .tile_needs()
            .unwrap()[0],
    );
    // A fixed-seed xorshift, so a failure repeats; 2,000 flips, bounded.
    let mut state: u64 = 0x9E37_79B9_7F4A_7C15;
    let mut next = || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        state
    };
    for _ in 0..2_000 {
        let mut bad = part.clone();
        let at = (next() % bad.len() as u64) as usize;
        bad[at] ^= ((next() % 255) + 1) as u8;
        // The directory is rebuilt around the flipped body, so the decode
        // reads the damage itself rather than a length mismatch.
        let fixed = archive(&[(KEY, bad.clone())]);
        let fixed_index = open(&fixed).unwrap();
        // Either outcome is fine; a panic is the failure.
        let _ = r.decode(&fixed_index, KEY, &[&bad], &mut Budget::job());
    }
}

#[test]
fn a_source_position_past_the_pole_or_not_finite_is_refused() {
    for bad in [
        [0.0, 90.5, 0.0],
        [f64::NAN, 0.0, 0.0],
        [0.0, 0.0, f64::INFINITY],
    ] {
        let layers = vec![Layer {
            name: "bad",
            geometry: POINTS,
            properties: vec![],
            features: vec![Feature {
                values: vec![],
                parts: vec![vec![bad]],
            }],
        }];
        let bytes = archive(&[(KEY, tile_bytes(&layers))]);
        let index = open(&bytes).unwrap();
        let r = reader(KIND).unwrap();
        let part = fetch(
            &bytes,
            &r.tile(&index, KEY, &mut Budget::job())
                .unwrap()
                .tile_needs()
                .unwrap()[0],
        );
        assert!(r.decode(&index, KEY, &[&part], &mut Budget::job()).is_err());
    }
}

#[test]
fn the_registry_knows_the_test_archive_mvt_and_pmtiles_by_their_runtime_names_only() {
    for kind in [KIND, "cesium-runtime:mvt", "cesium-runtime:pmtiles"] {
        assert!(reader(kind).is_some(), "{kind}");
    }
    for kind in [
        "mvt",
        "pmtiles",
        "geojson",
        "application/vnd.mapbox-vector-tile",
        "",
    ] {
        assert!(reader(kind).is_none(), "{kind}");
    }
}
