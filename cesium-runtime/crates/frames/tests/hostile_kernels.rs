//! The readers on hostile bytes (CS-1792: untrusted input, refused within
//! stated limits, no panic). Seeded mutations of the record's two kernels,
//! each read as a kernel and, when it reads, as an ephemeris evaluated across
//! its span; and truncations at every record boundary. A panic fails the
//! test. The mutations are fixed, so a failure names a case that repeats.

use cesium_frames::ephemeris::chebyshev::MAX_COEFFICIENTS;
use cesium_frames::ephemeris::daf::{Daf, DafKind, Limits, Refusal, SegmentToWrite, write_daf};
use cesium_frames::ephemeris::record::{self, INIT, SPAN};
use cesium_frames::ephemeris::{Ephemeris, Kernel};

fn xorshift(state: &mut u64) -> u64 {
    let mut x = *state;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *state = x;
    x
}

/// Read the bytes every way the crate reads a kernel; return whether each
/// kernel read.
fn read_everything(spk: &[u8], pck: &[u8]) -> [bool; 2] {
    let limits = Limits::default();
    let mut read = [false; 2];
    for (k, bytes) in [spk, pck].into_iter().enumerate() {
        if let Ok(kernel) = Kernel::read(bytes, &limits) {
            read[k] = true;
            let _ = kernel.daf.comments(&limits);
            for s in kernel.chebyshev() {
                let _ = kernel.evaluate(s, s.start);
                let _ = kernel.evaluate(s, s.end);
            }
        }
    }
    if let Ok(e) = Ephemeris::from_kernels(spk, "spk", pck, "pck", &limits) {
        let [a, b] = e.span();
        for k in 0..=16 {
            let t = a + (b - a) * f64::from(k) / 16.0;
            for name in record::FUNCTIONS {
                let _ = record::evaluate(&e, name, t);
            }
        }
    }
    read
}

#[test]
fn seeded_mutations_never_panic() {
    let fixture = record::fixture();
    let mut state = 0x0ba5_e5ee_d192_8000u64;
    let mut read = 0;
    let rounds = 6000;
    for round in 0..rounds {
        let which = round % 2;
        let mut bytes = fixture[which].clone();
        // One to four changes: a random byte, a random 4- or 8-byte word, or
        // a word from a set of hostile values, at a random place or in the
        // file or summary records where the structure is.
        for _ in 0..1 + xorshift(&mut state) % 4 {
            let hot = xorshift(&mut state).is_multiple_of(2);
            let span = if hot { 4096 } else { bytes.len() };
            let at = (xorshift(&mut state) as usize) % span.min(bytes.len());
            let word: [u8; 8] = match xorshift(&mut state) % 6 {
                0 => (xorshift(&mut state) as f64).to_le_bytes(),
                1 => f64::NAN.to_le_bytes(),
                2 => f64::INFINITY.to_le_bytes(),
                3 => (-1.0f64).to_le_bytes(),
                4 => {
                    let mut w = [0u8; 8];
                    w[..4].copy_from_slice(&(xorshift(&mut state) as i32).to_le_bytes());
                    w
                }
                _ => xorshift(&mut state).to_le_bytes(),
            };
            let size = if xorshift(&mut state).is_multiple_of(2) {
                4
            } else {
                8
            };
            for (k, v) in word.iter().take(size).enumerate() {
                if let Some(slot) = bytes.get_mut(at + k) {
                    *slot = *v;
                }
            }
        }
        let (spk, pck) = if which == 0 {
            (&bytes[..], &fixture[1][..])
        } else {
            (&fixture[0][..], &bytes[..])
        };
        if read_everything(spk, pck)[which] {
            read += 1;
        }
    }
    eprintln!("{read} of {rounds} mutated kernels still read");
}

#[test]
fn truncations_never_panic() {
    let fixture = record::fixture();
    for bytes in &fixture {
        for n in (0..bytes.len()).step_by(256) {
            read_everything(&bytes[..n], &fixture[1]);
            read_everything(&fixture[0], &bytes[..n]);
        }
    }
}

