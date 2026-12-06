//! The ephemeris vector record (`vectors/ephemeris.txt`, CS-1928): two
//! hand-built kernels, what the readers make of them and of hostile
//! variants, and the evaluations at fixed instants.
//!
//! The kernels are written here by [`super::daf::write_daf`] from seeded
//! coefficients: no ephemeris data, so the record can be committed. They
//! hold every segment type the readers take: an SPK with type-2 segments
//! for the Sun, the Earth-Moon barycenter and the Moon and one segment each
//! of types 8, 9, 12 and 13, and a PCK with a type-2 segment for the Moon's
//! principal axes.
//!
//! [`write`] makes the whole record, so the same text comes out of the
//! native build (`tests/ephemeris_vectors.rs`, which writes and checks the
//! file) and the WebAssembly one (`scripts/math-vectors.mjs`, through
//! `examples/frames_wasm.rs`). 2.0's `test/runtimeEphemerisRecord.test.ts`
//! reads the kernels' bytes from the record and checks `@cesium/frames`'
//! DAF, SPK and PCK readers, its Chebyshev evaluation and its `Ephemeris`
//! against the lines. Agreement at these vectors is a sample, not a
//! property, and says nothing of accuracy: the data tests do that.
//!
//! The record's lines, each value a binary64's bits in hex unless named:
//!
//! - `daf <kernel> <spk|pck> <bytes>`, then `hex <kernel> <offset> <bytes in
//!   hex>` for each 64-byte run of the file that isn't all zero.
//! - `comments <kernel> <the comment area's text, UTF-8 in hex>`.
//! - `segment <kernel> <index> 2 <target> <center> <frame> <start> <end>
//!   <init> <interval> <record size> <count>` for a type-2 segment.
//! - `states <kernel> <index> <type> <target> <center> <frame> <start>
//!   <end> <window> <lagrange|hermite> <count> <epochs…>`.
//! - `case <name> <kernel> <reader> <outcome> <shared|runtime> <patch…>`: a
//!   hostile or odd variant of a kernel and what the reader made of it
//!   (`accepted`, or [`super::daf::Refusal::name`]). The reader is `spk`
//!   (2.0's `readSpk`) or `daf` (2.0's `readDaf`). `runtime` marks a
//!   refusal 2.0 doesn't make. A patch is `at:<offset>:<bytes in hex>` or
//!   `cut:<length>`.
//! - `cheb <kernel> <segment> <t> <x y z vx vy vz>`: one segment's
//!   Chebyshev evaluation.
//! - `pa_to_me <9 entries>`: the Moon's principal axes to mean Earth.
//! - `eph <function> <tdb> <outputs…>` or `eph <function> <tdb> refused`:
//!   the [`super::Ephemeris`] over the two kernels.

use super::daf::{DafKind, Limits, SegmentToWrite, write_daf};
use super::ephemeris::{Answer, Ephemeris, Unanswered, moon_pa_to_me};
use super::spk::{Kernel, Method, Segment};

const HEADER: &str = "\
# cesium-runtime's ephemeris vectors (CS-1928): src/ephemeris/, by src/ephemeris/record.rs, which says what each line holds.
# Written by tests/ephemeris_vectors.rs (CESIUM_RUNTIME_WRITE_FIXTURES=1); that test fails when this file isn't what the build writes.
# Checked bit for bit for WebAssembly by scripts/math-vectors.mjs (npm run runtime:math), and against 2.0's @cesium/frames by test/runtimeEphemerisRecord.test.ts.
# The two kernels are hand-built from seeded coefficients: they hold no ephemeris data.
";

/// The record's first instant: every type-2 segment's records start here.
pub const INIT: f64 = 7.0e8;
/// The span the type-2 segments' summaries give: inside the records, as an
/// excerpt's is.
pub const SPAN: [f64; 2] = [INIT + 1000.5, INIT + 4_147_200.0 - 2000.25];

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

