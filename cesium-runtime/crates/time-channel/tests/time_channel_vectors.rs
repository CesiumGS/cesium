//! The time side channel's vector record (CS-1804): `vectors/time-channel.txt`,
//! cases of samples and of intervals, each with the times asked and what
//! the evaluator answered: the status, and the values where there are any.
//!
//! The inputs are fixed (hand-picked cases and times, and a seeded xorshift
//! for more times), so this test rewrites the same file every time
//! (`CESIUM_RUNTIME_WRITE_FIXTURES=1`), and otherwise fails, naming the
//! line, when the file isn't what this build writes. Every answer goes
//! through the whole path: built, packed, read back, evaluated, and read
//! from the evaluated columns.
//!
//! 2.0's `test/runtimeTimeChannelRecord.test.ts` (no Rust needed) checks the
//! record two ways: the interval cases against 2.0's own evaluator for them,
//! `@cesium/time`'s `IntervalSet`; and the sampled cases against CesiumJS
//! 1.x's `SampledProperty`, CZML's reference implementation (the pinned
//! 1.147), bit for bit except where the record names a difference.
//!
//! Every time is T0 plus a multiple of 2^-10 s, with T0 a whole number of
//! seconds, so it is exact both as one binary64 here and as 1.x's
//! two-part `JulianDate` in that test. The inputs' sines, cosines and exponentials come from
//! the math crate, which gives the same bits on every target, so every
//! build writes the same record.

use cesium_math::elementary::{cos, exp, sin};
use cesium_time_channel::{
    Algorithm, ChannelBuilder, ChannelView, EvaluatedView, Extrapolation, Frame, Interval, Kind,
    Sampled, Segment, Status, Values, evaluate,
};
use std::fmt::Write as _;

const HEADER: &str = "\
# cesium-runtime's time side channel vectors (CS-1804): src/evaluate.rs and src/interpolate.rs, through the whole path (built, packed, read, evaluated).
# Written by tests/time_channel_vectors.rs (CESIUM_RUNTIME_WRITE_FIXTURES=1) from fixed inputs; that test fails when this file isn't what the build writes.
# Checked by 2.0's test/runtimeTimeChannelRecord.test.ts: intervals against @cesium/time's IntervalSet, samples against CesiumJS 1.x's SampledProperty (1.147).
# Times are TT seconds past J2000. Numbers are binary64 bits in hex. Statuses by name (README.md).
# sampled <case> <kind> <components> <derivatives> <algorithm> <degree> <backward> <backward duration> <forward> <forward duration> [differs-from-1x <why>]
#   sample <time> <value then derivatives>
#   at <time> <status> [<value>]
# intervals <case>: interval <start> <stop> <start closed 0|1> <stop closed 0|1>, then contains <time> <0|1>
# segments <case> <components>: segment <start> <stop> <start closed> <stop closed> <constant value>, then at <time> <status> [<value>]
";

const T0: f64 = 830_000_000.0;
/// The grid every time is on: 2^-10 s.
const GRID: f64 = 1.0 / 1024.0;

fn hex(x: f64) -> String {
    format!("{:016x}", x.to_bits())
}

fn xorshift(state: &mut u64) -> u64 {
    let mut x = *state;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *state = x;
    x
}

/// A time on the grid in [lo, hi), seconds from T0.
fn grid_time(state: &mut u64, lo: f64, hi: f64) -> f64 {
    let steps = ((hi - lo) / GRID) as u64;
    T0 + lo + (xorshift(state) % steps) as f64 * GRID
}

fn algorithm_name(a: Algorithm) -> &'static str {
    match a {
        Algorithm::Linear => "linear",
        Algorithm::Lagrange => "lagrange",
        Algorithm::Hermite => "hermite",
    }
}

fn extrapolation_name(e: Extrapolation) -> &'static str {
    match e {
        Extrapolation::None => "none",
        Extrapolation::Hold => "hold",
        Extrapolation::Extrapolate => "extrapolate",
    }
}

struct Case {
    name: &'static str,
    kind: Kind,
    components: u32,
    sampled: Sampled,
    /// Why 1.x answers differently, where it does.
    differs: Option<&'static str>,
}

/// Evaluates `channel`'s property 0 for object 0 at `t`: its status and
/// value, from the evaluated columns.
fn answer(channel: &[u8], t: f64) -> (Status, Vec<f64>) {
    let out = evaluate(&ChannelView::new(channel).unwrap(), t)
        .unwrap()
        .into_bytes();
    let view = EvaluatedView::new(&out).unwrap();
    let p = view.property(0);
    let status = Status::from_u8(p.status(0)).unwrap();
    let values = if status == Status::Value {
        (0..p.components).map(|c| p.value(0, c)).collect()
    } else {
        Vec::new()
    };
    (status, values)
}

