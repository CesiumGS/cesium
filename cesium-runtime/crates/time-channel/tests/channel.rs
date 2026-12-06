//! The time side channel end to end: a channel built, packed, read back,
//! evaluated at chosen times, and its columns read (CS-1804's done-when: a
//! satellite's sampled positions and a feature's availability evaluate as
//! CZML specifies). That the interpolation is CZML's, bit for bit with
//! CesiumJS 1.x, is checked by 2.0's `test/runtimeTimeChannelRecord.test.ts`
//! against this crate's record; these tests check the rules themselves.

use cesium_time_channel::{
    Algorithm, CHANNEL_MAGIC, ChannelBuilder, ChannelView, EvaluatedView, Extrapolation, Frame,
    Interval, Kind, MAX_EVALUATE_WORK, Sampled, Segment, Status, Values, evaluate,
};

/// 2026-04-20 or so: TT seconds past J2000, a whole number, so every time
/// below is exact.
const T0: f64 = 830_000_000.0;

/// A satellite on a circular orbit, as Earth-fixed samples every 60 s: 7,000
/// km radius, one turn in 5,820 s.
fn orbit(t: f64) -> [f64; 3] {
    let angle = 2.0 * std::f64::consts::PI * (t - T0) / 5820.0;
    let r = 7.0e6;
    [
        r * angle.cos(),
        r * angle.sin() * 0.8,
        r * angle.sin() * 0.6,
    ]
}

fn satellite_channel(frame: Frame) -> Vec<u8> {
    let times: Vec<f64> = (0..20).map(|i| T0 + 60.0 * i as f64).collect();
    let values: Vec<f64> = times.iter().flat_map(|&t| orbit(t)).collect();
    let mut sampled = Sampled::new(times, values);
    sampled.algorithm = Algorithm::Lagrange;
    sampled.degree = 5;
    sampled.forward = Extrapolation::Extrapolate;
    sampled.forward_duration = 120.0;

    // Two objects: the satellite, and a ground station that exists for one
    // hour, at a constant Earth-fixed position.
    let mut b = ChannelBuilder::new(2);
    b.availability(1, vec![Interval::closed(T0, T0 + 3600.0)]);
    let position = b.property("position", Kind::Plain, 3);
    b.segments(
        position,
        0,
        vec![Segment {
            interval: Interval::always(),
            frame,
            values: Values::Sampled(sampled),
        }],
    );
    b.segments(
        position,
        1,
        vec![Segment {
            interval: Interval::always(),
            frame: Frame::Fixed,
            values: Values::Constant(vec![6_378_137.0, 0.0, 0.0]),
        }],
    );
    b.build().unwrap()
}

fn at(bytes: &[u8], t: f64) -> Vec<u8> {
    evaluate(&ChannelView::new(bytes).unwrap(), t)
        .unwrap()
        .into_bytes()
}

