//! The readers on the setup store's real kernels (CS-1928): DE440's
//! `de440s.bsp` and the lunar orientation PCK `moon_pa_de440_200625.bpc`,
//! which Cesium 2.0's `npm run setup` downloads, checked against NAIF's
//! pinned SHA-256, into a store outside the repository. Nothing here is
//! committed, and the test reads no file of this workspace's but its own.
//!
//! It runs only when `FRAMES_DATA` is set, as 2.0's data tests do, and reads
//! the store from `FRAMES_DATA_DIR`, else `$BENCH_STORE/frames`, else
//! `~/.cesium-bench/frames`. Without `FRAMES_DATA` it passes and says it
//! skipped. 2.0's `test/data/runtimeEphemeris.test.ts` checks the same
//! readers against SPICE and jplephem through `examples/ephemeris_probe.rs`;
//! this test checks what needs no outside reference: the kernels read
//! within the default limits, the excerpts of 2000 to 2050 read back and
//! agree with the kernels bit for bit, and the bodies are where they must
//! be to a loose bound.

use cesium_frames::LeapSeconds;
use cesium_frames::ephemeris::chebyshev::MAX_COEFFICIENTS;
use cesium_frames::ephemeris::daf::Limits;
use cesium_frames::ephemeris::excerpt::{Body, Provenance, excerpt, provenance};
use cesium_frames::ephemeris::record::{FUNCTIONS, evaluate};
use cesium_frames::ephemeris::{Ephemeris, Kernel, Segment};
use cesium_frames::scales::{tdb_from_tt, tt_from_utc};
use std::path::PathBuf;

fn store() -> Option<PathBuf> {
    std::env::var_os("FRAMES_DATA")?;
    if let Some(dir) = std::env::var_os("FRAMES_DATA_DIR") {
        return Some(dir.into());
    }
    if let Some(root) = std::env::var_os("BENCH_STORE").filter(|r| !r.is_empty()) {
        return Some(PathBuf::from(root).join("frames"));
    }
    Some(
        PathBuf::from(std::env::var_os("HOME")?)
            .join(".cesium-bench")
            .join("frames"),
    )
}

fn xorshift(state: &mut u64) -> u64 {
    let mut x = *state;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *state = x;
    x
}

/// TDB seconds past J2000 of January 1st, 00:00 UTC, of `year`.
fn tdb_of_year(year: i32) -> f64 {
    let days = (year - 1970) * 365 + ((year - 1969) / 4); // 1970 to 2099
    tdb_from_tt(tt_from_utc(
        f64::from(days) * 86_400_000.0,
        LeapSeconds::built_in(),
    ))
}

const AU_KM: f64 = 149_597_870.7;

