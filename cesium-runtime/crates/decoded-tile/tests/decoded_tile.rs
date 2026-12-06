//! The decoded tile's builder and reader: what the builder checks, what the
//! reader refuses, a newer minor version's longer records, and the lifetime
//! rule (a tile's bytes stay where they are while it lives).

use cesium_decoded_tile::{
    Accessor, Budget, Column, ComponentType, DecodedTile, FeatureIdSet, HEADER_BYTES, MAGIC,
    MAX_TABLE_ENTRIES, MIN_STRIDES, Mode, NONE, Primitive, Property, PropertyValues, Refusal,
    STRIDES, TileBuilder, TileView, VERSION_MINOR, bitmap, table,
};

fn primitive(mode: Mode, position: Accessor) -> Primitive {
    Primitive {
        mode,
        restart: false,
        indices: None,
        attributes: vec![("POSITION".into(), position)],
        feature_ids: vec![],
    }
}

/// A small tile: a triangle strip with indices and a feature ID per vertex,
/// and a table of two rows with a scalar, a boolean and a string column.
fn small() -> DecodedTile {
    let mut b = TileBuilder::new([1.0e6, -2.0e6, 3.0e6]).unwrap();
    let table = b
        .property_table(
            "parcels",
            2,
            vec![
                Property {
                    name: "area".into(),
                    values: PropertyValues::Scalar(Column::F32(vec![1.5, -2.5])),
                    validity: Some(bitmap(&[true, false])),
                },
                Property {
                    name: "zoned".into(),
                    values: PropertyValues::Boolean(bitmap(&[false, true])),
                    validity: None,
                },
                Property {
                    name: "owner".into(),
                    values: PropertyValues::String {
                        bytes: "Ana Müller".as_bytes().to_vec(),
                        offsets: vec![0, 3, 11],
                    },
                    validity: None,
                },
            ],
        )
        .unwrap();
    b.source_ids(table, vec![7, 0], Some(bitmap(&[true, false])))
        .unwrap();
    let position = b
        .accessor(
            Column::F32(vec![
                0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0,
            ]),
            3,
        )
        .unwrap();
    let ids = b.accessor(Column::U16(vec![0, 0, 1, 1]), 1).unwrap();
    let indices = b
        .accessor(Column::U8(vec![0, 1, 2, 3, 255, 1, 2, 3]), 1)
        .unwrap();
    b.mesh(
        "parcels",
        vec![Primitive {
            mode: Mode::TriangleStrip,
            restart: true,
            indices: Some(indices),
            attributes: vec![("POSITION".into(), position), ("_FEATURE_ID_0".into(), ids)],
            feature_ids: vec![FeatureIdSet {
                feature_count: 2,
                attribute: Some(ids),
                property_table: Some(table),
                null_feature_id: None,
                label: Some("parcel".into()),
            }],
        }],
    )
    .unwrap();
    b.finish(&mut Budget::job()).unwrap()
}

#[test]
fn a_built_tile_reads_back_as_it_was_built() {
    let tile = small();
    let view = TileView::parse(tile.as_bytes()).unwrap();
    assert_eq!(view.origin, [1.0e6, -2.0e6, 3.0e6]);
    assert_eq!(view.source_crs, 0);
    let meshes = view.meshes().unwrap();
    assert_eq!(meshes.len(), 1);
    let p = &meshes[0].1[0];
    assert_eq!(p.mode, Mode::TriangleStrip);
    assert!(p.restart);
    assert_eq!(
        p.indices.unwrap().to_u32().unwrap(),
        vec![0, 1, 2, 3, 255, 1, 2, 3]
    );
    assert_eq!(p.attributes[1].0, "_FEATURE_ID_0");
    assert_eq!(p.feature_ids[0].label, Some("parcel"));
    assert_eq!(
        p.feature_ids[0].attribute.unwrap().to_u32().unwrap(),
        vec![0, 0, 1, 1]
    );

    let tables = view.property_tables().unwrap();
    let (name, rows, properties) = &tables[0];
    assert_eq!((*name, *rows), ("parcels", 2));
    assert_eq!(properties[0].values.to_f64(), vec![1.5, -2.5]);
    assert_eq!(properties[0].validity.unwrap().bytes, &[0b01]);
    assert_eq!(properties[1].values.bytes, &[0b10]);
    let offsets = properties[2].offsets.unwrap().to_u32().unwrap();
    let text = std::str::from_utf8(properties[2].values.bytes).unwrap();
    assert_eq!(&text[offsets[0] as usize..offsets[1] as usize], "Ana");
    assert_eq!(&text[offsets[1] as usize..offsets[2] as usize], " Müller");
    let (ids, validity) = view.source_ids(0).unwrap().unwrap();
    assert_eq!(ids.component_type, ComponentType::U64);
    assert_eq!(ids.to_f64(), vec![7.0, 0.0]);
    assert_eq!(validity.unwrap().bytes, &[0b01]);
}