#[test]
fn a_satellites_sampled_positions_evaluate_at_chosen_times() {
    let channel = satellite_channel(Frame::Fixed);

    // At a sample's own time: the sample, exactly.
    let out = at(&channel, T0 + 600.0);
    let v = EvaluatedView::new(&out).unwrap();
    let p = v.property(0);
    assert_eq!(p.name, "position");
    assert_eq!(p.status(0), Status::Value as u8);
    for c in 0..3 {
        assert_eq!(p.value(0, c), orbit(T0 + 600.0)[c]);
    }

    // Between samples: degree 5 through six samples around the time, the
    // window starting three samples before the first sample after it (two
    // before, then one more), moved to fit. Against the orbit the samples
    // come from, the difference is within Lagrange's remainder: each
    // component's sixth derivative is at most r w^6, so the error is at most
    // r w^6 |(t - t_0) ... (t - t_5)| / 6!. That checks the window and the
    // polynomial; it is not an accuracy (a real source's is its samples').
    let w = 2.0 * std::f64::consts::PI / 5820.0;
    for (k, first) in [(17.0, 0), (450.5, 5), (899.25, 12), (1079.0, 14)] {
        let t = T0 + k;
        let out = at(&channel, t);
        let p = EvaluatedView::new(&out).unwrap().property(0);
        assert_eq!(p.status(0), Status::Value as u8, "at {k}");
        let product: f64 = (first..first + 6)
            .map(|i| (k - 60.0 * i as f64).abs())
            .product();
        // The remainder, and a micrometer for the arithmetic's rounding.
        let bound = 7.0e6 * w.powi(6) * product / 720.0 + 1e-6;
        let want = orbit(t);
        for (c, want) in want.iter().enumerate() {
            let error = (p.value(0, c) - want).abs();
            assert!(
                error <= bound,
                "at {k}: component {c} off by {error} m, bound {bound} m"
            );
        }
    }

    // After the last sample (T0 + 1140): extrapolated for 120 s, then none.
    let after = |k: f64| {
        let out = at(&channel, T0 + 1140.0 + k);
        EvaluatedView::new(&out).unwrap().property(0).status(0)
    };
    assert_eq!(after(120.0), Status::Value as u8);
    assert_eq!(after(120.5), Status::AfterSamples as u8);
    // Before the first, no backward extrapolation.
    let out = at(&channel, T0 - 0.5);
    let p = EvaluatedView::new(&out).unwrap().property(0);
    assert_eq!(p.status(0), Status::BeforeSamples as u8);
    assert!(p.value(0, 0).is_nan());
    // The ground station's constant is there throughout.
    assert_eq!(p.status(1), Status::Value as u8);
    assert_eq!(p.value(1, 0), 6_378_137.0);
}

#[test]
fn a_features_availability_evaluates_at_chosen_times() {
    let channel = satellite_channel(Frame::Fixed);
    let available = |t: f64| {
        let out = at(&channel, t);
        let v = EvaluatedView::new(&out).unwrap();
        (v.available(0), v.available(1))
    };
    // The satellite has no availability: always. The station: one closed hour.
    assert_eq!(available(T0 - 1.0), (true, false));
    assert_eq!(available(T0), (true, true));
    assert_eq!(available(T0 + 3600.0), (true, true));
    assert_eq!(available(T0 + 3_600.000_000_5), (true, false));
    assert_eq!(available(f64::NAN), (true, false));
}

#[test]
fn inertial_positions_are_refused_by_name_row_by_row() {
    let channel = satellite_channel(Frame::Inertial);
    let out = at(&channel, T0 + 600.0);
    let p = EvaluatedView::new(&out).unwrap().property(0);
    assert_eq!(Status::from_u8(p.status(0)), Some(Status::Inertial));
    assert_eq!(Status::Inertial.name(), "inertial");
    assert!(p.value(0, 0).is_nan());
    // The Earth-fixed station still answers.
    assert_eq!(p.status(1), Status::Value as u8);
}

#[test]
fn interval_values_come_from_the_segment_that_holds_the_time() {
    let mut b = ChannelBuilder::new(1);
    let scale = b.property("billboard.scale", Kind::Plain, 1);
    let constant = |interval, v| Segment {
        interval,
        frame: Frame::None,
        values: Values::Constant(vec![v]),
    };
    b.segments(
        scale,
        0,
        vec![
            constant(Interval::closed(T0, T0 + 10.0), 1.0),
            constant(
                Interval {
                    start: T0 + 10.0,
                    stop: T0 + 20.0,
                    start_closed: false,
                    stop_closed: true,
                },
                2.0,
            ),
        ],
    );
    let channel = b.build().unwrap();
    let value = |t: f64| {
        let out = at(&channel, t);
        let p = EvaluatedView::new(&out).unwrap().property(0);
        (p.status(0), p.value(0, 0))
    };
    assert_eq!(value(T0 + 10.0), (0, 1.0));
    assert_eq!(value(T0 + 10.5), (0, 2.0));
    assert_eq!(value(T0 + 20.0), (0, 2.0));
    assert_eq!(value(T0 + 20.5).0, Status::NoInterval as u8);
}

