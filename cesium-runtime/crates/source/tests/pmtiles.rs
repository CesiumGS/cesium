//! The PMTiles reader (CS-1798) on archives written here: a host opens an
//! archive by byte range, follows leaf directories through the index, and
//! decodes tiles that match the MVT reader's; then hostile archives and
//! forged indexes, each refused within a stated limit, and seeded mutations
//! that must refuse or decode, never panic.

mod common;

use cesium_decoded_tile::{Budget, Refusal, TileView};
use cesium_source::mvt::decode_mvt;
use cesium_source::pmtiles::{
    FIRST_BYTES, KIND, MAX_CACHED_LEAVES, MAX_DEPTH, MAX_ENTRIES, MAX_INDEX_ROUNDS, tile_id,
};
use cesium_source::{Need, Reader, Step, TileKey, TileStep, gzip, reader};
use common::*;

fn r() -> &'static dyn Reader {
    reader(KIND).unwrap()
}

/// Opens an archive as a host does: the index.
fn open(bytes: &[u8]) -> Result<Vec<u8>, Refusal> {
    let mut b = Budget::job();
    let mut step = r().open(&[], &mut b)?;
    loop {
        match step {
            Step::Ready { index } => return Ok(index),
            Step::Needs { state, needs } => {
                assert_eq!(
                    needs,
                    vec![Need::Range {
                        resource: 0,
                        start: 0,
                        length: FIRST_BYTES
                    }]
                );
                step = r().feed(&state, 0, &fetch(bytes, &needs[0]), &mut b)?;
            }
        }
    }
}

/// A tile's needs, growing `index` by each leaf directory it asks for
/// first; with how many leaves it fetched.
fn tile(bytes: &[u8], index: &mut Vec<u8>, key: TileKey) -> Result<(Vec<Need>, usize), Refusal> {
    let mut leaves = 0;
    loop {
        match r().tile(index, key, &mut Budget::job())? {
            TileStep::Tile(needs) => return Ok((needs, leaves)),
            TileStep::Index { state, needs } => {
                assert_eq!(needs.len(), 1);
                leaves += 1;
                assert!(
                    leaves <= MAX_INDEX_ROUNDS,
                    "a tile takes at most MAX_INDEX_ROUNDS index rounds"
                );
                match r().feed(&state, 0, &fetch(bytes, &needs[0]), &mut Budget::job())? {
                    Step::Ready { index: grown } => *index = grown,
                    Step::Needs { .. } => panic!("a leaf answers ready"),
                }
            }
        }
    }
}

fn decode(
    bytes: &[u8],
    index: &[u8],
    key: TileKey,
    needs: &[Need],
) -> Result<cesium_decoded_tile::DecodedTile, Refusal> {
    let parts: Vec<Vec<u8>> = needs.iter().map(|n| fetch(bytes, n)).collect();
    let parts: Vec<&[u8]> = parts.iter().map(|p| &p[..]).collect();
    r().decode(index, key, &parts, &mut Budget::job())
}

/// The keys next to `key` along the Hilbert curve, after it.
fn after(key: TileKey, n: u64) -> Vec<TileKey> {
    let id = tile_id(key).unwrap();
    let side = 1u32 << key.level;
    let mut by_id = std::collections::HashMap::new();
    for x in key.x.saturating_sub(32)..(key.x + 32).min(side) {
        for y in key.y.saturating_sub(32)..(key.y + 32).min(side) {
            let k = TileKey {
                level: key.level,
                x,
                y,
            };
            by_id.insert(tile_id(k).unwrap(), k);
        }
    }
    (1..=n).map(|step| by_id[&(id + step)]).collect()
}