#[test]
fn source_ids_are_one_u64_per_row_in_a_slot_of_their_own() {
    let mut b = TileBuilder::new([0.0; 3]).unwrap();
    // A property named "id" is just a property, beside the source IDs.
    let id = Property {
        name: "id".into(),
        values: PropertyValues::Scalar(Column::U8(vec![1, 2])),
        validity: None,
    };
    let t = b.property_table("t", 2, vec![id]).unwrap();
    assert_eq!(
        b.source_ids(t, vec![1], None),
        Err(Refusal("source IDs that aren't one per row"))
    );
    assert_eq!(
        b.source_ids(t, vec![1, 2], Some(vec![1, 0])),
        Err(Refusal("source IDs' validity isn't one bit per row"))
    );
    assert_eq!(
        b.source_ids(1, vec![1, 2], None),
        Err(Refusal(
            "source IDs for a property table the tile doesn't have"
        ))
    );
    b.source_ids(t, vec![5, 6], None).unwrap();
    assert_eq!(
        b.source_ids(t, vec![5, 6], None),
        Err(Refusal("a property table given source IDs twice"))
    );
    let u = b.property_table("u", 1, vec![]).unwrap();
    let tile = b.finish(&mut Budget::job()).unwrap();
    let view = TileView::parse(tile.as_bytes()).unwrap();
    let tables = view.property_tables().unwrap();
    assert_eq!(tables[0].2[0].name, "id");
    assert_eq!(tables[0].2[0].values.to_f64(), vec![1.0, 2.0]);
    let (ids, validity) = view.source_ids(t as usize).unwrap().unwrap();
    assert_eq!((ids.to_f64(), validity.is_none()), (vec![5.0, 6.0], true));
    assert!(view.source_ids(u as usize).unwrap().is_none());
    assert!(view.source_ids(2).is_err());
}

#[test]
fn a_0_1_tile_reads_with_no_source_ids() {
    // Rewrite the property tables' records as 0.1's 20 bytes, minor 1: the
    // tile reads the same, and its tables have no source IDs.
    let tile = small();
    let mut old = tile.as_bytes().to_vec();
    old[6..8].copy_from_slice(&1u16.to_le_bytes());
    let d = 48 + 12 * table::PROPERTY_TABLES;
    let offset = u32::from_le_bytes(old[d..d + 4].try_into().unwrap()) as usize;
    let count = u32::from_le_bytes(old[d + 4..d + 8].try_into().unwrap()) as usize;
    let stride = STRIDES[table::PROPERTY_TABLES] as usize;
    assert_eq!((stride, MIN_STRIDES[table::PROPERTY_TABLES]), (28, 20));
    let records: Vec<u8> = (0..count)
        .flat_map(|i| old[offset + i * stride..offset + i * stride + 20].to_vec())
        .collect();
    old[offset..offset + records.len()].copy_from_slice(&records);
    put(&mut old, d + 8, 20);
    let view = TileView::parse(&old).unwrap();
    assert_eq!(view.minor, 1);
    assert!(view.source_ids(0).unwrap().is_none());
    let tables = view.property_tables().unwrap();
    assert_eq!(tables[0].0, "parcels");
    assert_eq!(tables[0].2[0].values.to_f64(), vec![1.5, -2.5]);
}

#[test]
fn every_accessors_data_is_aligned_for_typed_array_views() {
    let tile = small();
    let view = TileView::parse(tile.as_bytes()).unwrap();
    for i in 0..view.count(table::ACCESSORS) as u32 {
        let a = view.accessor(i).unwrap();
        let offset = a.bytes.as_ptr() as usize - tile.as_ptr() as usize;
        assert_eq!(offset % 8, 0, "accessor {i}");
    }
}

