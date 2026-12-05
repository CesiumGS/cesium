//! A large scene's style, for Cesium 2.0's Lab suite `largeScene` (CS-1854):
//! a feature-rate style that reads time, its WGSL writer's kernel, and the
//! column evaluator's answers at sample features and times.
//!
//! "A large scene" is CS-1793's design target (`docs/design/renderer-agnostic-output.md`,
//! section 7, in Cesium 2.0's repository): 1,000,000 features over about
//! 1,000 tiles, with a style that reads one per-tick input (time) at the
//! feature rate. Here it is 977 tiles of 1,024 features, 1,000,448 in all,
//! so every tile's columns start on a 256-byte boundary and a viewer can bind
//! each tile as a slice of one buffer.
//!
//! The feature table is synthetic and deterministic: each column is a pure
//! function of the feature's index and a seed ([`feature`]), with integer
//! hashing and binary64 arithmetic that JavaScript reproduces exactly. The
//! Lab page generates the same million features itself; this file holds only
//! the samples' answers (`readback/largeScene.json`, kept current by a test).
//!
//! The style: a color ramp by height (smoothStep, then mix on float3), and an
//! alpha and a size that pulse with time. Each feature's pulse has its own
//! phase; the sine's argument is wrapped into [−π, π) with `fract`, where
//! WGSL states `sin`'s error (2⁻¹¹ absolute), so the tolerance is a claim the
//! specification supports.

use std::fmt::Write as _;

use crate::eval::evaluate;
use crate::ops::Op;
use crate::readback::Tolerance;
use crate::table::{Column, ColumnData, FeatureTable};
use crate::tree::Tree;
use crate::types::{Ty, Value};
use crate::wgsl::{self, pack_uniforms};
use crate::write::{SlotSource, WriteOptions};

/// Features per tile: 1,024, so a tile's float column is 4,096 bytes.
pub const TILE_FEATURES: usize = 1024;
/// Tiles in the scene.
pub const TILES: usize = 977;
/// Features in the scene: 1,000,448.
pub const FEATURES: usize = TILE_FEATURES * TILES;
/// The generator's seed.
pub const SEED: u32 = 1854;
/// Features whose answers the fixture holds.
pub const SAMPLES: usize = 128;
/// Times (seconds) the fixture holds answers at; each is a float32 value.
pub const TIMES: [f64; 3] = [0.0, 0.75, 37.25];
/// |gpu − cpu| ≤ abs + rel |cpu|: WGSL's `sin` is within 2⁻¹¹ absolute on
/// [−π, π], scaled by at most 0.5 in the pulse; the rest is float32
/// arithmetic and smoothStep's polynomial, well under it.
pub const TOLERANCE: Tolerance = Tolerance {
    abs: 1e-3,
    rel: 3e-6,
};

/// A 32-bit integer hash (lowbias32): JavaScript's `Math.imul` and `>>>`
/// compute the same bits.
pub fn hash(mut x: u32) -> u32 {
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb_352d);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846c_a68b);
    x ^= x >> 16;
    x
}

/// A uniform value in [0, 1) with 24 bits, from stream `stream` of feature `i`.
pub fn unit(i: u32, stream: u32) -> f64 {
    let h = hash(i.wrapping_mul(4).wrapping_add(stream) ^ SEED.wrapping_mul(0x9e37_79b1));
    f64::from(h >> 8) / 16_777_216.0
}

/// Feature `i`'s columns, as float32 values: its height in meters (3 to 300,
/// most of them low, as buildings are) and its pulse's phase (0 to 1).
pub fn feature(i: u32) -> (f32, f32) {
    let u = unit(i, 0);
    let height = (3.0 + 297.0 * u * u * u) as f32;
    let phase = unit(i, 1) as f32;
    (height, phase)
}