fn sampled_cases() -> Vec<Case> {
    let mut cases = Vec::new();
    let s = |times: Vec<f64>, values: Vec<f64>| Sampled::new(times, values);
    let grid = |k: f64| T0 + k;

    // Scalars on a line, CZML's defaults (LINEAR, degree 1, no extrapolation).
    let times: Vec<f64> = (0..6).map(|i| grid(10.0 * i as f64)).collect();
    let values = vec![1.0, 3.5, -2.0, 0.125, 7.0, 7.0];
    cases.push(Case {
        name: "linear_scalar",
        kind: Kind::Plain,
        components: 1,
        sampled: s(times.clone(), values.clone()),
        differs: None,
    });

    // A satellite: Earth-fixed samples every 60 s, LAGRANGE degree 5,
    // extrapolated forward for 120 s and backward without a limit.
    let orbit = |k: f64| {
        let a = 2.0 * std::f64::consts::PI * k / 5820.0;
        [7.0e6 * cos(a), 5.6e6 * sin(a), 4.2e6 * sin(a)]
    };
    let times: Vec<f64> = (0..12).map(|i| grid(60.0 * i as f64)).collect();
    let values: Vec<f64> = (0..12).flat_map(|i| orbit(60.0 * i as f64)).collect();
    let mut sat = s(times.clone(), values.clone());
    sat.algorithm = Algorithm::Lagrange;
    sat.degree = 5;
    sat.backward = Extrapolation::Extrapolate;
    sat.forward = Extrapolation::Extrapolate;
    sat.forward_duration = 120.0;
    cases.push(Case {
        name: "lagrange5_orbit",
        kind: Kind::Plain,
        components: 3,
        sampled: sat,
        differs: None,
    });

    // Uneven spacing, degree 7, and a degree past the samples there are.
    let times: Vec<f64> = [0.0, 3.0, 4.5, 11.0, 12.0, 20.25, 21.0, 33.0, 40.0, 41.5]
        .iter()
        .map(|&k| grid(k))
        .collect();
    let values: Vec<f64> = (0..10)
        .flat_map(|i| {
            let x = i as f64;
            [x * x - 3.0, sin(x * 0.7) * 100.0, 5.0 - x]
        })
        .collect();
    let mut uneven = s(times.clone(), values.clone());
    uneven.algorithm = Algorithm::Lagrange;
    uneven.degree = 7;
    uneven.backward = Extrapolation::Extrapolate;
    uneven.forward = Extrapolation::Extrapolate;
    cases.push(Case {
        name: "lagrange7_uneven",
        kind: Kind::Plain,
        components: 3,
        sampled: uneven,
        differs: None,
    });
    let mut wide = s(times[..5].to_vec(), values[..15].to_vec());
    wide.algorithm = Algorithm::Lagrange;
    wide.degree = 9;
    wide.forward = Extrapolation::Extrapolate;
    cases.push(Case {
        name: "lagrange9_five_samples",
        kind: Kind::Plain,
        components: 3,
        sampled: wide,
        differs: None,
    });

    // HERMITE with velocities (CZML's cartesianVelocity), degree 5: three
    // samples a window.
    let state = |k: f64| {
        let a = 2.0 * std::f64::consts::PI * k / 5820.0;
        let w = 2.0 * std::f64::consts::PI / 5820.0;
        [
            7.0e6 * cos(a),
            5.6e6 * sin(a),
            4.2e6 * sin(a),
            -7.0e6 * w * sin(a),
            5.6e6 * w * cos(a),
            4.2e6 * w * cos(a),
        ]
    };
    let times: Vec<f64> = (0..8).map(|i| grid(120.0 * i as f64)).collect();
    let pv: Vec<f64> = (0..8).flat_map(|i| state(120.0 * i as f64)).collect();
    let mut hermite = s(times.clone(), pv.clone());
    hermite.derivatives = 1;
    hermite.algorithm = Algorithm::Hermite;
    hermite.degree = 5;
    hermite.backward = Extrapolation::Extrapolate;
    hermite.forward = Extrapolation::Extrapolate;
    cases.push(Case {
        name: "hermite5_velocity",
        kind: Kind::Plain,
        components: 3,
        sampled: hermite,
        differs: None,
    });

    // HERMITE with velocity and acceleration, degree 8: three samples.
    let pva: Vec<f64> = (0..8)
        .flat_map(|i| {
            let x = i as f64;
            [x * x * x, 2.0 * x, 3.0 * x * x, 2.0, 6.0 * x, 0.0]
        })
        .collect();
    let mut accel = s(times.clone(), pva);
    accel.derivatives = 2;
    accel.algorithm = Algorithm::Hermite;
    accel.degree = 8;
    cases.push(Case {
        name: "hermite8_acceleration",
        kind: Kind::Plain,
        components: 2,
        sampled: accel,
        differs: None,
    });

    // HERMITE without derivatives, degree 3: the interpolating polynomial.
    // No component is a polynomial of degree 3 or less over a window, so
    // 1.x's dropped terms (see `hermite3_flat_axis`) don't arise.
    let curvy: Vec<f64> = (0..8)
        .flat_map(|i| {
            let x = i as f64;
            [sin(0.9 * x) * 50.0, cos(0.4 * x) * 30.0 + x, exp(x)]
        })
        .collect();
    let mut order_zero = s(times.clone(), curvy);
    order_zero.algorithm = Algorithm::Hermite;
    order_zero.degree = 3;
    cases.push(Case {
        name: "hermite3_no_derivatives",
        kind: Kind::Plain,
        components: 3,
        sampled: order_zero,
        differs: None,
    });
    // The same with z held at 0: 1.x drops the top-order term of x and y.
    let flat: Vec<f64> = (0..8)
        .flat_map(|i| {
            let x = i as f64;
            [x * x * x - x, 4.0 * x * x + 1.0, 0.0]
        })
        .collect();
    let mut flat_axis = s(times.clone(), flat);
    flat_axis.algorithm = Algorithm::Hermite;
    flat_axis.degree = 3;
    cases.push(Case {
        name: "hermite3_flat_axis",
        kind: Kind::Plain,
        components: 3,
        sampled: flat_axis,
        differs: Some("hermite-order-zero-drops-terms"),
    });

    // HOLD both ways, with durations.
    let mut hold = s(vec![grid(0.0), grid(5.0), grid(9.0)], vec![2.0, -1.0, 4.0]);
    hold.backward = Extrapolation::Hold;
    hold.backward_duration = 3.0;
    hold.forward = Extrapolation::Hold;
    hold.forward_duration = 0.0;
    cases.push(Case {
        name: "hold_both",
        kind: Kind::Plain,
        components: 1,
        sampled: hold,
        differs: None,
    });
    // Forward HOLD with velocities: 1.x reads the wrong sample.
    let mut hold_v = s(times[..4].to_vec(), pv[..24].to_vec());
    hold_v.derivatives = 1;
    hold_v.algorithm = Algorithm::Hermite;
    hold_v.degree = 3;
    hold_v.forward = Extrapolation::Hold;
    cases.push(Case {
        name: "hold_forward_with_velocity",
        kind: Kind::Plain,
        components: 3,
        sampled: hold_v,
        differs: Some("forward-hold-reads-the-wrong-sample"),
    });

    // One sample: held backward, too few to extrapolate forward.
    let mut single = s(vec![grid(2.0)], vec![9.5]);
    single.backward = Extrapolation::Hold;
    single.forward = Extrapolation::Extrapolate;
    cases.push(Case {
        name: "single_sample",
        kind: Kind::Plain,
        components: 1,
        sampled: single,
        differs: None,
    });

    // A color's four components (CZML's rgbaf), LAGRANGE degree 2.
    let rgba: Vec<f64> = (0..6)
        .flat_map(|i| {
            let x = i as f64 / 5.0;
            [x, 1.0 - x, x * x, 1.0]
        })
        .collect();
    let mut color = s((0..6).map(|i| grid(2.0 * i as f64)).collect(), rgba);
    color.algorithm = Algorithm::Lagrange;
    color.degree = 2;
    cases.push(Case {
        name: "lagrange2_color",
        kind: Kind::Plain,
        components: 4,
        sampled: color,
        differs: None,
    });

    // Unit quaternions turning about a tilted axis, faster and faster, with
    // one sample's sign flipped (the same rotation): LAGRANGE degree 3,
    // LINEAR, and HERMITE degree 2.
    let quaternion = |i: usize| {
        let angle = 0.1 * (i * i) as f64;
        let (s, c) = (sin(angle / 2.0), cos(angle / 2.0));
        let axis = [0.48, 0.6, 0.64];
        let q = [axis[0] * s, axis[1] * s, axis[2] * s, c];
        if i == 3 { q.map(|v| -v) } else { q }
    };
    let qtimes: Vec<f64> = (0..7).map(|i| grid(30.0 * i as f64)).collect();
    let qvalues: Vec<f64> = (0..7).flat_map(quaternion).collect();
    for (name, algorithm, degree) in [
        ("quaternion_lagrange3", Algorithm::Lagrange, 3),
        ("quaternion_linear", Algorithm::Linear, 1),
        ("quaternion_hermite2", Algorithm::Hermite, 2),
    ] {
        let mut q = s(qtimes.clone(), qvalues.clone());
        q.algorithm = algorithm;
        q.degree = degree;
        q.forward = Extrapolation::Extrapolate;
        q.forward_duration = 15.0;
        cases.push(Case {
            name,
            kind: Kind::UnitQuaternion,
            components: 4,
            sampled: q,
            differs: None,
        });
    }

    // A stationary position with zero velocity, HERMITE with derivatives:
    // every divided difference past order 0 is zero, and 1.x then sums no
    // term at all (0, 0, 0) between samples. Here it is the position.
    let still = [1e6, 2e6, 3e6, 0.0, 0.0, 0.0];
    let mut stationary = s(
        vec![grid(0.0), grid(60.0), grid(120.0)],
        still.iter().cycle().take(18).copied().collect(),
    );
    stationary.derivatives = 1;
    stationary.algorithm = Algorithm::Hermite;
    stationary.degree = 3;
    cases.push(Case {
        name: "hermite_stationary_with_velocity",
        kind: Kind::Plain,
        components: 3,
        sampled: stationary,
        differs: Some("hermite-with-derivatives-drops-a-constant"),
    });
    cases
}