#[test]
fn one_sample_holds_but_does_not_interpolate() {
    let mut b = ChannelBuilder::new(1);
    let p = b.property("value", Kind::Plain, 1);
    let mut s = Sampled::new(vec![T0], vec![5.0]);
    s.backward = Extrapolation::Hold;
    s.forward = Extrapolation::Extrapolate;
    b.segments(
        p,
        0,
        vec![Segment {
            interval: Interval::always(),
            frame: Frame::None,
            values: Values::Sampled(s),
        }],
    );
    let channel = b.build().unwrap();
    let status = |t: f64| {
        let out = at(&channel, t);
        EvaluatedView::new(&out).unwrap().property(0).status(0)
    };
    assert_eq!(status(T0), Status::Value as u8);
    assert_eq!(status(T0 - 1.0), Status::Value as u8);
    assert_eq!(status(T0 + 1.0), Status::TooFewSamples as u8);
    assert_eq!(status(f64::INFINITY), Status::TimeNotFinite as u8);
}

fn one_segment(values: Values, kind: Kind, components: u32) -> ChannelBuilder {
    let mut b = ChannelBuilder::new(1);
    let p = b.property("p", kind, components);
    b.segments(
        p,
        0,
        vec![Segment {
            interval: Interval::always(),
            frame: Frame::None,
            values,
        }],
    );
    b
}

#[test]
fn the_builder_refuses_what_the_format_forbids() {
    let refused = |b: &ChannelBuilder| b.build().unwrap_err().0;
    // Times out of order.
    let s = Sampled::new(vec![T0 + 1.0, T0], vec![0.0, 1.0]);
    assert!(
        refused(&one_segment(Values::Sampled(s), Kind::Plain, 1)).contains("strictly increasing")
    );
    // Values that don't match the components.
    let s = Sampled::new(vec![T0, T0 + 1.0], vec![0.0, 1.0, 2.0]);
    assert!(refused(&one_segment(Values::Sampled(s), Kind::Plain, 1)).contains("components"));
    // A quaternion of three components.
    assert!(
        refused(&one_segment(
            Values::Constant(vec![0.0; 3]),
            Kind::UnitQuaternion,
            3
        ))
        .contains("four")
    );
    // An empty interval, and overlapping availability.
    let mut b = ChannelBuilder::new(1);
    b.availability(
        0,
        vec![Interval {
            start: T0,
            stop: T0,
            start_closed: true,
            stop_closed: false,
        }],
    );
    assert!(refused(&b).contains("empty interval"));
    let mut b = ChannelBuilder::new(1);
    b.availability(
        0,
        vec![
            Interval::closed(T0, T0 + 2.0),
            Interval::closed(T0 + 2.0, T0 + 3.0),
        ],
    );
    assert!(refused(&b).contains("overlap"));
    // Touching at one instant is fine when only one holds it.
    let mut b = ChannelBuilder::new(1);
    let open = Interval {
        start: T0 + 2.0,
        stop: T0 + 3.0,
        start_closed: false,
        stop_closed: true,
    };
    b.availability(0, vec![Interval::closed(T0, T0 + 2.0), open]);
    assert!(b.build().is_ok());
    // A degree past its limit.
    let mut s = Sampled::new(vec![T0, T0 + 1.0], vec![0.0, 1.0]);
    s.degree = 33;
    assert!(refused(&one_segment(Values::Sampled(s), Kind::Plain, 1)).contains("MAX_DEGREE"));
}

#[test]
fn the_view_refuses_damaged_bytes_without_panicking() {
    let good = satellite_channel(Frame::Fixed);
    assert!(ChannelView::new(&good).is_ok());
    // Another major version, by name.
    let mut other = good.clone();
    other[4] = 1;
    assert!(
        ChannelView::new(&other)
            .unwrap_err()
            .0
            .contains("major version")
    );
    // Every single-byte corruption and every truncation is refused or read
    // safely: no panic, no read out of bounds.
    for i in 0..good.len() {
        for flip in [0x01u8, 0x80, 0xFF] {
            let mut bad = good.clone();
            bad[i] ^= flip;
            if let Ok(view) = ChannelView::new(&bad) {
                let _ = evaluate(&view, T0 + 100.25);
            }
        }
    }
    for len in 0..good.len() {
        assert!(ChannelView::new(&good[..len]).is_err());
    }
    // The evaluated columns' reader refuses damage the same way.
    let out = at(&good, T0);
    for len in 0..out.len() {
        assert!(EvaluatedView::new(&out[..len]).is_err());
    }
}

