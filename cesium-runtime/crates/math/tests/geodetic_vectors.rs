//! The geodetic vector record (CS-1825): `vectors/geodetic.txt`, the inputs
//! and this crate's outputs for each function in `src/record.rs`, on three
//! ellipsoids.
//!
//! The inputs are fixed (a seeded xorshift, and hand-picked edges: the
//! center, the poles, the polar axis, points inside the body and far out), so
//! this test rewrites the same file every time
//! (`CESIUM_RUNTIME_WRITE_FIXTURES=1`), and otherwise fails, naming the line,
//! when the file isn't what this build writes. The record is then checked
//! three more ways, against the same bits: a WebAssembly build of this crate
//! (`scripts/math-vectors.mjs`, `npm run runtime:math`), and 2.0's TypeScript
//! (`test/runtimeMathRecord.test.ts` in Cesium 2.0's repository), which needs
//! no Rust. Agreement at these vectors is a sample, not a property.

use cesium_math::ellipsoid::MAX_NEWTON_STEPS;
use cesium_math::{Cartographic, Ellipsoid, record};
use std::f64::consts::{FRAC_PI_2, PI};

const HEADER: &str = "\
# cesium-runtime's geodetic vectors (CS-1825): src/ellipsoid.rs and src/local_frames.rs, by src/record.rs's names.
# Written by tests/geodetic_vectors.rs (CESIUM_RUNTIME_WRITE_FIXTURES=1) from fixed inputs; that test fails when this file isn't what the build writes.
# Checked bit for bit for WebAssembly by scripts/math-vectors.mjs (npm run runtime:math), and against 2.0's TypeScript by test/runtimeMathRecord.test.ts.
# Each line: function, the ellipsoid's three radii (meters), three inputs, then the outputs or a refusal (at-center, no-convergence); binary64 bits in hex.
";

/// The ellipsoids the record holds: WGS84, the Moon's sphere, and a
/// triaxial test body (not a real one), so the third radius and the second
/// differ from the first. WGS84's semi-minor axis is written as 2.0 writes it.
#[allow(clippy::excessive_precision)]
const RADII: [[f64; 3]; 3] = [
    [6378137.0, 6378137.0, 6356752.3142451793],
    [1737400.0, 1737400.0, 1737400.0],
    [6378137.0, 6370000.0, 6356752.3142451793],
];

fn xorshift(state: &mut u64) -> u64 {
    let mut x = *state;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *state = x;
    x
}

/// A uniform value in [lo, hi).
fn uniform(state: &mut u64, lo: f64, hi: f64) -> f64 {
    let u = (xorshift(state) >> 11) as f64 / (1u64 << 53) as f64;
    lo + (hi - lo) * u
}

/// A height in meters: near the surface, up to a geostationary orbit, or
/// down into the body.
fn height(state: &mut u64, radius: f64) -> f64 {
    match xorshift(state) % 4 {
        0 => uniform(state, -10_000.0, 10_000.0),
        1 => uniform(state, 0.0, 4.2e7),
        2 => uniform(state, -0.9 * radius, 0.0),
        _ => uniform(state, -1.0, 1.0),
    }
}

/// Geodetic inputs: longitude, latitude (radians), height (meters).
fn geodetic_inputs(state: &mut u64, radius: f64) -> Vec<[f64; 3]> {
    let mut out = vec![
        [0.0, 0.0, 0.0],
        [-0.0, -0.0, 0.0],
        [PI, 0.0, 0.0],
        [-PI, 0.0, 100.0],
        [FRAC_PI_2, 0.0, -100.0],
        [0.0, FRAC_PI_2, 0.0],
        [0.0, -FRAC_PI_2, 0.0],
        [1.0, FRAC_PI_2, 1000.0],
        [0.3, 1e-12, 0.0],
        [0.3, -1e-12, 0.0],
        [1e-10, 0.7, 3.8e8],
        [2.0, -0.7, -0.5 * radius],
        [-2.5, 0.4, 1e-9],
        [0.1, 0.2, -radius],
    ];
    for _ in 0..100 {
        let lon = uniform(state, -PI, PI);
        let lat = uniform(state, -FRAC_PI_2, FRAC_PI_2);
        let h = height(state, radius);
        out.push([lon, lat, h]);
    }
    out
}