#[test]
fn too_many_coefficients_is_refused() {
    let n = MAX_COEFFICIENTS + 1;
    let mut data = vec![INIT + 50.0, 50.0];
    data.extend(vec![0.0; 3 * n]);
    data.extend([INIT, 100.0, (2 + 3 * n) as f64, 1.0]);
    let segment = SegmentToWrite {
        start: INIT,
        end: INIT + 100.0,
        ints: vec![10, 0, 1, 2],
        name: "BIG".into(),
        data,
    };
    let bytes = write_daf(DafKind::Spk, "BIG", "", &[segment]).unwrap();
    assert_eq!(
        Kernel::read(&bytes, &Limits::default()).unwrap_err(),
        Refusal::TooManyCoefficients { segment: 0 }
    );
}

#[test]
fn outside_the_span_is_refused_not_extrapolated() {
    let fixture = record::fixture();
    let e = Ephemeris::from_kernels(&fixture[0], "", &fixture[1], "", &Limits::default()).unwrap();
    assert_eq!(e.span(), SPAN);
    for t in [
        SPAN[0].next_down(),
        SPAN[1].next_up(),
        f64::NAN,
        f64::INFINITY,
    ] {
        assert!(e.sun(t).is_err(), "{t}");
        assert!(e.moon_mean_earth(t).is_err(), "{t}");
    }
    assert!(e.earth(SPAN[0]).is_ok() && e.earth(SPAN[1]).is_ok());
}

/// A kernel of one large segment and 24 small ones whose summaries are
/// then pointed at the large one's data, so a reader that copied each
/// segment would copy the file many times over.
fn repeated(kind: i32) -> Vec<u8> {
    let segment = |n: usize| {
        let data = if kind == 2 {
            let mut records = Vec::new();
            for _ in 0..n {
                records.extend([INIT + 50.0, 50.0]);
                records.extend(vec![1.0; 3 * 7]);
            }
            records.extend([INIT, 100.0, 23.0, n as f64]);
            records
        } else {
            let mut states = vec![1.0; 6 * n];
            states.extend([INIT, 60.0, 0.0, n as f64]);
            states
        };
        SegmentToWrite {
            start: INIT,
            end: INIT + 100.0,
            ints: vec![10, 0, 1, kind],
            name: "REPEATED".into(),
            data,
        }
    };
    let segments: Vec<SegmentToWrite> = (0..25)
        .map(|i| segment(if i == 0 { 2000 } else { 1 }))
        .collect();
    let mut bytes = write_daf(DafKind::Spk, "REPEATED", "", &segments).unwrap();
    // Point every summary at the first segment's data: its two addresses.
    let forward = i32::from_le_bytes(bytes[76..80].try_into().unwrap()) as usize;
    let base = (forward - 1) * 1024;
    let addresses = |i: usize| base + (3 + i * 5) * 8 + 16 + 16;
    let first: [u8; 8] = bytes[addresses(0)..addresses(0) + 8].try_into().unwrap();
    for i in 1..25 {
        bytes[addresses(i)..addresses(i) + 8].copy_from_slice(&first);
    }
    bytes
}

#[test]
fn summaries_that_repeat_the_same_data_are_not_copied_again() {
    let limits = Limits::default();
    // Discrete states: refused when read.
    let states = repeated(8);
    assert!(matches!(
        Kernel::read(&states, &limits),
        Err(Refusal::TooMuchData { .. })
    ));
    // Chebyshev: read (nothing is copied), but the ephemeris and an excerpt
    // refuse to copy the records again and again.
    let chebyshev = repeated(2);
    let kernel = Kernel::read(&chebyshev, &limits).unwrap();
    assert_eq!(kernel.chebyshev().count(), 25);
    let pck = record::fixture()[1].clone();
    let e = Ephemeris::from_kernels(&chebyshev, "", &pck, "", &limits);
    assert!(matches!(
        e,
        Err(
            cesium_frames::ephemeris::ephemeris::EphemerisError::Refused {
                refusal: Refusal::TooMuchData { .. },
                ..
            }
        )
    ));
    let cut = cesium_frames::ephemeris::excerpt::excerpt(
        &kernel,
        &[cesium_frames::ephemeris::excerpt::Body {
            target: 10,
            center: 0,
        }],
        INIT,
        INIT + 100.0,
        "",
        "",
    );
    assert_eq!(
        cut,
        Err(cesium_frames::ephemeris::excerpt::ExcerptError::TooMuchData)
    );
}

