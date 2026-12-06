//! The ephemeris vector record (CS-1928): `vectors/ephemeris.txt`, which
//! `src/ephemeris/record.rs` writes from two hand-built kernels. This test
//! rewrites it (`CESIUM_RUNTIME_WRITE_FIXTURES=1`) and otherwise fails,
//! naming the line, when the file isn't what this build writes. It is
//! checked two more ways against the same bits: a WebAssembly build
//! (`scripts/math-vectors.mjs`) and 2.0's `@cesium/frames`
//! (`test/runtimeEphemerisRecord.test.ts` in Cesium 2.0's repository).

use cesium_frames::ephemeris::daf::Limits;
use cesium_frames::ephemeris::record::{self, Reader};
use cesium_frames::ephemeris::{Ephemeris, Kernel, Segment};

#[test]
fn the_record_is_what_this_build_writes() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/vectors/ephemeris.txt");
    let text = record::write();
    if std::env::var_os("CESIUM_RUNTIME_WRITE_FIXTURES").is_some() {
        std::fs::write(path, &text).unwrap();
    }
    let recorded = std::fs::read_to_string(path).unwrap();
    let ours: Vec<&str> = text.lines().collect();
    let theirs: Vec<&str> = recorded.lines().collect();
    let mut problems = Vec::new();
    for (i, (a, b)) in ours.iter().zip(&theirs).enumerate() {
        if a != b && problems.len() < 10 {
            problems.push(format!(
                "line {}: the record has\n  {b}\nthis build writes\n  {a}",
                i + 1
            ));
        }
    }
    if ours.len() != theirs.len() {
        problems.push(format!(
            "the record has {} lines, this build writes {}",
            theirs.len(),
            ours.len()
        ));
    }
    assert!(
        problems.is_empty(),
        "vectors/ephemeris.txt isn't what this build writes \
         (CESIUM_RUNTIME_WRITE_FIXTURES=1 rewrites it):\n{}",
        problems.join("\n")
    );
}

#[test]
fn every_case_gives_what_it_is_for() {
    let fixture = record::fixture();
    let cases = record::cases(&fixture);
    let mut refusals = std::collections::BTreeSet::new();
    for case in &cases {
        let bytes = record::patched(&fixture[case.kernel], &case.patches);
        let got = record::outcome(&bytes, case.reader);
        assert_eq!(got, case.expected, "case {}", case.name);
        refusals.insert(got);
    }
    // Every refusal 2.0 shares, and one of the runtime's own, has a case.
    for name in [
        "accepted",
        "short",
        "unknown_id",
        "not_little_endian",
        "bad_summary_format",
        "corrupt_chain",
        "corrupt_summary_record",
        "data_outside_file",
        "wrong_summary_size",
        "not_spk",
        "unsupported_type",
        "type2_too_short",
        "type2_interval",
        "type2_trailer",
        "type2_start",
        "state_address_range",
        "state_trailer",
        "state_window",
        "state_step",
        "state_epochs",
        "state_times",
    ] {
        assert!(refusals.contains(name), "no case gives {name}");
    }
    assert!(cases.iter().any(|c| c.reader == Reader::Daf));
}

#[test]
fn the_fixture_holds_every_segment_type() {
    let fixture = record::fixture();
    let limits = Limits::default();
    let spk = Kernel::read_spk(&fixture[0], &limits).unwrap();
    let kinds: Vec<i32> = spk
        .segments
        .iter()
        .map(|s| match s {
            Segment::Chebyshev(_) => 2,
            Segment::States(s) => s.kind,
        })
        .collect();
    assert_eq!(kinds, [2, 2, 2, 8, 9, 12, 13]);
    let pck = Kernel::read(&fixture[1], &limits).unwrap();
    assert_eq!(pck.segments.len(), 1);
    let text = record::write();
    assert!(!text.contains("refused 0") && !text.contains("ephemeris refused"));
    for name in record::FUNCTIONS {
        let answered = text
            .lines()
            .filter(|l| l.starts_with(&format!("eph {name} ")) && !l.ends_with("refused"))
            .count();
        assert!(answered >= 80, "{name}: {answered} answered");
    }
    eprintln!(
        "{} lines in the ephemeris record, {} bytes",
        text.lines().filter(|l| !l.starts_with('#')).count(),
        text.len()
    );
}

#[test]
fn every_answer_names_its_ephemeris() {
    let fixture = record::fixture();
    let e = Ephemeris::from_kernels(
        &fixture[0],
        "planets.bsp sha256:00",
        &fixture[1],
        "moon.bpc sha256:11",
        &Limits::default(),
    )
    .unwrap();
    let t = (record::SPAN[0] + record::SPAN[1]) / 2.0;
    let answer = e.sun(t).unwrap();
    assert_eq!(answer.ephemeris.planets.label, "planets.bsp sha256:00");
    assert_eq!(
        answer.ephemeris.planets.internal_name,
        "CESIUM-FRAMES RECORD SPK"
    );
    assert_eq!(answer.ephemeris.planets.bytes, fixture[0].len());
    let answer = e.moon_mean_earth(t).unwrap();
    assert_eq!(answer.ephemeris.orientation.label, "moon.bpc sha256:11");
    assert_eq!(
        answer.ephemeris.orientation.internal_name,
        "CESIUM-FRAMES RECORD PCK"
    );
    assert_eq!(e.name(), answer.ephemeris);
}