/// Earth-fixed inputs (meters): edges, points from geodetic positions, and
/// points anywhere in a box around the body.
fn fixed_inputs(state: &mut u64, e: &Ellipsoid) -> Vec<[f64; 3]> {
    let [a, b, c] = e.radii();
    let mut out = vec![
        [0.0, 0.0, 0.0],
        [-0.0, 0.0, -0.0],
        [1e-15, -1e-15, 1e-15],
        [1.0, 2.0, 3.0],
        [1e-300, 0.0, 0.0],
        [0.0, 0.0, c],
        [0.0, 0.0, -c],
        [1e-15, -1e-15, 0.5 * c],
        [-0.0, 0.0, 1.5 * c],
        [1e-3, 0.0, c],
        [a, 0.0, 0.0],
        [0.0, -b, 0.0],
        [-0.5 * a, 0.0, 0.0],
        [4e8, 1e8, -2e8],
    ];
    for _ in 0..60 {
        let lon = uniform(state, -PI, PI);
        let lat = uniform(state, -FRAC_PI_2, FRAC_PI_2);
        let h = height(state, a);
        out.push(e.cartographic_to_cartesian(&Cartographic {
            longitude: lon,
            latitude: lat,
            height: h,
        }));
    }
    for _ in 0..20 {
        let r = 1.5 * a;
        out.push([
            uniform(state, -r, r),
            uniform(state, -r, r),
            uniform(state, -r, r),
        ]);
    }
    out
}

fn hex(x: f64) -> String {
    format!("{:016x}", x.to_bits())
}

/// The record as this build writes it, with the most Newton steps any of its
/// Earth-fixed inputs takes.
fn write_record() -> (String, u32) {
    let mut text = String::from(HEADER);
    let mut state = 0x1825_cafe_f00d_5eedu64;
    let mut most_steps = 0;
    for radii in RADII {
        let e = Ellipsoid::from_radii(radii[0], radii[1], radii[2]).unwrap();
        let geodetic = geodetic_inputs(&mut state, radii[0]);
        let fixed = fixed_inputs(&mut state, &e);
        for p in &fixed {
            most_steps = most_steps.max(e.newton_steps(*p));
        }
        for name in record::NAMES {
            let inputs = if name == "geodetic_surface_normal_cartographic"
                || name == "cartographic_to_cartesian"
            {
                &geodetic
            } else {
                &fixed
            };
            for input in inputs {
                let mut line = format!(
                    "{name} {} {} {} {} {} {}",
                    hex(radii[0]),
                    hex(radii[1]),
                    hex(radii[2]),
                    hex(input[0]),
                    hex(input[1]),
                    hex(input[2])
                );
                match record::evaluate(name, &e, *input).unwrap() {
                    Ok(values) => {
                        for v in values {
                            line.push(' ');
                            line.push_str(&hex(v));
                        }
                    }
                    Err(refusal) => {
                        line.push(' ');
                        line.push_str(record::refusal_word(refusal));
                    }
                }
                text.push_str(&line);
                text.push('\n');
            }
        }
    }
    (text, most_steps)
}

#[test]
fn the_record_is_what_this_build_writes() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/vectors/geodetic.txt");
    let (text, _) = write_record();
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
        "vectors/geodetic.txt isn't what this build writes \
         (CESIUM_RUNTIME_WRITE_FIXTURES=1 rewrites it):\n{}",
        problems.join("\n")
    );
}

#[test]
fn covers_every_function_and_no_point_comes_near_the_newton_cap() {
    let (text, most_steps) = write_record();
    for name in record::NAMES {
        let count = text
            .lines()
            .filter(|l| l.starts_with(&format!("{name} ")))
            .count();
        assert!(count >= 250, "{name}: only {count} vectors");
    }
    assert!(
        !text.lines().any(|l| l.ends_with(" no-convergence")),
        "a record point doesn't converge"
    );
    assert!(
        most_steps * 4 <= MAX_NEWTON_STEPS,
        "a record point takes {most_steps} Newton steps; the cap is {MAX_NEWTON_STEPS}"
    );
    let lines = text.lines().filter(|l| !l.starts_with('#')).count();
    eprintln!("{lines} geodetic vectors; at most {most_steps} Newton steps");
}
