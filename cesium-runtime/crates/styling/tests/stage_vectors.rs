//! The stage catalog's reference vectors (CS-1907): `vectors/stages.json`,
//! the inputs and this crate's CPU forms' answers for every stage, the
//! attribute formats, the shape records, the terrain sample and the ramp
//! table (`src/vectors.rs`).
//!
//! The inputs are fixed, so this test rewrites the same file every time
//! (`CESIUM_RUNTIME_WRITE_FIXTURES=1`), and otherwise fails, naming the first
//! line that differs, when the file isn't what this build writes. The GPU
//! interpreter (CS-1911), the stage kernels and 2.0's binding (CS-1912) check
//! against the same file, within its stated tolerances.

use std::path::PathBuf;

fn path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("vectors")
        .join("stages.json")
}

#[test]
fn the_record_is_current() {
    let want = cesium_styling::vectors::record();
    if std::env::var_os("CESIUM_RUNTIME_WRITE_FIXTURES").is_some() {
        std::fs::create_dir_all(path().parent().unwrap()).unwrap();
        std::fs::write(path(), &want).unwrap();
    }
    let have = std::fs::read_to_string(path()).unwrap_or_default();
    if have != want {
        let line = have
            .lines()
            .zip(want.lines())
            .position(|(a, b)| a != b)
            .unwrap_or_else(|| have.lines().count().min(want.lines().count()));
        panic!(
            "vectors/stages.json is stale from line {}: run CESIUM_RUNTIME_WRITE_FIXTURES=1 cargo test -p cesium-styling",
            line + 1
        );
    }
}

#[test]
fn the_record_is_the_same_on_a_second_write() {
    assert_eq!(
        cesium_styling::vectors::record(),
        cesium_styling::vectors::record()
    );
}