/// The style.
pub fn style() -> Tree {
    let mut t = Tree::new();
    let h = t.column("height", Ty::float().in_unit("m")).unwrap();
    let phase = t.column("phase", Ty::float()).unwrap();
    let time = t.uniform("time", Ty::float()).unwrap();
    // The ramp by height.
    let lo = t.literal(Value::float(10.0), Some("m")).unwrap();
    let hi = t.literal(Value::float(250.0), Some("m")).unwrap();
    let w = t.op(Op::SmoothStep, &[lo, hi, h]).unwrap();
    let low = t.literal(Value::Float(vec![0.1, 0.4, 0.8]), None).unwrap();
    let high = t.literal(Value::Float(vec![1.0, 0.3, 0.05]), None).unwrap();
    let w3 = t.op(Op::Combine, &[w, w, w]).unwrap();
    let rgb = t.op(Op::Mix, &[low, high, w3]).unwrap();
    // The pulse: half a cycle a second, each feature at its own phase, the
    // sine's argument wrapped into [−π, π).
    let rate = t.literal(Value::float(0.5), None).unwrap();
    let cycles = t.op(Op::Mul, &[time, rate]).unwrap();
    let shifted = t.op(Op::Add, &[cycles, phase]).unwrap();
    let wrapped = t.op(Op::Fract, &[shifted]).unwrap();
    let half = t.literal(Value::float(0.5), None).unwrap();
    let centered = t.op(Op::Sub, &[wrapped, half]).unwrap();
    let tau = t
        .literal(Value::float(std::f64::consts::TAU), None)
        .unwrap();
    let angle = t.op(Op::Mul, &[centered, tau]).unwrap();
    let s = t.op(Op::Sin, &[angle]).unwrap();
    let hs = t.op(Op::Mul, &[s, half]).unwrap();
    let pulse = t.op(Op::Add, &[hs, half]).unwrap();
    // Alpha and size.
    let faint = t.literal(Value::float(0.35), None).unwrap();
    let one = t.number(1.0);
    let alpha = t.op(Op::Mix, &[faint, one, pulse]).unwrap();
    let r = t.op(Op::Extract(0), &[rgb]).unwrap();
    let g = t.op(Op::Extract(1), &[rgb]).unwrap();
    let b = t.op(Op::Extract(2), &[rgb]).unwrap();
    let color = t.op(Op::Combine, &[r, g, b, alpha]).unwrap();
    let min = t.literal(Value::float(15.0), Some("m")).unwrap();
    let show = t.op(Op::Ge, &[h, min]).unwrap();
    let ln = t.op(Op::Log1p, &[w]).unwrap();
    let two = t.number(2.0);
    let grow = t.op(Op::Mul, &[ln, two]).unwrap();
    let swell = t.op(Op::Mul, &[pulse, half]).unwrap();
    let size = t.op(Op::Add, &[grow, swell]).unwrap();
    t.output("color", color).unwrap();
    t.output("show", show).unwrap();
    t.output("size", size).unwrap();
    t
}

/// The sampled features: spread over the scene, first and last included.
pub fn samples() -> Vec<u32> {
    (0..SAMPLES)
        .map(|k| {
            let at = (k * (FEATURES - 1)) / (SAMPLES - 1);
            // Off the even spacing a little, so samples don't share a lane.
            let jitter = if k == 0 || k == SAMPLES - 1 { 0 } else { k % 7 };
            (at + jitter) as u32
        })
        .collect()
}

/// The sampled features' table.
pub fn sample_table() -> FeatureTable {
    let (heights, phases): (Vec<f64>, Vec<f64>) = samples()
        .iter()
        .map(|&i| {
            let (h, p) = feature(i);
            (f64::from(h), f64::from(p))
        })
        .unzip();
    FeatureTable::new(SAMPLES)
        .with("height", Column::floats(heights))
        .with("phase", Column::floats(phases))
}