/// Type-2 records: `count` records of `n` coefficients per axis, each
/// axis's terms falling off as 1/(k+1)², `scale` the size of c0.
fn chebyshev_records(
    state: &mut u64,
    n: usize,
    count: usize,
    interval: f64,
    scale: [f64; 3],
) -> Vec<f64> {
    let mut data = Vec::new();
    for i in 0..count {
        data.push(INIT + (i as f64 + 0.5) * interval);
        data.push(interval / 2.0);
        for s in scale {
            for k in 0..n {
                let size = if k == 0 { s } else { s.abs().max(1.0) * 1e-3 };
                data.push(uniform(state, -1.0, 1.0) * size / ((k + 1) * (k + 1)) as f64);
            }
        }
    }
    data.extend([INIT, interval, (2 + 3 * n) as f64, count as f64]);
    data
}

fn type2(ints: Vec<i32>, name: &str, data: Vec<f64>) -> SegmentToWrite {
    SegmentToWrite {
        start: SPAN[0],
        end: SPAN[1],
        ints,
        name: name.into(),
        data,
    }
}

/// A discrete-state segment of `kind` (8, 9, 12 or 13) with `n` states.
fn states_segment(state: &mut u64, kind: i32, n: usize, stored: f64) -> SegmentToWrite {
    let equal = kind == 8 || kind == 12;
    let mut epochs = Vec::with_capacity(n);
    let mut t = INIT + 5000.0;
    for _ in 0..n {
        epochs.push(t);
        t += if equal {
            60.0
        } else {
            uniform(state, 30.0, 90.0).floor()
        };
    }
    let mut data = Vec::new();
    for _ in 0..n {
        for scale in [7000.0, 7000.0, 7000.0, 7.5, 7.5, 7.5] {
            data.push(uniform(state, -1.0, 1.0) * scale);
        }
    }
    if equal {
        data.extend([epochs[0], 60.0, stored, n as f64]);
    } else {
        data.extend(&epochs);
        // The directory: every 100th epoch.
        data.extend((1..=(n - 1) / 100).map(|k| epochs[k * 100 - 1]));
        data.extend([stored, n as f64]);
    }
    SegmentToWrite {
        start: epochs[0],
        end: epochs[n - 1],
        ints: vec![-1001, 399, 1, kind],
        name: format!("TYPE {kind} STATES"),
        data,
    }
}

/// The two hand-built kernels: `[spk, pck]`.
pub fn fixture() -> [Vec<u8>; 2] {
    let mut state = 0x1928_e9a0_0000_5eedu64;
    let spk = vec![
        type2(
            vec![10, 0, 1, 2],
            "SUN",
            chebyshev_records(&mut state, 7, 6, 691_200.0, [-9.0e5, -5.6e5, -2.1e5]),
        ),
        type2(
            vec![3, 0, 1, 2],
            "EARTH-MOON BARYCENTER",
            chebyshev_records(&mut state, 9, 12, 345_600.0, [2.7e7, -1.38e8, -5.97e7]),
        ),
        type2(
            vec![301, 3, 1, 2],
            "MOON",
            chebyshev_records(&mut state, 5, 24, 172_800.0, [-9.2e4, 3.1e5, 1.3e5]),
        ),
        states_segment(&mut state, 8, 10, 3.0),
        states_segment(&mut state, 9, 12, 5.0),
        states_segment(&mut state, 12, 8, 3.0),
        states_segment(&mut state, 13, 101, 7.0),
    ];
    let pck = vec![SegmentToWrite {
        start: SPAN[0],
        end: SPAN[1],
        ints: vec![31008, 1, 2],
        name: "MOON PRINCIPAL AXES".into(),
        data: chebyshev_records(&mut state, 6, 12, 345_600.0, [-0.058, 0.421, 2606.26]),
    }];
    let comments = "Hand-built for cesium-frames' vector record (CS-1928).\n\
                    Seeded coefficients: no ephemeris data.";
    [
        write_daf(DafKind::Spk, "CESIUM-FRAMES RECORD SPK", comments, &spk).unwrap_or_default(),
        write_daf(DafKind::Pck, "CESIUM-FRAMES RECORD PCK", comments, &pck).unwrap_or_default(),
    ]
}

/// Which of 2.0's readers a case goes through.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reader {
    /// 2.0's `readSpk`: [`Kernel::read_spk`].
    Spk,
    /// 2.0's `readDaf`, for the PCK: [`Kernel::read`].
    Daf,
}

/// A change to a kernel's bytes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Patch {
    At(usize, Vec<u8>),
    Cut(usize),
}