#[test]
fn opens_an_archive_and_decodes_its_tiles_as_the_mvt_reader_does() {
    for gzip_on in [true, false] {
        let sample = tile_bytes(&sample());
        let next = after(KEY, 3);
        // Two tiles with the same bytes at consecutive IDs share one run.
        let tiles = vec![
            (KEY, sample.clone()),
            (next[0], tile_bytes(&neighbor())),
            (next[1], tile_bytes(&neighbor())),
        ];
        let a = archive(&tiles, None, gzip_on);
        let mut index = open(&a.bytes).unwrap();

        let (needs, leaves) = tile(&a.bytes, &mut index, KEY).unwrap();
        assert_eq!(leaves, 0);
        let [
            Need::Range {
                resource: 0,
                start,
                length,
            },
        ] = needs[..]
        else {
            panic!("one range")
        };
        assert!(start >= a.data_offset);
        let tile_bytes_in_archive = fetch(&a.bytes, &needs[0]);
        assert_eq!(gzip::is_gzip(&tile_bytes_in_archive), gzip_on);
        assert_eq!(length as usize, tile_bytes_in_archive.len());
        let decoded = decode(&a.bytes, &index, KEY, &needs).unwrap();
        let direct = decode_mvt(KEY, &sample, &mut Budget::job()).unwrap();
        assert_eq!(decoded.as_bytes(), direct.as_bytes());

        // The run: both keys find the same bytes, each decoded at its own key.
        let (first, _) = tile(&a.bytes, &mut index, next[0]).unwrap();
        let (second, _) = tile(&a.bytes, &mut index, next[1]).unwrap();
        assert_eq!(first, second);
        let one = decode(&a.bytes, &index, next[1], &second).unwrap();
        assert_eq!(
            TileView::parse(one.as_bytes())
                .unwrap()
                .meshes()
                .unwrap()
                .len(),
            1
        );

        // A tile the archive doesn't hold, and one past its zooms: no needs,
        // and an empty tile.
        for key in [
            next[2],
            TileKey {
                level: 15,
                x: 0,
                y: 0,
            },
        ] {
            let (needs, _) = tile(&a.bytes, &mut index, key).unwrap();
            assert!(needs.is_empty());
            let empty = decode(&a.bytes, &index, key, &[]).unwrap();
            assert!(
                TileView::parse(empty.as_bytes())
                    .unwrap()
                    .meshes()
                    .unwrap()
                    .is_empty()
            );
        }
        // Parts that don't match the needs.
        assert!(r().decode(&index, KEY, &[], &mut Budget::job()).is_err());
        assert!(
            r().decode(
                &index,
                KEY,
                &[&tile_bytes_in_archive[1..]],
                &mut Budget::job()
            )
            .is_err()
        );
        assert!(
            r().decode(&index, next[2], &[&[1, 2]], &mut Budget::job())
                .is_err()
        );
    }
}

#[test]
fn follows_leaf_directories_through_the_index_and_holds_a_bounded_number() {
    let sample = tile_bytes(&sample());
    let keys = after(KEY, 2);
    let tiles = vec![
        (KEY, sample.clone()),
        (keys[0], tile_bytes(&neighbor())),
        (keys[1], sample.clone()),
    ];
    let a = archive(&tiles, Some(1), true);
    let mut index = open(&a.bytes).unwrap();
    let before = index.len();

    // The first tile needs its leaf first; then the tile.
    let TileStep::Index { needs, .. } = r().tile(&index, KEY, &mut Budget::job()).unwrap() else {
        panic!("a leaf first");
    };
    let [Need::Range { start, .. }] = needs[..] else {
        panic!()
    };
    assert!(start >= a.leaf_offset && start < a.data_offset);
    let (needs, leaves) = tile(&a.bytes, &mut index, KEY).unwrap();
    assert_eq!(leaves, 1);
    assert!(index.len() > before);
    let decoded = decode(&a.bytes, &index, KEY, &needs).unwrap();
    assert_eq!(
        decoded.as_bytes(),
        decode_mvt(KEY, &sample, &mut Budget::job())
            .unwrap()
            .as_bytes()
    );
    // Asked again, the leaf is in the index.
    assert_eq!(tile(&a.bytes, &mut index, KEY).unwrap().1, 0);
    // A decode before the leaf is in the index is refused.
    let fresh = open(&a.bytes).unwrap();
    assert_eq!(
        r().decode(&fresh, KEY, &[], &mut Budget::job()).map(|_| ()),
        Err(Refusal(
            "a tile whose leaf directory the index doesn't hold"
        ))
    );

    // 70 tiles in 70 leaves: the index holds at most MAX_CACHED_LEAVES of
    // them, the oldest dropped first.
    let many: Vec<TileKey> = std::iter::once(KEY).chain(after(KEY, 69)).collect();
    let tiles: Vec<_> = many.iter().map(|&k| (k, tile_bytes(&neighbor()))).collect();
    // Distinct bytes per tile, so no runs merge them.
    let tiles: Vec<_> = tiles
        .into_iter()
        .enumerate()
        .map(|(i, (k, mut b))| {
            b.extend_from_slice(&[0x78, i as u8]); // field 15, varint: an unknown field
            (k, b)
        })
        .collect();
    let a = archive(&tiles, Some(1), true);
    let mut index = open(&a.bytes).unwrap();
    for &k in &many {
        assert_eq!(tile(&a.bytes, &mut index, k).unwrap().1, 1);
    }
    let held = |index: &[u8]| u32::from_le_bytes(index[12..16].try_into().unwrap()) as usize;
    assert_eq!(held(&index), 1 + MAX_CACHED_LEAVES); // the root and 64 leaves
    // The newest is held; the oldest was dropped and is fetched again.
    assert_eq!(tile(&a.bytes, &mut index, many[69]).unwrap().1, 0);
    assert_eq!(tile(&a.bytes, &mut index, many[0]).unwrap().1, 1);
}