#[test]
fn the_tiles_bytes_stay_where_they_are_when_the_tile_moves() {
    // CS-1794's spike kept its origin by address in a struct that then moved
    // into a box, and the address went stale. A decoded tile holds no
    // address: the origin is a value in its header, and moving the tile moves
    // only its handle, so an address a host took stays valid until release.
    let tile = small();
    let address = tile.as_ptr();
    let copy = tile.as_bytes().to_vec();
    let boxed = Box::new(tile);
    let mut moved = vec![*boxed];
    moved.reserve(1000);
    let tile = moved.pop().unwrap();
    assert_eq!(tile.as_ptr(), address);
    assert_eq!(tile.as_bytes(), copy.as_slice());
    // And a copy of the bytes elsewhere reads the same: nothing in it is an address.
    let mut words = vec![0u64; copy.len() / 8];
    for (w, chunk) in words.iter_mut().zip(copy.as_chunks::<8>().0) {
        *w = u64::from_le_bytes(*chunk);
    }
    let elsewhere: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
    let a = TileView::parse(&elsewhere).unwrap();
    let b = TileView::parse(tile.as_bytes()).unwrap();
    assert_eq!(a.origin, b.origin);
    assert_eq!(
        a.meshes().unwrap()[0].1[0].attributes[0].1.to_f64(),
        b.meshes().unwrap()[0].1[0].attributes[0].1.to_f64()
    );
}

#[test]
fn the_builder_refuses_what_a_viewer_would_read_out_of_bounds() {
    let mut b = TileBuilder::new([0.0; 3]).unwrap();
    let position = b.accessor(Column::F32(vec![0.0; 9]), 3).unwrap();
    let past = b.accessor(Column::U32(vec![0, 1, 3]), 1).unwrap();
    let ids = b.accessor(Column::U8(vec![0, 1, 2]), 1).unwrap();
    let doubles = b.accessor(Column::F64(vec![0.0; 9]), 3).unwrap();
    let short = b.accessor(Column::F32(vec![0.0; 6]), 3).unwrap();

    let refused = |b: &mut TileBuilder, p: Primitive| b.mesh("m", vec![p]).unwrap_err();
    let mut p = primitive(Mode::Triangles, position);
    p.indices = Some(past);
    assert_eq!(
        refused(&mut b, p),
        Refusal("an index past the primitive's vertices")
    );

    let mut p = primitive(Mode::Triangles, position);
    p.restart = true;
    p.indices = Some(ids);
    assert_eq!(
        refused(&mut b, p),
        Refusal("primitive restart without indices, or on a list")
    );

    let mut p = primitive(Mode::Points, position);
    p.attributes.push(("_FEATURE_ID_0".into(), ids));
    p.feature_ids.push(FeatureIdSet {
        feature_count: 2,
        attribute: Some(ids),
        property_table: None,
        null_feature_id: None,
        label: None,
    });
    assert_eq!(
        refused(&mut b, p.clone()),
        Refusal("a feature ID past its set's feature count")
    );
    // The same IDs pass when 2 is the null feature ID.
    p.feature_ids[0].null_feature_id = Some(2);
    b.mesh("m", vec![p]).unwrap();

    let mut p = primitive(Mode::Points, position);
    p.feature_ids.push(FeatureIdSet {
        feature_count: 3,
        attribute: Some(ids),
        property_table: None,
        null_feature_id: None,
        label: None,
    });
    assert_eq!(
        refused(&mut b, p),
        Refusal("a feature ID set's attribute isn't one of its primitive's _FEATURE_ID_n")
    );

    let p = primitive(Mode::Points, doubles);
    assert_eq!(
        refused(&mut b, p),
        Refusal("a POSITION that isn't float32 with three components")
    );

    let mut p = primitive(Mode::Points, position);
    p.attributes.push(("NORMAL".into(), short));
    assert_eq!(
        refused(&mut b, p),
        Refusal("a primitive's attributes have different counts")
    );

    let mut p = primitive(Mode::Points, position);
    p.feature_ids.push(FeatureIdSet {
        feature_count: 5,
        attribute: None,
        property_table: Some(0),
        null_feature_id: None,
        label: None,
    });
    assert_eq!(
        refused(&mut b, p),
        Refusal("a reference to a property table that doesn't exist")
    );

    let mut p = primitive(Mode::Points, position);
    p.attributes.push(("_SOURCE_POSITION".into(), doubles));
    b.mesh("m", vec![p]).unwrap();
    assert_eq!(
        b.finish(&mut Budget::job()).unwrap_err(),
        Refusal("a _SOURCE_POSITION in a tile with no source CRS")
    );

    assert_eq!(
        TileBuilder::new([f64::NAN, 0.0, 0.0]).err(),
        Some(Refusal("an origin that isn't finite"))
    );
    let mut b = TileBuilder::new([0.0; 3]).unwrap();
    assert!(b.accessor(Column::F32(vec![0.0; 4]), 3).is_err());
    let bad_offsets = Property {
        name: "s".into(),
        values: PropertyValues::String {
            bytes: vec![0xC3, 0xBC],
            offsets: vec![0, 1, 2],
        },
        validity: None,
    };
    assert_eq!(
        b.property_table("t", 2, vec![bad_offsets]).unwrap_err(),
        Refusal("a string property's text isn't UTF-8 by row")
    );
}