/// The times asked of a sampled case: every sample's own, the midpoints, a
/// little either side of each end and past each duration, and 24 seeded
/// times from before the first sample to after the last.
fn sampled_times(s: &Sampled, state: &mut u64) -> Vec<f64> {
    let mut out = s.times.clone();
    for w in s.times.windows(2) {
        // The midpoint, rounded down to the grid.
        out.push(T0 + (((w[0] + w[1]) / 2.0 - T0) / GRID).floor() * GRID);
    }
    let (first, last) = (s.times[0], *s.times.last().unwrap());
    for d in [
        GRID,
        1.0,
        2.5,
        3.0,
        3.0 + GRID,
        15.0,
        15.0 + GRID,
        120.0,
        120.0 + GRID,
        1000.0,
    ] {
        out.push(first - d);
        out.push(last + d);
    }
    for _ in 0..24 {
        out.push(grid_time(state, first - T0 - 30.0, last - T0 + 30.0));
    }
    out
}

fn write_sampled(record: &mut String, state: &mut u64) {
    for case in sampled_cases() {
        let s = &case.sampled;
        let mut b = ChannelBuilder::new(1);
        let p = b.property(case.name, case.kind, case.components);
        b.segments(
            p,
            0,
            vec![Segment {
                interval: Interval::always(),
                frame: Frame::None,
                values: Values::Sampled(s.clone()),
            }],
        );
        let channel = b.build().unwrap();
        let kind = match case.kind {
            Kind::Plain => "plain",
            Kind::UnitQuaternion => "quaternion",
        };
        write!(
            record,
            "sampled {} {kind} {} {} {} {} {} {} {} {}",
            case.name,
            case.components,
            s.derivatives,
            algorithm_name(s.algorithm),
            s.degree,
            extrapolation_name(s.backward),
            hex(s.backward_duration),
            extrapolation_name(s.forward),
            hex(s.forward_duration),
        )
        .unwrap();
        if let Some(why) = case.differs {
            write!(record, " differs-from-1x {why}").unwrap();
        }
        record.push('\n');
        let per = case.components as usize * (1 + s.derivatives as usize);
        for (i, t) in s.times.iter().enumerate() {
            let values: Vec<String> = s.values[i * per..(i + 1) * per]
                .iter()
                .map(|&v| hex(v))
                .collect();
            writeln!(record, "sample {} {}", hex(*t), values.join(" ")).unwrap();
        }
        for t in sampled_times(s, state) {
            line(record, &channel, t);
        }
        // The edges no 1.x JulianDate can ask.
        for t in [f64::NAN, f64::INFINITY] {
            line(record, &channel, t);
        }
    }
}