#[test]
fn rows_that_share_their_references_are_refused() {
    // Checking a channel takes time linear in its size: rows that point
    // property after property, or row after row, at the same records would
    // multiply the work, so the view refuses them by name.
    let mut b = ChannelBuilder::new(2);
    let p = b.property("scale", Kind::Plain, 1);
    let q = b.property("color", Kind::Plain, 1);
    let constant = |start: f64, stop: f64, v: f64| Segment {
        interval: Interval::closed(start, stop),
        frame: Frame::None,
        values: Values::Constant(vec![v]),
    };
    b.segments(p, 0, vec![constant(0.0, 1.0, 1.0), constant(2.0, 3.0, 2.0)]);
    b.segments(q, 1, vec![constant(0.0, 1.0, 3.0)]);
    let good = b.build().unwrap();
    assert!(ChannelView::new(&good).is_ok());

    let u32_at = |b: &[u8], at: usize| u32::from_le_bytes(b[at..at + 4].try_into().unwrap());
    let put = |b: &mut Vec<u8>, at: usize, v: u32| b[at..at + 4].copy_from_slice(&v.to_le_bytes());
    let table = |b: &[u8], t: usize| {
        (
            u32_at(b, 24 + 12 * t) as usize,
            u32_at(b, 32 + 12 * t) as usize,
        )
    };

    // The second property's rows read as the first's.
    let mut shared = good.clone();
    let (properties, stride) = table(&shared, 3);
    put(&mut shared, properties + stride + 16, 0);
    let refusal = ChannelView::new(&shared).unwrap_err().0;
    assert!(refusal.contains("first row"), "{refusal}");

    // Object 1's row for `scale` reads object 0's two segments again.
    let mut again = good.clone();
    let (rows, stride) = table(&again, 4);
    put(&mut again, rows + stride, 0);
    put(&mut again, rows + stride + 4, 2);
    let refusal = ChannelView::new(&again).unwrap_err().0;
    assert!(refusal.contains("outnumber the segments"), "{refusal}");
}

/// A channel packed by hand: a header, then each table `(bytes, count,
/// stride)` on a multiple of 8, so a test can write what the builder never
/// would.
fn pack(objects: u32, tables: [(Vec<u8>, u32, u32); 8]) -> Vec<u8> {
    let mut out = vec![0u8; 120];
    let mut descriptors = Vec::new();
    for (bytes, count, stride) in tables {
        out.resize(out.len().next_multiple_of(8), 0);
        descriptors.push((out.len() as u32, count, stride));
        out.extend_from_slice(&bytes);
    }
    out.resize(out.len().next_multiple_of(8), 0);
    let total = out.len() as u32;
    out[0..4].copy_from_slice(&CHANNEL_MAGIC.to_le_bytes());
    out[6..8].copy_from_slice(&1u16.to_le_bytes());
    out[8..12].copy_from_slice(&120u32.to_le_bytes());
    out[12..16].copy_from_slice(&total.to_le_bytes());
    out[16..20].copy_from_slice(&objects.to_le_bytes());
    for (t, (offset, count, stride)) in descriptors.into_iter().enumerate() {
        let at = 24 + 12 * t;
        for (k, v) in [offset, count, stride].into_iter().enumerate() {
            out[at + 4 * k..at + 4 * k + 4].copy_from_slice(&v.to_le_bytes());
        }
    }
    out
}

fn u32s(words: impl IntoIterator<Item = u32>) -> Vec<u8> {
    words.into_iter().flat_map(u32::to_le_bytes).collect()
}