/// A hostile or odd variant of a kernel, and what the reader should make of
/// it (`accepted`, or a refusal's name).
#[derive(Clone, Debug)]
pub struct Case {
    pub name: &'static str,
    pub kernel: usize,
    pub reader: Reader,
    pub patches: Vec<Patch>,
    pub expected: &'static str,
}

/// `bytes` with `patches` applied. A patch past the end is cut short.
pub fn patched(bytes: &[u8], patches: &[Patch]) -> Vec<u8> {
    let mut out = bytes.to_vec();
    for patch in patches {
        match patch {
            Patch::At(at, b) => {
                for (k, v) in b.iter().enumerate() {
                    if let Some(slot) = out.get_mut(at + k) {
                        *slot = *v;
                    }
                }
            }
            Patch::Cut(n) => out.truncate(*n),
        }
    }
    out
}

/// What `reader` makes of `bytes`: `accepted`, or the refusal's name.
pub fn outcome(bytes: &[u8], reader: Reader) -> &'static str {
    let limits = Limits::default();
    let read = match reader {
        Reader::Spk => Kernel::read_spk(bytes, &limits),
        Reader::Daf => Kernel::read(bytes, &limits),
    };
    match read {
        Ok(_) => "accepted",
        Err(refusal) => refusal.name(),
    }
}

/// Where a segment's summary and trailer lie in a kernel's bytes.
struct Layout {
    /// Byte offset of the first summary record.
    record: usize,
    /// Doubles per summary.
    size: usize,
}

impl Layout {
    fn of(bytes: &[u8]) -> Layout {
        let forward = super::daf::i32_at(bytes, 76).unwrap_or(1).max(1) as usize;
        let ni = super::daf::i32_at(bytes, 12).unwrap_or(6) as usize;
        Layout {
            record: (forward - 1) * 1024,
            size: 2 + ni.div_ceil(2),
        }
    }
    /// Byte offset of summary `i`'s doubles.
    fn summary(&self, i: usize) -> usize {
        self.record + (3 + i * self.size) * 8
    }
    /// Byte offset of summary `i`'s integer `k`.
    fn int(&self, i: usize, k: usize) -> usize {
        self.summary(i) + 16 + 4 * k
    }
}

fn int(x: i32) -> Vec<u8> {
    x.to_le_bytes().to_vec()
}

fn double(x: f64) -> Vec<u8> {
    x.to_le_bytes().to_vec()
}

/// The byte offset of the double at a 1-based address.
fn address(a: i32) -> usize {
    (a as usize - 1) * 8
}