#[test]
fn a_table_of_as_many_properties_as_the_limit_allows_is_checked_for_repeats() {
    // MAX_TABLE_ENTRIES properties of one row each; the check sorts their
    // names (the build.rs unit test bounds its comparisons).
    let n = MAX_TABLE_ENTRIES as usize;
    let column = |name: String| Property {
        name,
        values: PropertyValues::Scalar(Column::U8(vec![1])),
        validity: None,
    };
    let mut distinct: Vec<Property> = (0..n).map(|i| column(format!("k{i:05}"))).collect();
    let mut b = TileBuilder::new([0.0; 3]).unwrap();
    assert!(b.property_table("many", 1, distinct.clone()).is_ok());
    distinct[n - 1].name = "k00000".into();
    let mut b = TileBuilder::new([0.0; 3]).unwrap();
    assert_eq!(
        b.property_table("many", 1, distinct).unwrap_err(),
        Refusal("a property table names one property twice")
    );
}

#[test]
fn finishing_charges_the_payload_to_the_budget_first() {
    let mut b = TileBuilder::new([0.0; 3]).unwrap();
    let position = b.accessor(Column::F32(vec![0.0; 3]), 3).unwrap();
    b.mesh("m", vec![primitive(Mode::Points, position)])
        .unwrap();
    let mut budget = Budget::new(64);
    assert_eq!(
        b.finish(&mut budget).unwrap_err(),
        Refusal("past the job's byte budget (JOB_BYTES)")
    );
    assert_eq!(budget.left(), 64);
}

/// Word `k` of the header's descriptor for table `t`.
fn descriptor(t: usize, k: usize) -> usize {
    48 + 12 * t + 4 * k
}

fn put(bytes: &mut [u8], at: usize, v: u32) {
    bytes[at..at + 4].copy_from_slice(&v.to_le_bytes());
}