fn f64s(numbers: impl IntoIterator<Item = f64>) -> Vec<u8> {
    numbers.into_iter().flat_map(f64::to_le_bytes).collect()
}

/// The review's crafted channel: `rows` objects with one property of 16
/// components, every row one segment on one shared sampled record of 33
/// samples, HERMITE degree 32. Each row costs 24 bytes and asks for a full
/// degree-32 window.
fn shared_window(rows: u32) -> Vec<u8> {
    let samples = 33u32;
    let mut numbers: Vec<f64> = (0..samples).map(|i| T0 + i as f64).collect();
    numbers.extend((0..samples * 16).map(|i| (i as f64 * 0.37).sin()));
    let mut interval = f64s([f64::NEG_INFINITY, f64::INFINITY]);
    interval.extend(u32s([3, 0]));
    let mut sampled = u32s([0, samples, samples, 0, Algorithm::Hermite as u32, 32, 0, 0]);
    sampled.extend(f64s([0.0, 0.0]));
    let count = numbers.len() as u32;
    pack(
        rows,
        [
            (b"position".to_vec(), 8, 1),
            (u32s((0..rows).flat_map(|_| [u32::MAX, 0])), rows, 8),
            (interval, 1, 24),
            (u32s([0, 8, Kind::Plain as u32, 16, 0, 0]), 1, 24),
            (u32s((0..rows).flat_map(|i| [i, 1])), rows, 8),
            (u32s((0..rows).flat_map(|_| [0, 0, 2, 0])), rows, 16),
            (sampled, 1, 48),
            (f64s(numbers), count, 8),
        ],
    )
}

#[test]
fn one_evaluates_work_is_bounded_when_the_channel_is_read() {
    // The review's case: 2^20 rows on one shared degree-32 window, 32 MiB,
    // took 12 s to evaluate natively. Refused by name before any evaluate.
    let crafted = shared_window(1 << 20);
    let refusal = ChannelView::new(&crafted).unwrap_err().0;
    assert!(refusal.contains("MAX_EVALUATE_WORK"), "{refusal}");

    // The same shape up to the limit reads and evaluates; one row more is
    // refused. The work is counted, not timed, so the edge is exact.
    let one = ChannelView::new(&shared_window(1)).unwrap().work();
    let two = ChannelView::new(&shared_window(2)).unwrap().work();
    let per_row = two - one;
    let rows = ((MAX_EVALUATE_WORK - (one - per_row)) / per_row) as u32;
    let edge = shared_window(rows);
    let view = ChannelView::new(&edge).unwrap();
    assert!(view.work() <= MAX_EVALUATE_WORK);
    let out = evaluate(&view, T0 + 16.5).unwrap().into_bytes();
    let columns = EvaluatedView::new(&out).unwrap();
    assert_eq!(
        columns.property(0).status(rows as usize - 1),
        Status::Value as u8
    );
    let refusal = ChannelView::new(&shared_window(rows + 1)).unwrap_err().0;
    assert!(refusal.contains("MAX_EVALUATE_WORK"), "{refusal}");
}