/// The first 127 bytes of an archive with `edit` applied to its header.
fn with_header(edit: impl Fn(&mut Vec<u8>)) -> Vec<u8> {
    let mut a = archive(&[(KEY, tile_bytes(&neighbor()))], None, true).bytes;
    edit(&mut a);
    a
}

#[test]
fn refuses_hostile_headers_by_name() {
    let cases: Vec<(Vec<u8>, &str)> = vec![
        (with_header(|h| h[0] = b'X'), "not a PMTiles archive"),
        (with_header(|h| h.truncate(126)), "not a PMTiles archive"),
        (
            with_header(|h| h[7] = 2),
            "a PMTiles archive of a version other than 3",
        ),
        (
            with_header(|h| h[99] = 2),
            "a PMTiles archive of tiles other than MVT",
        ),
        (
            with_header(|h| h[97] = 3),
            "a PMTiles compression the reader doesn't read (brotli or zstd)",
        ),
        (
            with_header(|h| h[98] = 4),
            "a PMTiles compression the reader doesn't read (brotli or zstd)",
        ),
        (
            with_header(|h| h[98] = 9),
            "a PMTiles compression the specification doesn't have",
        ),
        (
            with_header(|h| h[101] = 31),
            "a PMTiles archive's zooms out of order or past MAX_LEVEL",
        ),
        (
            with_header(|h| (h[100], h[101]) = (5, 4)),
            "a PMTiles archive's zooms out of order or past MAX_LEVEL",
        ),
        (
            with_header(|h| h[8..16].copy_from_slice(&16_380u64.to_le_bytes())),
            "a PMTiles root directory past the archive's first 16 KiB",
        ),
        (
            with_header(|h| h[16..24].copy_from_slice(&u64::MAX.to_le_bytes())),
            "a PMTiles root directory past the archive's first 16 KiB",
        ),
        (
            with_header(|h| h[48..56].copy_from_slice(&u64::MAX.to_le_bytes())),
            "a PMTiles section past 2^64 bytes",
        ),
    ];
    for (bytes, want) in cases {
        assert_eq!(open(&bytes), Err(Refusal(want)), "{want}");
    }
    // A root that states more bytes than the archive has.
    let short = with_header(|h| h[16..24].copy_from_slice(&4000u64.to_le_bytes()));
    assert_eq!(
        open(&short[..200]),
        Err(Refusal("a source's bytes end before what they state"))
    );
    // More bytes than the first need asked for.
    let mut b = Budget::job();
    assert!(
        r().feed(&[], 0, &vec![0u8; FIRST_BYTES as usize + 1], &mut b)
            .is_err()
    );
    assert!(r().feed(&[], 1, &[], &mut b).is_err());
    assert!(r().open(&[1], &mut b).is_err());
}

/// An archive whose root directory is `root`, uncompressed.
fn with_root(root: &[u8]) -> Vec<u8> {
    let mut a = archive(&[(KEY, tile_bytes(&neighbor()))], None, false).bytes;
    let old = u64::from_le_bytes(a[16..24].try_into().unwrap()) as usize;
    a.splice(127..127 + old, root.iter().copied());
    a[16..24].copy_from_slice(&(root.len() as u64).to_le_bytes());
    a
}