fn line(record: &mut String, channel: &[u8], t: f64) {
    let (status, values) = answer(channel, t);
    write!(record, "at {} {}", hex(t), status.name()).unwrap();
    for v in values {
        write!(record, " {}", hex(v)).unwrap();
    }
    record.push('\n');
}

fn open(start: f64, stop: f64, start_closed: bool, stop_closed: bool) -> Interval {
    Interval {
        start,
        stop,
        start_closed,
        stop_closed,
    }
}

fn interval_cases() -> Vec<(&'static str, Vec<Interval>)> {
    let t = |k: f64| T0 + k;
    vec![
        ("one_closed_hour", vec![Interval::closed(t(0.0), t(3600.0))]),
        (
            "touching_and_open",
            vec![
                open(t(0.0), t(10.0), true, false),
                Interval::closed(t(10.0), t(20.0)),
                open(t(20.0), t(30.0), false, false),
                Interval::closed(t(40.0), t(40.0)),
                open(t(50.0), f64::INFINITY, false, true),
            ],
        ),
        (
            "unbounded_before",
            vec![
                open(f64::NEG_INFINITY, t(-100.0), true, false),
                Interval::closed(t(0.5), t(0.75)),
            ],
        ),
        ("never", vec![]),
    ]
}

/// Every end, a grid step either side of it, NaN, both infinities, and
/// 16 seeded times.
fn interval_times(intervals: &[Interval], state: &mut u64) -> Vec<f64> {
    let mut out = vec![f64::NAN, f64::INFINITY, f64::NEG_INFINITY, T0];
    for i in intervals {
        for end in [i.start, i.stop] {
            if end.is_finite() {
                out.extend([end - GRID, end, end + GRID]);
            }
        }
    }
    for _ in 0..16 {
        out.push(grid_time(state, -200.0, 3700.0));
    }
    out
}