#[test]
fn an_ordinary_channel_is_far_under_the_work_limit() {
    // 10,000 objects, each with availability, a position sampled every 60
    // s for an hour (HERMITE degree 5 with velocities), an orientation
    // (LAGRANGE degree 7), and eight constants of up to four components:
    // more than CZML's large scenes carry per object. A sampled segment's
    // work grows with the log of its samples, so a longer span adds little.
    let objects = 10_000;
    let times: Vec<f64> = (0..60).map(|i| T0 + 60.0 * i as f64).collect();
    let mut position = Sampled::new(
        times.clone(),
        times
            .iter()
            .flat_map(|&t| [t, 2.0 * t, 3.0 * t, 1.0, 2.0, 3.0])
            .collect(),
    );
    position.derivatives = 1;
    position.algorithm = Algorithm::Hermite;
    position.degree = 5;
    let mut orientation = Sampled::new(
        times.clone(),
        times.iter().flat_map(|_| [0.0, 0.0, 0.0, 1.0]).collect(),
    );
    orientation.algorithm = Algorithm::Lagrange;
    orientation.degree = 7;
    let mut b = ChannelBuilder::new(objects);
    let p = b.property("position", Kind::Plain, 3);
    let q = b.property("orientation", Kind::UnitQuaternion, 4);
    let constants: Vec<usize> = (0..8)
        .map(|k| b.property(&format!("constant{k}"), Kind::Plain, 1 + k as u32 % 4))
        .collect();
    let segment = |values: Values| Segment {
        interval: Interval::always(),
        frame: Frame::None,
        values,
    };
    for o in 0..objects {
        b.availability(o, vec![Interval::closed(T0, T0 + 3600.0)]);
        b.segments(p, o, vec![segment(Values::Sampled(position.clone()))]);
        b.segments(q, o, vec![segment(Values::Sampled(orientation.clone()))]);
        for (k, &c) in constants.iter().enumerate() {
            b.segments(c, o, vec![segment(Values::Constant(vec![0.5; 1 + k % 4]))]);
        }
    }
    let channel = b.build().unwrap();
    let work = ChannelView::new(&channel).unwrap().work();
    println!("10,000 ordinary objects: work {work} of {MAX_EVALUATE_WORK}");
    assert!(work * 10 < MAX_EVALUATE_WORK, "work {work}");
}

#[test]
fn properties_whose_names_overlap_past_the_strings_are_refused() {
    // 4,096 properties all naming one 32 KiB string would make the
    // evaluated columns copy 128 MiB of names: the names' lengths together
    // may not pass the strings table's bytes.
    let name = vec![b'a'; 1 << 15];
    let properties = 4096u32;
    let channel = pack(
        0,
        [
            (name, 1 << 15, 1),
            (vec![], 0, 8),
            (vec![], 0, 24),
            (
                u32s((0..properties).flat_map(|_| [0, 1 << 15, 1, 1, 0, 0])),
                properties,
                24,
            ),
            (vec![], 0, 8),
            (vec![], 0, 16),
            (vec![], 0, 48),
            (vec![], 0, 8),
        ],
    );
    let refusal = ChannelView::new(&channel).unwrap_err().0;
    assert!(refusal.contains("names together"), "{refusal}");
}

#[test]
fn a_newer_minor_versions_longer_records_still_read() {
    // A reader honors each table's stated stride: rewrite the channel with
    // every record 8 bytes longer, as a later minor version might.
    let good = satellite_channel(Frame::Fixed);
    let wider = widen(&good, 8);
    let a = at(&good, T0 + 450.5);
    let b = at(&wider, T0 + 450.5);
    assert_eq!(a, b);
}

/// The channel with each record table's stride grown by `extra` bytes.
fn widen(bytes: &[u8], extra: usize) -> Vec<u8> {
    let u32_at =
        |b: &[u8], at: usize| u32::from_le_bytes(b[at..at + 4].try_into().unwrap()) as usize;
    let header = u32_at(bytes, 8);
    let mut out = bytes[..header].to_vec();
    for t in 0..8 {
        let d = 24 + 12 * t;
        let (offset, count, stride) =
            (u32_at(bytes, d), u32_at(bytes, d + 4), u32_at(bytes, d + 8));
        let new_stride = if t == 0 || t == 7 {
            stride
        } else {
            stride + extra
        };
        while !out.len().is_multiple_of(8) {
            out.push(0);
        }
        let at = out.len();
        for i in 0..count {
            out.extend_from_slice(&bytes[offset + i * stride..offset + (i + 1) * stride]);
            out.extend(std::iter::repeat_n(0u8, new_stride - stride));
        }
        out[d..d + 4].copy_from_slice(&(at as u32).to_le_bytes());
        out[d + 8..d + 12].copy_from_slice(&(new_stride as u32).to_le_bytes());
    }
    while !out.len().is_multiple_of(8) {
        out.push(0);
    }
    let len = out.len() as u32;
    out[12..16].copy_from_slice(&len.to_le_bytes());
    out
}