#[test]
fn refuses_hostile_directories_by_name() {
    let id = tile_id(KEY).unwrap();
    // 2^40 entries stated in a few bytes.
    let mut huge = Vec::new();
    varint(&mut huge, 1 << 40);
    huge.extend_from_slice(&[1, 1, 1, 1]);
    let cases: Vec<(Vec<u8>, &str)> = vec![
        (huge, "a PMTiles directory past MAX_ENTRIES or its bytes"),
        (
            directory(&[(id, 0, 10, 1), (id, 10, 10, 1)]),
            "a PMTiles directory out of tile ID order",
        ),
        (directory(&[(id, 0, 0, 1)]), "a PMTiles entry of length 0"),
        (
            [directory(&[(id, 0, 10, 1)]), vec![0]].concat(),
            "a PMTiles directory with bytes past its entries",
        ),
        // A first entry whose offset says "after the last one".
        (
            {
                let mut d = directory(&[(id, 5, 10, 1)]);
                *d.last_mut().unwrap() = 0;
                d
            },
            "a PMTiles directory that doesn't hold",
        ),
    ];
    for (root, want) in cases {
        assert_eq!(open(&with_root(&root)), Err(Refusal(want)), "{want}");
    }
    // A gzip bomb for a root directory: 5 MiB of zeros in a few KiB.
    let mut a = archive(&[(KEY, tile_bytes(&neighbor()))], None, true).bytes;
    let bomb = gzip::compress(&vec![0u8; 5 << 20]);
    assert!(bomb.len() < 16_000);
    let old = u64::from_le_bytes(a[16..24].try_into().unwrap()) as usize;
    a.splice(127..127 + old, bomb.iter().copied());
    a[16..24].copy_from_slice(&(bomb.len() as u64).to_le_bytes());
    assert_eq!(
        open(&a),
        Err(Refusal("a PMTiles directory past MAX_DIRECTORY_BYTES"))
    );
    // A tile entry past the archive's tile data.
    let a = with_root(&directory(&[(id, 1 << 30, 10, 1)]));
    let mut index = open(&a).unwrap();
    assert_eq!(
        tile(&a, &mut index, KEY),
        Err(Refusal("a PMTiles tile past the archive's tile data"))
    );
}

#[test]
fn refuses_a_leaf_that_points_to_itself_past_max_depth() {
    // A leaf directory of one leaf entry, its own offset and length.
    let mut length = 1u32;
    let mut leaf = Vec::new();
    for _ in 0..4 {
        leaf = directory(&[(0, 0, length, 0)]);
        length = leaf.len() as u32;
    }
    assert_eq!(leaf.len() as u32, length);
    let root = directory(&[(0, 0, length, 0)]);
    let mut a = archive(&[(KEY, tile_bytes(&neighbor()))], None, false).bytes;
    let old_root = u64::from_le_bytes(a[16..24].try_into().unwrap()) as usize;
    let leaf_offset =
        u64::from_le_bytes(a[40..48].try_into().unwrap()) as usize - old_root + root.len();
    a.splice(127..127 + old_root, root.iter().copied());
    a[16..24].copy_from_slice(&(root.len() as u64).to_le_bytes());
    // Shift the later sections' offsets, then put the leaf at the leaf section.
    for at in [24, 40, 56] {
        let v = u64::from_le_bytes(a[at..at + 8].try_into().unwrap()) - old_root as u64
            + root.len() as u64;
        a[at..at + 8].copy_from_slice(&v.to_le_bytes());
    }
    a[48..56].copy_from_slice(&u64::from(length).to_le_bytes());
    a.splice(leaf_offset..leaf_offset, leaf.iter().copied());
    let data = u64::from_le_bytes(a[56..64].try_into().unwrap()) + u64::from(length);
    a[56..64].copy_from_slice(&data.to_le_bytes());
    let mut index = open(&a).unwrap();
    assert_eq!(
        tile(&a, &mut index, KEY),
        Err(Refusal("a PMTiles directory chain past MAX_DEPTH"))
    );
}