fn json_str(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// The kernel, as the readback suite's: one feature per invocation, every
/// output's lanes in a row of `stride` floats.
pub fn kernel() -> (String, u32, usize) {
    let (_, code, out_binding, stride) =
        wgsl::readback_kernel(&style(), &WriteOptions::default()).unwrap();
    (code, out_binding, stride)
}

/// `largeScene.json`, as the fixture test writes it.
pub fn fixture() -> String {
    let options = WriteOptions::default();
    let tree = style();
    let (written, code, out_binding, stride) = wgsl::readback_kernel(&tree, &options).unwrap();
    let table = sample_table();
    let uniforms = pack_uniforms(&tree, &written, &table, &[("time", Value::float(0.0))]).unwrap();
    let time_lane = written
        .uniforms
        .iter()
        .find(|s| matches!(&s.source, SlotSource::Input(n) if n == "time"))
        .map(|s| s.index * 4)
        .unwrap();
    let tables: Vec<String> = written
        .tables
        .iter()
        .map(|t| {
            format!(
                "{{\"binding\":{},\"column\":{}}}",
                t.binding,
                json_str(&t.column)
            )
        })
        .collect();
    let outputs: Vec<String> = written
        .functions
        .iter()
        .map(|f| {
            format!(
                "{{\"name\":{},\"lanes\":{}}}",
                json_str(&f.output),
                f.ty.lanes()
            )
        })
        .collect();
    let mut answers = Vec::new();
    for &time in &TIMES {
        let columns = evaluate(&tree, &table, &[("time", Value::float(time))], &[]).unwrap();
        let mut rows = vec![Vec::<String>::new(); SAMPLES];
        for col in &columns {
            for (i, row) in rows.iter_mut().enumerate() {
                match &col.data {
                    ColumnData::Float { lanes, values } => {
                        let n = *lanes as usize;
                        row.extend(values[i * n..(i + 1) * n].iter().map(|x| format!("{x:?}")));
                    }
                    ColumnData::Bool(b) => row.push(if b.get(i) { "1.0" } else { "0.0" }.into()),
                    _ => unreachable!("the style has float and bool outputs only"),
                }
            }
        }
        let rows: Vec<String> = rows.iter().map(|r| format!("[{}]", r.join(","))).collect();
        answers.push(format!(
            "{{\"time\":{time:?},\"rows\":[{}]}}",
            rows.join(",")
        ));
    }
    let samples: Vec<String> = samples().iter().map(u32::to_string).collect();
    let uniforms: Vec<String> = uniforms.iter().map(|x| format!("{x:?}")).collect();
    format!(
        "{{\n\"about\": {},\n\"features\": {FEATURES},\n\"tileFeatures\": {TILE_FEATURES},\n\
         \"tiles\": {TILES},\n\"seed\": {SEED},\n\
         \"tolerance\": {{\"abs\":{:?},\"rel\":{:?}}},\n\"stride\": {stride},\n\
         \"outputs\": [{}],\n\"uniforms\": [{}],\n\"timeLane\": {time_lane},\n\
         \"wgsl\": {{\"code\":{},\"entry\":{},\"uniformBinding\":{},\"outBinding\":{out_binding},\"tables\":[{}]}},\n\
         \"samples\": [{}],\n\"answers\": [\n{}\n]\n}}\n",
        json_str(
            "Written by cesium-runtime's style tree (crates/style-tree/src/large_scene.rs); don't edit. \
             A large scene's style (CS-1854): its WGSL kernel, and the column evaluator's answers \
             (binary64) at sample features and times. The features are generated from their index \
             and the seed."
        ),
        TOLERANCE.abs,
        TOLERANCE.rel,
        outputs.join(","),
        uniforms.join(","),
        json_str(&code),
        json_str(&format!("{}k_main", options.prefix)),
        options.first_binding,
        tables.join(","),
        samples.join(","),
        answers.join(",\n"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    /// The committed fixture is what this code writes.
    /// `CESIUM_RUNTIME_WRITE_FIXTURES=1 cargo test -p cesium-style-tree` rewrites it.
    #[test]
    fn the_large_scene_fixture_is_current() {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("readback/largeScene.json");
        let json = fixture();
        if std::env::var_os("CESIUM_RUNTIME_WRITE_FIXTURES").is_some() {
            std::fs::write(&path, &json).unwrap();
        }
        let have = std::fs::read_to_string(&path).unwrap_or_default();
        assert!(
            have == json,
            "the large scene's fixture is stale: run CESIUM_RUNTIME_WRITE_FIXTURES=1 cargo test -p cesium-style-tree"
        );
    }

    /// The generator's first values, which 2.0's TypeScript checks too.
    #[test]
    fn the_generator_is_pinned() {
        assert_eq!(hash(0), 0);
        assert_eq!(hash(1), 0x6889_90c0);
        let (h, p) = feature(0);
        assert!((3.0..=300.0).contains(&h) && (0.0..1.0).contains(&p));
    }

    #[test]
    fn samples_lie_in_the_scene() {
        let s = samples();
        assert_eq!(s.len(), SAMPLES);
        assert_eq!(s[0], 0);
        assert_eq!(*s.last().unwrap() as usize, FEATURES - 1);
        assert!(s.iter().all(|&i| (i as usize) < FEATURES));
        assert!(s.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn every_time_reads_the_clock() {
        let tree = style();
        let table = sample_table();
        let at = |time: f64| {
            evaluate(&tree, &table, &[("time", Value::float(time))], &["size"]).unwrap()
        };
        assert_ne!(at(0.0)[0].data, at(0.75)[0].data);
    }
}