#[test]
fn the_stores_kernels_read_and_excerpt() {
    let Some(dir) = store() else {
        eprintln!(
            "skipped: set FRAMES_DATA (and run 2.0's `npm run setup`) to read the store's kernels"
        );
        return;
    };
    let planets = std::fs::read(dir.join("de440s.bsp")).expect("de440s.bsp in the store");
    let moon =
        std::fs::read(dir.join("moon_pa_de440_200625.bpc")).expect("the lunar PCK in the store");
    let limits = Limits::default();

    for (name, bytes) in [
        ("de440s.bsp", &planets),
        ("moon_pa_de440_200625.bpc", &moon),
    ] {
        let kernel = Kernel::read(bytes, &limits).expect(name);
        let most = kernel
            .chebyshev()
            .map(|s| (s.record_size - 2) / 3)
            .max()
            .unwrap();
        let comments = kernel.daf.comments(&limits).unwrap();
        eprintln!(
            "{name}: {} bytes, {} segments, all type 2: {}, at most {most} coefficients per axis, {} comment bytes, internal name {:?}",
            bytes.len(),
            kernel.segments.len(),
            kernel
                .segments
                .iter()
                .all(|s| matches!(s, Segment::Chebyshev(_))),
            comments.len(),
            kernel.daf.internal_name,
        );
        assert!(most <= MAX_COEFFICIENTS);
    }

    let full = Ephemeris::from_kernels(
        &planets,
        "de440s.bsp",
        &moon,
        "moon_pa_de440_200625.bpc",
        &limits,
    )
    .unwrap();
    let (start, end) = (tdb_of_year(2000), tdb_of_year(2051));
    assert!(full.contains(start) && full.contains(end));

    // The excerpts 2.0's setup cuts as packs, as SPK and PCK files.
    let spk = Kernel::read(&planets, &limits).unwrap();
    let pck = Kernel::read(&moon, &limits).unwrap();
    let note = |source: &str, comments: &str| {
        provenance(
            &Provenance {
                source,
                publisher: "NAIF (NASA/JPL)",
                source_sha256: "(checked by 2.0's setup)",
                span: "2000-01-01T00:00:00Z to 2051-01-01T00:00:00Z (UTC)",
                excerpted_by: "cesium-frames' store test",
            },
            comments,
            start,
            end,
        )
    };
    let planets_cut = excerpt(
        &spk,
        &[
            Body {
                target: 10,
                center: 0,
            },
            Body {
                target: 3,
                center: 0,
            },
            Body {
                target: 301,
                center: 3,
            },
        ],
        start,
        end,
        "DE440S EXCERPT 2000-2050",
        &note("de440s.bsp", &spk.daf.comments(&limits).unwrap()),
    )
    .unwrap();
    let moon_cut = excerpt(
        &pck,
        &[Body {
            target: 31008,
            center: 0,
        }],
        start,
        end,
        "MOON_PA_DE440 EXCERPT 2000-2050",
        &note(
            "moon_pa_de440_200625.bpc",
            &pck.daf.comments(&limits).unwrap(),
        ),
    )
    .unwrap();
    let back = Kernel::read(&planets_cut, &limits).unwrap();
    assert!(
        back.daf
            .comments(&limits)
            .unwrap()
            .contains("Derived from: de440s.bsp")
    );
    eprintln!(
        "excerpts of 2000 to 2050: planets {} bytes, Moon orientation {} bytes, {} in all",
        planets_cut.len(),
        moon_cut.len(),
        planets_cut.len() + moon_cut.len()
    );
    let cut =
        Ephemeris::from_kernels(&planets_cut, "excerpt", &moon_cut, "excerpt", &limits).unwrap();
    assert!(cut.contains(start) && cut.contains(end));
    assert!(cut.sun(end + 86_400.0).is_err(), "nothing past the excerpt");

    let mut state = 0x5704_e0de_4400_1928u64;
    for _ in 0..2000 {
        let u = (xorshift(&mut state) >> 11) as f64 / (1u64 << 53) as f64;
        let t = start + (end - start) * u;
        for name in FUNCTIONS {
            assert_eq!(
                evaluate(&full, name, t),
                evaluate(&cut, name, t),
                "{name} at {t}"
            );
        }
        // Loose bounds: the Earth 0.983 to 1.017 au from the Sun, the Moon
        // 356,000 to 407,000 km from the Earth.
        let earth = full.earth(t).unwrap().value;
        let sun = full.sun(t).unwrap().value;
        let r = ((0..3).map(|i| (earth[i] - sun[i]).powi(2)).sum::<f64>()).sqrt() / 1000.0 / AU_KM;
        assert!((0.983..1.017).contains(&r), "Earth-Sun {r} au at {t}");
        let m = full.moon_from_earth(t).unwrap().value;
        let d = (m[0] * m[0] + m[1] * m[1] + m[2] * m[2]).sqrt() / 1000.0;
        assert!(
            (356_000.0..407_000.0).contains(&d),
            "Earth-Moon {d} km at {t}"
        );
        let me = full.moon_mean_earth(t).unwrap().value;
        let det = me[0] * (me[4] * me[8] - me[5] * me[7]) - me[1] * (me[3] * me[8] - me[5] * me[6])
            + me[2] * (me[3] * me[7] - me[4] * me[6]);
        assert!((det - 1.0).abs() < 1e-14, "det {det}");
    }
    let answer = full.moon(start).unwrap();
    assert_eq!(answer.ephemeris.planets.label, "de440s.bsp");
    assert_eq!(
        answer.ephemeris.orientation.label,
        "moon_pa_de440_200625.bpc"
    );
}