/// Daf::read checks that a summary record lies in the file before it
/// computes the record's byte offset, (record - 1) × 1,024, which overflows
/// a 32-bit usize (wasm32) past record 4,194,304 and traps a debug build.
/// Natively the offset fits either way, so this shows the refusal, not the
/// overflow; a pointer at the file's last record (whose name record would
/// lie past the end) is refused the same way.
#[test]
fn forward_pointers_past_the_file_are_refused_before_use() {
    let fixture = record::fixture();
    let limits = Limits::default();
    let records = (fixture[0].len() / 1024) as i32;
    let forward = i32::from_le_bytes(fixture[0][76..80].try_into().unwrap());
    for pointer in [
        i32::MAX,
        i32::MAX - 1,
        4_194_305,
        4_194_304,
        records + 1,
        records,
        -1,
        i32::MIN,
    ] {
        // The file record's forward pointer (FWARD).
        let mut bytes = fixture[0].clone();
        bytes[76..80].copy_from_slice(&pointer.to_le_bytes());
        assert_eq!(
            Daf::read(&bytes, &limits).unwrap_err(),
            Refusal::CorruptChain,
            "forward {pointer}"
        );
        // The first summary record's next pointer, a double.
        let mut bytes = fixture[0].clone();
        let base = (forward as usize - 1) * 1024;
        bytes[base..base + 8].copy_from_slice(&f64::from(pointer).to_le_bytes());
        assert_eq!(
            Daf::read(&bytes, &limits).unwrap_err(),
            Refusal::CorruptChain,
            "next {pointer}"
        );
    }
}

/// One type-2 record of two coefficients per axis over [start, end]: the
/// position `x` km, constant, and zero elsewhere.
fn constant(ints: Vec<i32>, start: f64, end: f64, x: f64) -> SegmentToWrite {
    let (mid, radius) = ((start + end) / 2.0, (end - start) / 2.0);
    SegmentToWrite {
        start,
        end,
        ints,
        name: format!("X = {x}"),
        data: vec![
            mid,
            radius,
            x,
            0.0,
            0.0,
            0.0,
            0.0,
            0.0,
            start,
            end - start,
            8.0,
            1.0,
        ],
    }
}

/// Where a body's segments overlap, the last in the file answers, as SPICE
/// takes the last-loaded segment: not the first, and not the narrower.
#[test]
fn the_last_segment_in_the_file_wins() {
    let (a, b) = (INIT, INIT + 1000.0);
    let wide = constant(vec![10, 0, 1, 2], a, b, 1.0);
    let narrow = constant(vec![10, 0, 1, 2], a + 250.0, a + 750.0, 2.0);
    let others = [
        constant(vec![3, 0, 1, 2], a, b, 0.0),
        constant(vec![301, 3, 1, 2], a, b, 0.0),
    ];
    let pck = write_daf(
        DafKind::Pck,
        "PCK",
        "",
        &[constant(vec![31008, 1, 2], a, b, 0.0)],
    )
    .unwrap();
    let sun_x = |segments: Vec<SegmentToWrite>, t: f64| {
        let spk = write_daf(DafKind::Spk, "OVERLAP", "", &segments).unwrap();
        let e = Ephemeris::from_kernels(&spk, "", &pck, "", &Limits::default()).unwrap();
        e.sun(t).unwrap().value[0]
    };
    let [emb, moon] = others;
    let narrow_last = vec![wide.clone(), emb.clone(), moon.clone(), narrow.clone()];
    let wide_last = vec![narrow, emb, moon, wide];
    // Inside both: the last one's answer.
    assert_eq!(sun_x(narrow_last.clone(), a + 500.0), 2000.0);
    assert_eq!(sun_x(wide_last.clone(), a + 500.0), 1000.0);
    // Inside only the wide one: its answer, whichever comes last.
    assert_eq!(sun_x(narrow_last, a + 100.0), 1000.0);
    assert_eq!(sun_x(wide_last, a + 900.0), 1000.0);
}