#[test]
fn refuses_forged_states_and_indexes_and_every_mutation_without_panicking() {
    let keys = after(KEY, 2);
    let tiles = vec![
        (KEY, tile_bytes(&sample())),
        (keys[0], tile_bytes(&neighbor())),
        (keys[1], tile_bytes(&neighbor())),
    ];
    let a = archive(&tiles, Some(1), true);
    let mut index = open(&a.bytes).unwrap();
    let (needs, _) = tile(&a.bytes, &mut index, KEY).unwrap();
    let part = fetch(&a.bytes, &needs[0]);
    let TileStep::Index { state, needs: leaf } = r()
        .tile(&open(&a.bytes).unwrap(), keys[0], &mut Budget::job())
        .unwrap()
    else {
        panic!();
    };
    let leaf = fetch(&a.bytes, &leaf[0]);

    // Forged states.
    let mut b = Budget::job();
    assert_eq!(
        r().feed(b"XXXX", 0, &leaf, &mut b),
        Err(Refusal("not a PMTiles reader's state"))
    );
    assert_eq!(
        r().feed(&state, 0, &leaf[1..], &mut b),
        Err(Refusal("a PMTiles leaf directory of the wrong size"))
    );

    // Every truncation of the index, the state and the archive's first bytes.
    for len in 0..index.len() {
        let _ = r().tile(&index[..len], KEY, &mut Budget::job());
        let _ = r().decode(&index[..len], KEY, &[&part], &mut Budget::job());
    }
    for len in 0..state.len() {
        let _ = r().feed(&state[..len], 0, &leaf, &mut Budget::job());
    }
    for len in 0..a.bytes.len().min(FIRST_BYTES as usize) {
        let _ = open(&a.bytes[..len]);
    }

    // Seeded mutations of the index, the state, the archive and the leaf.
    let mut rng = Rng(0x0001_798f);
    let keys3 = [KEY, keys[0], keys[1]];
    for i in 0..3000 {
        let key = keys3[i % 3];
        let forged = rng.mutate(&index);
        let _ = r().tile(&forged, key, &mut Budget::job());
        let _ = r().decode(&forged, key, &[&part], &mut Budget::job());
        let _ = r().feed(&rng.mutate(&state), 0, &leaf, &mut Budget::job());
        let _ = r().feed(&state, 0, &rng.mutate(&leaf), &mut Budget::job());
        let damaged = rng.mutate(&a.bytes);
        if let Ok(mut ix) = open(&damaged)
            && let Ok((needs, _)) = tile(&damaged, &mut ix, key)
        {
            let _ = decode(&damaged, &ix, key, &needs);
        }
    }
}

/// A directory of `MAX_ENTRIES` entries: run-of-one tiles at IDs from 0,
/// then `last` (ID, offset, length, run) at the end.
fn full_directory(last: &[Entry]) -> Vec<u8> {
    let fill = MAX_ENTRIES as usize - last.len();
    let mut entries: Vec<Entry> = (0..fill as u64).map(|i| (i, i, 1, 1)).collect();
    entries.extend_from_slice(last);
    gzip::compress(&directory(&entries))
}

/// The worst case for a tile's index rounds: the root and three levels of
/// leaves, every directory of `MAX_ENTRIES` entries (12 MiB parsed), and
/// three other full leaves the index already holds.
struct Worst {
    bytes: Vec<u8>,
    /// Three keys behind the other leaves, then the key behind the chain.
    keys: Vec<TileKey>,
}

fn worst() -> Worst {
    let base = TileKey {
        level: 14,
        x: 9000,
        y: 5000,
    };
    let mut keys = vec![base];
    keys.extend(after(base, 3));
    let ids: Vec<u64> = keys.iter().map(|&k| tile_id(k).unwrap()).collect();
    assert!(ids[0] > MAX_ENTRIES);
    let tile = gzip::compress(&tile_bytes(&neighbor()));
    let t = tile.len() as u32;
    // The leaf section: the chain's deepest leaf first, so each leaf knows
    // where the one it points to is; then the three others.
    let l3 = full_directory(&[(ids[3], 0, t, 1)]);
    let l2 = full_directory(&[(ids[3], 0, l3.len() as u32, 0)]);
    let l1 = full_directory(&[(ids[3], l3.len() as u64, l2.len() as u32, 0)]);
    let mut root_entries = Vec::new();
    let mut leaves = [l3, l2].concat();
    let l1_entry = (ids[3], leaves.len() as u64, l1.len() as u32, 0);
    leaves.extend_from_slice(&l1);
    for &id in &ids[..3] {
        let other = full_directory(&[(id, 0, t, 1)]);
        root_entries.push((id, leaves.len() as u64, other.len() as u32, 0));
        leaves.extend_from_slice(&other);
    }
    root_entries.push(l1_entry);
    let root = full_directory(&root_entries);
    assert!(root.len() as u64 + 127 <= FIRST_BYTES);

    let root_offset = 127u64;
    let leaf_offset = root_offset + root.len() as u64;
    let data_offset = leaf_offset + leaves.len() as u64;
    let mut h = b"PMTiles".to_vec();
    h.push(3);
    for v in [
        root_offset,
        root.len() as u64,
        0,
        0,
        leaf_offset,
        leaves.len() as u64,
        data_offset,
        u64::from(t),
        1,
        1,
        1,
    ] {
        h.extend_from_slice(&v.to_le_bytes());
    }
    h.extend_from_slice(&[1, 2, 2, 1, 0, 14]);
    h.extend_from_slice(&[0u8; 4 * 4 + 1 + 8]);
    assert_eq!(h.len(), 127);
    let mut bytes = h;
    bytes.extend_from_slice(&root);
    bytes.extend_from_slice(&leaves);
    bytes.extend_from_slice(&tile);
    Worst { bytes, keys }
}

