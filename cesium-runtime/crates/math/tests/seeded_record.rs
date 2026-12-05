//! The seeded cross-build record (CS-1812): `vectors/seeded.txt` holds a
//! digest for each block of `src/seeded.rs`'s lines, written on arm64. This
//! test runs on whatever architecture builds it (`cargo test` in CI on
//! x86_64, on this Mac for arm64, on the Windows machine for x86_64) and
//! fails, naming the group and the block's first input, when this build's
//! results aren't the record's. `CESIUM_RUNTIME_WRITE_FIXTURES=1` rewrites
//! the file (do it on arm64, after `scripts/math-cross-build.mjs` shows the
//! builds agree).
//!
//! A block that differs is found line by line with `scripts/math-cross-build.mjs`
//! (it compares full dumps) or `--example math_seeded -- full`.

use cesium_math::seeded;
use std::path::PathBuf;

fn record_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("vectors/seeded.txt")
}

#[test]
fn this_build_agrees_with_the_record() {
    let ours = seeded::digests(seeded::SEED, seeded::COUNT);
    if std::env::var_os("CESIUM_RUNTIME_WRITE_FIXTURES").is_some() {
        std::fs::write(record_path(), &ours).expect("write vectors/seeded.txt");
        return;
    }
    let record = std::fs::read_to_string(record_path()).expect("vectors/seeded.txt");
    let record_lines: Vec<&str> = record.lines().collect();
    let our_lines: Vec<&str> = ours.lines().collect();
    let mut differing = Vec::new();
    for (theirs, mine) in record_lines.iter().zip(&our_lines) {
        if theirs != mine {
            let mut parts = mine.split(' ');
            differing.push(format!(
                "{} from input {}: record {}, this build {}",
                parts.next().unwrap_or(""),
                parts.next().unwrap_or(""),
                theirs.rsplit(' ').next().unwrap_or(""),
                mine.rsplit(' ').next().unwrap_or(""),
            ));
        }
    }
    assert_eq!(
        record_lines.len(),
        our_lines.len(),
        "the record has {} lines, this build writes {}",
        record_lines.len(),
        our_lines.len()
    );
    assert!(
        differing.is_empty(),
        "{} of {} blocks differ on {} {}:\n{}",
        differing.len(),
        our_lines.len(),
        std::env::consts::ARCH,
        std::env::consts::OS,
        differing.join("\n")
    );
}
