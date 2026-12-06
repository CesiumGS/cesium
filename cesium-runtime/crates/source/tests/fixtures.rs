//! The recorded tile and archive in `fixtures/` (CS-1798): written by this
//! test from `tests/common`'s writers, never downloaded, so they hold no
//! provider's data. Cesium 2.0's `test/runtimeSourceReaders.test.ts` reads
//! them to run the readers on worker threads. `CESIUM_RUNTIME_WRITE_FIXTURES=1`
//! rewrites them; otherwise this fails when they are stale.
//!
//! - `sample.mvt`: the sample tile's three layers, at `common::KEY`
//!   (level 10, column 301, row 385).
//! - `sample.pmtiles`: the sample tile at `KEY` and the neighbor tile at the
//!   next key along the Hilbert curve (level 10, column 301, row 384), gzip'd,
//!   each in a leaf directory of its own.

mod common;

use std::path::PathBuf;

use cesium_decoded_tile::{Budget, TileView};
use cesium_source::TileKey;
use cesium_source::mvt::decode_mvt;
use cesium_source::pmtiles::tile_id;
use common::*;

/// The archive's second key.
const NEXT: TileKey = TileKey {
    level: 10,
    x: 301,
    y: 384,
};

fn check(name: &str, bytes: &[u8]) {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("fixtures")
        .join(name);
    if std::env::var_os("CESIUM_RUNTIME_WRITE_FIXTURES").is_some() {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, bytes).unwrap();
    }
    let committed = std::fs::read(&path).unwrap_or_default();
    assert!(
        committed == bytes,
        "fixtures/{name} is stale: run with CESIUM_RUNTIME_WRITE_FIXTURES=1"
    );
}

#[test]
fn the_recorded_tile_and_archive_are_current() {
    assert_eq!(tile_id(NEXT).unwrap(), tile_id(KEY).unwrap() + 1);
    let tile = tile_bytes(&sample());
    let decoded = decode_mvt(KEY, &tile, &mut Budget::job()).unwrap();
    assert_eq!(
        TileView::parse(decoded.as_bytes())
            .unwrap()
            .meshes()
            .unwrap()
            .len(),
        3
    );
    check("sample.mvt", &tile);
    let a = archive(
        &[(KEY, tile), (NEXT, tile_bytes(&neighbor()))],
        Some(1),
        true,
    );
    check("sample.pmtiles", &a.bytes);
}