#[test]
fn a_tiles_index_rounds_end_within_max_index_rounds_at_the_worst_case() {
    assert_eq!(MAX_INDEX_ROUNDS, 3);
    assert_eq!(MAX_INDEX_ROUNDS, MAX_DEPTH - 1);
    assert_eq!(cesium_source::MAX_INDEX_ROUNDS, 3);
    let w = worst();
    let target = w.keys[3];

    // From a fresh index: one round for each level of leaves, then the tile.
    let mut index = open(&w.bytes).unwrap();
    let (needs, rounds) = tile(&w.bytes, &mut index, target).unwrap();
    assert_eq!(rounds, MAX_INDEX_ROUNDS);
    assert_eq!(needs.len(), 1);
    assert!(decode(&w.bytes, &index, target, &needs).is_ok());

    // The chain's first leaf held, then three other full leaves fed after
    // it, so it is the oldest leaf in an index near MAX_STATE_BYTES: the
    // tile's walk still stays through each round, and the two leaves left
    // take two rounds, not more.
    let mut index = open(&w.bytes).unwrap();
    let TileStep::Index { state, needs } = r().tile(&index, target, &mut Budget::job()).unwrap()
    else {
        panic!("the chain's first leaf");
    };
    let Step::Ready { index: grown } = r()
        .feed(&state, 0, &fetch(&w.bytes, &needs[0]), &mut Budget::job())
        .unwrap()
    else {
        panic!("ready");
    };
    index = grown;
    for &other in &w.keys[..3] {
        let (_, rounds) = tile(&w.bytes, &mut index, other).unwrap();
        assert_eq!(rounds, 1);
    }
    assert!(index.len() > 60 << 20);
    let (needs, rounds) = tile(&w.bytes, &mut index, target).unwrap();
    assert_eq!(rounds, 2);
    assert!(decode(&w.bytes, &index, target, &needs).is_ok());
    // And the leaves the tile walked are still there: no round now.
    assert_eq!(tile(&w.bytes, &mut index, target).unwrap().1, 0);
}

/// An archive whose root points to a chain of `levels` leaf directories,
/// each a different range of the leaf section, the last holding `key`'s
/// tile.
fn chain(levels: usize, key: TileKey) -> Vec<u8> {
    let id = tile_id(key).unwrap();
    let tile = gzip::compress(&tile_bytes(&neighbor()));
    let t = tile.len() as u32;
    // The leaf section, the deepest leaf first, so each leaf knows where
    // the one it points to is.
    let mut leaves = Vec::new();
    let mut entry = (id, 0, t, 1);
    for _ in 0..levels {
        let leaf = gzip::compress(&directory(&[entry]));
        entry = (id, leaves.len() as u64, leaf.len() as u32, 0);
        leaves.extend_from_slice(&leaf);
    }
    let root = gzip::compress(&directory(&[entry]));
    let root_offset = 127u64;
    let leaf_offset = root_offset + root.len() as u64;
    let data_offset = leaf_offset + leaves.len() as u64;
    let mut h = b"PMTiles".to_vec();
    h.push(3);
    for v in [
        root_offset,
        root.len() as u64,
        0,
        0,
        leaf_offset,
        leaves.len() as u64,
        data_offset,
        u64::from(t),
        1,
        1,
        1,
    ] {
        h.extend_from_slice(&v.to_le_bytes());
    }
    h.extend_from_slice(&[1, 2, 2, 1, 0, 14]);
    h.extend_from_slice(&[0u8; 4 * 4 + 1 + 8]);
    assert_eq!(h.len(), 127);
    let mut bytes = h;
    bytes.extend_from_slice(&root);
    bytes.extend_from_slice(&leaves);
    bytes.extend_from_slice(&tile);
    bytes
}