/// The cases the record holds, on the fixture's layout.
pub fn cases(fixture: &[Vec<u8>; 2]) -> Vec<Case> {
    let spk = Layout::of(&fixture[0]);
    let pck = Layout::of(&fixture[1]);
    let last = |l: &Layout, bytes: &[u8], i: usize, k: usize| {
        super::daf::i32_at(bytes, l.int(i, k)).unwrap_or(1)
    };
    // SPK segment 0 (the Sun, type 2): its last address and trailer.
    let sun_last = last(&spk, &fixture[0], 0, 5);
    let sun_trailer = address(sun_last - 3);
    // SPK segments 3 to 6 (types 8, 9, 12, 13): their last addresses.
    let t8_last = last(&spk, &fixture[0], 3, 5);
    let t9_first = last(&spk, &fixture[0], 4, 4);
    let t9_last = last(&spk, &fixture[0], 4, 5);
    let t12_last = last(&spk, &fixture[0], 5, 5);
    let at = |offset: usize, bytes: Vec<u8>| Patch::At(offset, bytes);
    let c = |name, kernel, reader, patches, expected| Case {
        name,
        kernel,
        reader,
        patches,
        expected,
    };
    use Reader::{Daf, Spk};
    vec![
        c("as_written", 0, Spk, vec![], "accepted"),
        c("pck_as_written", 1, Daf, vec![], "accepted"),
        c(
            "old_id",
            0,
            Spk,
            vec![at(0, b"NAIF/DAF".to_vec())],
            "accepted",
        ),
        c(
            "old_id_pck",
            1,
            Daf,
            vec![at(0, b"NAIF/DAF".to_vec())],
            "accepted",
        ),
        c("short", 0, Spk, vec![Patch::Cut(1000)], "short"),
        c(
            "unknown_id",
            0,
            Spk,
            vec![at(0, b"DAF/XYZ ".to_vec())],
            "unknown_id",
        ),
        c(
            "big_endian",
            0,
            Spk,
            vec![at(88, b"BIG-IEEE".to_vec())],
            "not_little_endian",
        ),
        c(
            "nd_too_large",
            0,
            Spk,
            vec![at(8, int(200))],
            "bad_summary_format",
        ),
        c(
            "ni_too_small",
            0,
            Spk,
            vec![at(12, int(1))],
            "bad_summary_format",
        ),
        c(
            "forward_negative",
            0,
            Spk,
            vec![at(76, int(-3))],
            "corrupt_chain",
        ),
        c(
            "forward_past_file",
            0,
            Spk,
            vec![at(76, int(9999))],
            "corrupt_chain",
        ),
        c(
            "chain_loops",
            0,
            Spk,
            vec![at(spk.record, double((spk.record / 1024 + 1) as f64))],
            "corrupt_chain",
        ),
        c(
            "next_fractional",
            0,
            Spk,
            vec![at(spk.record, double(2.5))],
            "corrupt_chain",
        ),
        c(
            "next_past_file",
            0,
            Spk,
            vec![at(spk.record, double(1e300))],
            "corrupt_chain",
        ),
        c(
            "count_too_large",
            0,
            Spk,
            vec![at(spk.record + 16, double(26.0))],
            "corrupt_summary_record",
        ),
        c(
            "count_fractional",
            0,
            Spk,
            vec![at(spk.record + 16, double(2.5))],
            "corrupt_summary_record",
        ),
        c(
            "count_nan",
            0,
            Spk,
            vec![at(spk.record + 16, double(f64::NAN))],
            "corrupt_summary_record",
        ),
        c(
            "spk_with_pck_summaries",
            0,
            Spk,
            vec![at(12, int(5))],
            "wrong_summary_size",
        ),
        c("pck_read_as_spk", 1, Spk, vec![], "not_spk"),
        c(
            "unsupported_type",
            0,
            Spk,
            vec![at(spk.int(0, 3), int(3))],
            "unsupported_type",
        ),
        c(
            "pck_state_type",
            1,
            Daf,
            vec![at(pck.int(0, 2), int(8))],
            "unsupported_type",
        ),
        c(
            "type2_too_short",
            0,
            Spk,
            vec![at(spk.int(0, 5), int(last(&spk, &fixture[0], 0, 4) + 3))],
            "type2_too_short",
        ),
        c(
            "type2_past_file",
            0,
            Spk,
            vec![at(spk.int(0, 5), int(i32::MAX))],
            "data_outside_file",
        ),
        c(
            "type2_interval_negative",
            0,
            Spk,
            vec![at(sun_trailer + 8, double(-1.0))],
            "type2_interval",
        ),
        c(
            "type2_interval_nan",
            0,
            Spk,
            vec![at(sun_trailer + 8, double(f64::NAN))],
            "type2_interval",
        ),
        c(
            "type2_record_size",
            0,
            Spk,
            vec![at(sun_trailer + 16, double(22.0))],
            "type2_trailer",
        ),
        c(
            "type2_count",
            0,
            Spk,
            vec![at(sun_trailer + 24, double(5.0))],
            "type2_trailer",
        ),
        c(
            "type2_start_nan",
            0,
            Spk,
            vec![at(sun_trailer, double(f64::NAN))],
            "type2_start",
        ),
        c(
            "state_address_range",
            0,
            Spk,
            vec![at(spk.int(3, 4), int(0))],
            "state_address_range",
        ),
        c(
            "state_past_file",
            0,
            Spk,
            vec![at(spk.int(3, 5), int(i32::MAX))],
            "data_outside_file",
        ),
        c(
            "state_count",
            0,
            Spk,
            vec![at(address(t8_last), double(11.0))],
            "state_trailer",
        ),
        c(
            "state_degree_fractional",
            0,
            Spk,
            vec![at(address(t8_last - 1), double(2.5))],
            "state_trailer",
        ),
        c(
            "state_window_lagrange",
            0,
            Spk,
            vec![at(address(t8_last - 1), double(40.0))],
            "state_window",
        ),
        c(
            "state_window_hermite",
            0,
            Spk,
            vec![at(address(t12_last - 1), double(20.0))],
            "state_window",
        ),
        c(
            "state_window_past_count",
            0,
            Spk,
            vec![at(address(t9_last - 1), double(12.0))],
            "state_window",
        ),
        c(
            "state_step_zero",
            0,
            Spk,
            vec![at(address(t8_last - 2), double(0.0))],
            "state_step",
        ),
        c(
            "state_first_epoch_infinite",
            0,
            Spk,
            vec![at(address(t8_last - 3), double(f64::INFINITY))],
            "state_step",
        ),
        c(
            "state_epochs_repeat",
            0,
            Spk,
            vec![at(address(t9_first + 6 * 12 + 3), double(INIT + 5000.0))],
            "state_epochs",
        ),
        c(
            "state_start_nan",
            0,
            Spk,
            vec![at(spk.summary(4), double(f64::NAN))],
            "state_times",
        ),
    ]
}