fn interval_line(record: &mut String, i: &Interval) {
    writeln!(
        record,
        "interval {} {} {} {}",
        hex(i.start),
        hex(i.stop),
        i.start_closed as u8,
        i.stop_closed as u8
    )
    .unwrap();
}

fn write_intervals(record: &mut String, state: &mut u64) {
    for (name, intervals) in interval_cases() {
        let mut b = ChannelBuilder::new(1);
        b.availability(0, intervals.clone());
        let channel = b.build().unwrap();
        writeln!(record, "intervals {name}").unwrap();
        for i in &intervals {
            interval_line(record, i);
        }
        for t in interval_times(&intervals, state) {
            let out = evaluate(&ChannelView::new(&channel).unwrap(), t)
                .unwrap()
                .into_bytes();
            let available = EvaluatedView::new(&out).unwrap().available(0);
            writeln!(record, "contains {} {}", hex(t), available as u8).unwrap();
        }
    }

    // Values over intervals: a scalar constant per interval (CZML's interval
    // values, 1.x's TimeIntervalCollectionProperty).
    let (name, intervals) = &interval_cases()[1];
    let mut b = ChannelBuilder::new(1);
    let p = b.property(name, Kind::Plain, 1);
    let segments: Vec<Segment> = intervals
        .iter()
        .enumerate()
        .map(|(k, i)| Segment {
            interval: *i,
            frame: Frame::None,
            values: Values::Constant(vec![0.25 + k as f64]),
        })
        .collect();
    b.segments(p, 0, segments.clone());
    let channel = b.build().unwrap();
    writeln!(record, "segments {name} 1").unwrap();
    for s in &segments {
        let Values::Constant(v) = &s.values else {
            unreachable!()
        };
        let i = &s.interval;
        writeln!(
            record,
            "segment {} {} {} {} {}",
            hex(i.start),
            hex(i.stop),
            i.start_closed as u8,
            i.stop_closed as u8,
            hex(v[0])
        )
        .unwrap();
    }
    for t in interval_times(intervals, state) {
        line(record, &channel, t);
    }
}

fn write_record() -> String {
    let mut record = String::from(HEADER);
    let mut state = 0x2545_F491_4F6C_DD1Du64;
    write_sampled(&mut record, &mut state);
    write_intervals(&mut record, &mut state);
    record
}

#[test]
fn the_record_is_what_this_build_writes() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/vectors/time-channel.txt");
    let written = write_record();
    if std::env::var("CESIUM_RUNTIME_WRITE_FIXTURES").as_deref() == Ok("1") {
        std::fs::write(path, &written).unwrap();
        return;
    }
    let committed =
        std::fs::read_to_string(path).expect("no record: run with CESIUM_RUNTIME_WRITE_FIXTURES=1");
    for (n, (a, b)) in committed.lines().zip(written.lines()).enumerate() {
        assert_eq!(a, b, "vectors/time-channel.txt line {} differs", n + 1);
    }
    assert_eq!(
        committed.lines().count(),
        written.lines().count(),
        "vectors/time-channel.txt has another number of lines"
    );
}