#[test]
fn the_reader_refuses_a_forged_or_damaged_payload_and_never_panics() {
    let good = small().as_bytes().to_vec();
    let refuse = |bytes: &[u8]| {
        let Ok(view) = TileView::parse(bytes) else {
            return true;
        };
        view.meshes().is_err() || view.property_tables().is_err()
    };
    assert!(!refuse(&good));

    let mut bad = good.clone();
    put(&mut bad, 0, MAGIC ^ 1);
    assert!(refuse(&bad));
    let mut bad = good.clone();
    bad[4] = 1; // major 1
    assert_eq!(
        TileView::parse(&bad).unwrap_err(),
        Refusal("a decoded tile of another major version")
    );
    assert!(refuse(&good[..good.len() - 8]));
    assert!(refuse(&good[..HEADER_BYTES as usize - 1]));

    // A table that runs past the payload; a stride shorter than this version's.
    let mut bad = good.clone();
    put(&mut bad, descriptor(table::ACCESSORS, 1), 60_000);
    assert!(refuse(&bad));
    let mut bad = good.clone();
    put(
        &mut bad,
        descriptor(table::PRIMITIVES, 2),
        STRIDES[table::PRIMITIVES] - 4,
    );
    assert!(refuse(&bad));

    // An accessor whose data runs past the end; a misaligned one; one with an
    // unknown component type.
    let accessors = u32::from_le_bytes(
        good[descriptor(table::ACCESSORS, 0)..][..4]
            .try_into()
            .unwrap(),
    ) as usize;
    let mut bad = good.clone();
    put(&mut bad, accessors + 4, 1 << 27);
    assert!(refuse(&bad));
    let mut bad = good.clone();
    let offset = u32::from_le_bytes(good[accessors..accessors + 4].try_into().unwrap());
    put(&mut bad, accessors, offset + 1);
    assert!(refuse(&bad));
    let mut bad = good.clone();
    put(&mut bad, accessors + 8, 99);
    assert!(refuse(&bad));

    // A primitive naming an accessor that doesn't exist.
    let primitives = u32::from_le_bytes(
        good[descriptor(table::PRIMITIVES, 0)..][..4]
            .try_into()
            .unwrap(),
    ) as usize;
    let mut bad = good.clone();
    put(&mut bad, primitives + 8, 1000);
    assert!(refuse(&bad));
    // ... and NONE there is fine: no indices.
    let mut ok = good.clone();
    put(&mut ok, primitives + 8, NONE);
    assert!(!refuse(&ok));

    // Every single-byte change either reads or is refused; none panics.
    for at in 0..good.len() {
        for flip in [0x01u8, 0x80, 0xFF] {
            let mut bad = good.clone();
            bad[at] ^= flip;
            let _ = refuse(&bad);
        }
    }
}

#[test]
#[allow(clippy::needless_range_loop)] // `t` names a table, and indexes the header too.
fn a_newer_minor_versions_longer_records_still_read() {
    // A minor version may add fields at the end of a record: rewrite the
    // payload with every record 8 bytes longer and the next minor, and the
    // fields this version knows read the same.
    let tile = small();
    let old = tile.as_bytes();
    let view = TileView::parse(old).unwrap();
    let mut new = old[..HEADER_BYTES as usize].to_vec();
    new[6..8].copy_from_slice(&(VERSION_MINOR + 1).to_le_bytes());
    let mut sections: Vec<u8> = Vec::new();
    let base = old.len();
    for t in 0..table::COUNT {
        let d = 48 + 12 * t;
        let offset = u32::from_le_bytes(old[d..d + 4].try_into().unwrap()) as usize;
        let count = u32::from_le_bytes(old[d + 4..d + 8].try_into().unwrap()) as usize;
        let stride = STRIDES[t] as usize;
        let longer = if t == table::STRINGS { 1 } else { stride + 8 };
        while !sections.len().is_multiple_of(8) {
            sections.push(0);
        }
        put(&mut new, d, (base + sections.len()) as u32);
        put(&mut new, d + 8, longer as u32);
        for i in 0..count {
            sections.extend_from_slice(&old[offset + i * stride..offset + (i + 1) * stride]);
            if t != table::STRINGS {
                sections.extend_from_slice(&[0xAB; 8]);
            }
        }
    }
    // The old payload (header, old tables and the accessors' data) stays in
    // place; the new tables follow it.
    let mut payload = old.to_vec();
    payload.extend_from_slice(&sections);
    while !payload.len().is_multiple_of(8) {
        payload.push(0);
    }
    payload[..HEADER_BYTES as usize].copy_from_slice(&new);
    let total = payload.len() as u32;
    put(&mut payload, 12, total);
    let newer = TileView::parse(&payload).unwrap();
    assert_eq!(newer.minor, VERSION_MINOR + 1);
    let (a, b) = (view.meshes().unwrap(), newer.meshes().unwrap());
    assert_eq!(a[0].0, b[0].0);
    assert_eq!(
        a[0].1[0].indices.unwrap().to_u32(),
        b[0].1[0].indices.unwrap().to_u32()
    );
    assert_eq!(
        a[0].1[0].attributes[0].1.to_f64(),
        b[0].1[0].attributes[0].1.to_f64()
    );
    let (a, b) = (
        view.property_tables().unwrap(),
        newer.property_tables().unwrap(),
    );
    assert_eq!(a[0].2[2].values.bytes, b[0].2[2].values.bytes);
}