fn hex(x: f64) -> String {
    // One NaN, so builds whose arithmetic makes different NaNs write the same.
    let x = if x.is_nan() { f64::NAN } else { x };
    format!("{:016x}", x.to_bits())
}

fn bytes_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn patch_text(patch: &Patch) -> String {
    match patch {
        Patch::At(at, b) => format!("at:{at}:{}", bytes_hex(b)),
        Patch::Cut(n) => format!("cut:{n}"),
    }
}

/// The instants each type-2 segment is evaluated at: each record boundary,
/// each record's middle, outside on both sides, and seeded ones.
fn chebyshev_instants(state: &mut u64, init: f64, interval: f64, count: usize) -> Vec<f64> {
    let mut out = Vec::new();
    for k in 0..=count {
        out.push(init + k as f64 * interval);
        out.push(init + (k as f64 + 0.5) * interval);
    }
    out.extend([init - interval, init - 1e9, 1e300, -1e300]);
    for _ in 0..20 {
        out.push(uniform(
            state,
            init - interval,
            init + (count + 1) as f64 * interval,
        ));
    }
    out
}

/// The instants the ephemeris is evaluated at: the span's ends and the
/// floats either side, every record boundary of the Moon (the shortest
/// records), seeded ones, and the odd values.
fn ephemeris_instants(state: &mut u64) -> Vec<f64> {
    let mut out = vec![
        SPAN[0],
        SPAN[0].next_down(),
        SPAN[0].next_up(),
        SPAN[1],
        SPAN[1].next_up(),
        SPAN[1].next_down(),
    ];
    for k in 1..24 {
        out.push(INIT + k as f64 * 172_800.0);
    }
    for _ in 0..60 {
        out.push(uniform(state, SPAN[0], SPAN[1]));
    }
    out.extend([0.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY]);
    out
}

/// The ephemeris functions the record holds, by name.
pub const FUNCTIONS: [&str; 8] = [
    "sun",
    "emb",
    "earth",
    "moon",
    "moon_from_earth",
    "euler",
    "pa",
    "me",
];

/// `name` at `tdb`, or `None` where it is refused.
pub fn evaluate(e: &Ephemeris, name: &str, tdb: f64) -> Option<Vec<f64>> {
    fn six(r: Result<Answer<'_, [f64; 6]>, Unanswered>) -> Option<Vec<f64>> {
        r.ok().map(|a| a.value.to_vec())
    }
    fn nine(r: Result<Answer<'_, [f64; 9]>, Unanswered>) -> Option<Vec<f64>> {
        r.ok().map(|a| a.value.to_vec())
    }
    match name {
        "sun" => six(e.sun(tdb)),
        "emb" => six(e.earth_moon_barycenter(tdb)),
        "earth" => six(e.earth(tdb)),
        "moon" => six(e.moon(tdb)),
        "moon_from_earth" => six(e.moon_from_earth(tdb)),
        "euler" => six(e.moon_euler_angles(tdb)),
        "pa" => nine(e.moon_principal_axes(tdb)),
        "me" => nine(e.moon_mean_earth(tdb)),
        _ => None,
    }
}