#[test]
fn refuses_a_fourth_level_of_leaves_after_three_rounds_with_no_fourth_fetch() {
    let key = TileKey {
        level: 14,
        x: 9000,
        y: 5000,
    };
    // Three levels of leaves: a round for each, then the tile.
    let three = chain(MAX_DEPTH - 1, key);
    let mut index = open(&three).unwrap();
    let (needs, rounds) = tile(&three, &mut index, key).unwrap();
    assert_eq!(rounds, MAX_INDEX_ROUNDS);
    assert!(decode(&three, &index, key, &needs).is_ok());

    // Four: the same three rounds, each fetching one leaf, then a refusal,
    // not a fourth round that fetches the fourth leaf.
    let four = chain(MAX_DEPTH, key);
    let mut index = open(&four).unwrap();
    let mut fetched = Vec::new();
    let refusal = loop {
        match r().tile(&index, key, &mut Budget::job()) {
            Err(refusal) => break refusal,
            Ok(TileStep::Tile(_)) => panic!("a tile behind a fourth level of leaves"),
            Ok(TileStep::Index { state, needs }) => {
                assert_eq!(needs.len(), 1);
                fetched.push(needs[0].clone());
                assert!(fetched.len() <= MAX_INDEX_ROUNDS, "a fourth round");
                match r()
                    .feed(&state, 0, &fetch(&four, &needs[0]), &mut Budget::job())
                    .unwrap()
                {
                    Step::Ready { index: grown } => index = grown,
                    Step::Needs { .. } => panic!("a leaf answers ready"),
                }
            }
        }
    };
    assert_eq!(fetched.len(), MAX_INDEX_ROUNDS);
    assert_eq!(refusal, Refusal("a PMTiles directory chain past MAX_DEPTH"));
}

#[test]
fn refuses_a_directory_one_entry_past_max_entries() {
    let entries: Vec<Entry> = (0..=MAX_ENTRIES).map(|i| (i, i, 1, 1)).collect();
    let root = gzip::compress(&directory(&entries));
    let mut a = archive(&[(KEY, tile_bytes(&neighbor()))], None, true).bytes;
    let old = u64::from_le_bytes(a[16..24].try_into().unwrap()) as usize;
    a.splice(127..127 + old, root.iter().copied());
    a[16..24].copy_from_slice(&(root.len() as u64).to_le_bytes());
    assert_eq!(
        open(&a),
        Err(Refusal("a PMTiles directory past MAX_ENTRIES or its bytes"))
    );
}

#[test]
fn steps_carry_their_version_and_kind_and_unknown_index_versions_are_refused() {
    use cesium_source::{encode_step, encode_tile_step};
    let word = |b: &[u8], at: usize| u32::from_le_bytes(b[at..at + 4].try_into().unwrap());
    let mut b = Budget::job();
    // Step 0.2; what 0 for an index round, 2 for a tile's needs, 1 for ready.
    let round = TileStep::Index {
        state: vec![1, 2],
        needs: vec![],
    };
    for (bytes, what) in [
        (encode_tile_step(&round, &mut b).unwrap(), 0),
        (
            encode_tile_step(&TileStep::Tile(vec![]), &mut b).unwrap(),
            2,
        ),
        (
            encode_step(&Step::Ready { index: vec![0] }, &mut b).unwrap(),
            1,
        ),
    ] {
        assert_eq!(&bytes[0..4], b"CRSS");
        assert_eq!(word(&bytes, 4), 2 << 16);
        assert_eq!(word(&bytes, 16), what);
    }
    // What the readers read back, the index and the leaf state, carry their
    // own magic and version: another version is refused.
    let a = archive(&[(KEY, tile_bytes(&neighbor()))], Some(1), true);
    let index = open(&a.bytes).unwrap();
    let mut newer = index.clone();
    newer[4] = 2;
    assert_eq!(
        r().tile(&newer, KEY, &mut Budget::job()),
        Err(Refusal("not a PMTiles source's index"))
    );
    let mvt = reader(cesium_source::mvt::KIND).unwrap();
    let Step::Ready {
        index: mut mvt_index,
    } = mvt.open(&[], &mut Budget::job()).unwrap()
    else {
        panic!("an MVT source is ready at open");
    };
    mvt_index[4] = 2;
    assert_eq!(
        mvt.tile(&mvt_index, KEY, &mut Budget::job()),
        Err(Refusal("not an MVT source's index"))
    );
}