/// The record as this build writes it.
pub fn write() -> String {
    let fixture = fixture();
    let limits = Limits::default();
    let mut text = String::from(HEADER);
    let mut state = 0x1928_7ec0_4d5e_eda1u64;

    for (k, bytes) in fixture.iter().enumerate() {
        let kind = if k == 0 { "spk" } else { "pck" };
        text.push_str(&format!("daf {k} {kind} {}\n", bytes.len()));
        for (i, chunk) in bytes.chunks(64).enumerate() {
            if chunk.iter().any(|&b| b != 0) {
                text.push_str(&format!("hex {k} {} {}\n", i * 64, bytes_hex(chunk)));
            }
        }
        let Ok(kernel) = Kernel::read(bytes, &limits) else {
            text.push_str(&format!("refused {k}\n"));
            continue;
        };
        let comments = kernel.daf.comments(&limits).unwrap_or_default();
        text.push_str(&format!(
            "comments {k} {}\n",
            bytes_hex(comments.as_bytes())
        ));
        for segment in &kernel.segments {
            match segment {
                Segment::Chebyshev(s) => text.push_str(&format!(
                    "segment {k} {} 2 {} {} {} {} {} {} {} {} {}\n",
                    s.index,
                    s.target,
                    s.center,
                    s.frame,
                    hex(s.start),
                    hex(s.end),
                    hex(s.init),
                    hex(s.interval),
                    s.record_size,
                    s.count
                )),
                Segment::States(s) => {
                    let epochs: Vec<String> = s.epochs.iter().map(|&e| hex(e)).collect();
                    text.push_str(&format!(
                        "states {k} {} {} {} {} {} {} {} {} {} {} {}\n",
                        s.index,
                        s.kind,
                        s.target,
                        s.center,
                        s.frame,
                        hex(s.start),
                        hex(s.end),
                        s.window,
                        if s.method == Method::Lagrange {
                            "lagrange"
                        } else {
                            "hermite"
                        },
                        s.epochs.len(),
                        epochs.join(" ")
                    ));
                }
            }
        }
    }

    for case in cases(&fixture) {
        let bytes = patched(&fixture[case.kernel], &case.patches);
        let got = outcome(&bytes, case.reader);
        let shared = match (case.reader, got) {
            (_, "accepted") => true,
            (Reader::Spk, _) => Kernel::read_spk(&bytes, &limits)
                .err()
                .is_some_and(|r| r.shared_with_2_0()),
            (Reader::Daf, _) => Kernel::read(&bytes, &limits)
                .err()
                .is_some_and(|r| r.shared_with_2_0()),
        };
        let patches: Vec<String> = case.patches.iter().map(patch_text).collect();
        text.push_str(&format!(
            "case {} {} {} {got} {}{}{}\n",
            case.name,
            case.kernel,
            if case.reader == Reader::Spk {
                "spk"
            } else {
                "daf"
            },
            if shared { "shared" } else { "runtime" },
            if patches.is_empty() { "" } else { " " },
            patches.join(" ")
        ));
    }

    for (k, bytes) in fixture.iter().enumerate() {
        let Ok(kernel) = Kernel::read(bytes, &limits) else {
            continue;
        };
        for s in kernel.chebyshev() {
            let records = kernel.records(s);
            for t in chebyshev_instants(&mut state, s.init, s.interval, s.count) {
                let out =
                    super::chebyshev::evaluate(&records, s.record_size, s.init, s.interval, t);
                let out: Vec<String> = out.iter().map(|&x| hex(x)).collect();
                text.push_str(&format!(
                    "cheb {k} {} {} {}\n",
                    s.index,
                    hex(t),
                    out.join(" ")
                ));
            }
        }
    }

    let pa_to_me: Vec<String> = moon_pa_to_me().iter().map(|&x| hex(x)).collect();
    text.push_str(&format!("pa_to_me {}\n", pa_to_me.join(" ")));

    let ephemeris = Ephemeris::from_kernels(
        &fixture[0],
        "record SPK",
        &fixture[1],
        "record PCK",
        &limits,
    );
    if let Ok(e) = ephemeris {
        let instants = ephemeris_instants(&mut state);
        for name in FUNCTIONS {
            for &t in &instants {
                match evaluate(&e, name, t) {
                    Some(out) => {
                        let out: Vec<String> = out.iter().map(|&x| hex(x)).collect();
                        text.push_str(&format!("eph {name} {} {}\n", hex(t), out.join(" ")));
                    }
                    None => text.push_str(&format!("eph {name} {} refused\n", hex(t))),
                }
            }
        }
    } else {
        text.push_str("ephemeris refused\n");
    }
    text
}
