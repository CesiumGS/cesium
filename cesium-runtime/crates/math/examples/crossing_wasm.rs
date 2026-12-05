//! A bench tool, never shipped: the WebAssembly side of Cesium 2.0's Lab
//! harness `bench/framesCrossing.html` (`npx @cesium/dyno lab framesCrossing`,
//! CS-1880). It asks what a crossing from a viewer's TypeScript into the
//! runtime's WebAssembly costs, per call and per batch, for the work a
//! reference-frame graph in the runtime would do each tick: place every
//! anchor of a view in its render root.
//!
//! The work is a stand-in, the same in this file and in the harness's
//! TypeScript twin: each anchor is an east-north-up reference frame on WGS84
//! (the math crate's, a port of 2.0's), and placing it at scene `seconds` is
//! one 4×4 product with a rotation about the polar axis by the Earth rotation
//! angle at `seconds` (UT1 taken as UTC; no precession, nutation or polar
//! motion). The rotation is made once per `seconds`, as 2.0's reference
//! frames keep one matrix per instant. What is measured is the crossing, not
//! a model of Earth orientation: CS-1828 ports that.
//!
//! The graph's state lives in the module, as it would in the runtime: the
//! anchors are added once (graph edits, untimed), and a tick passes only the
//! time and how many anchors to place. Answers go to one output column in
//! the module's memory, which the caller reads through a view.
//!
//! Single-threaded by construction (wasm32-unknown-unknown without threads):
//! the state is one `static mut`, reached only through `state()`.

use cesium_math::Ellipsoid;
use cesium_math::elementary as math;
use cesium_math::local_frames::east_north_up_to_fixed;

struct State {
    /// Each anchor's 4×4, column-major, from its reference frame to ITRF.
    anchors: Vec<[f64; 16]>,
    /// The scene time `rotation` was made for (NaN for none yet).
    seconds: f64,
    /// ITRF to the inertial reference frame at `seconds`.
    rotation: [f64; 16],
    /// The output column: 16 values per placed anchor, or 3 per point.
    out: Vec<f64>,
}

static mut STATE: State = State {
    anchors: Vec::new(),
    seconds: f64::NAN,
    rotation: [0.0; 16],
    out: Vec::new(),
};

// `&raw mut` then a dereference is how a `static mut` is reached without a
// reference to it (Rust 2024 refuses `&mut STATE`).
#[allow(clippy::deref_addrof)]
fn state() -> &'static mut State {
    // SAFETY: the module has one thread, and no export holds this reference
    // past its return, so no two live references overlap.
    unsafe { &mut *(&raw mut STATE) }
}

/// Seconds from 1970 to J2000.0 (2000-01-01T12:00:00, taken as UTC).
const J2000_UNIX_SECONDS: f64 = 946_728_000.0;

/// The rotation from ITRF to the inertial reference frame at `seconds`
/// (scene seconds since 1970), about the polar axis by the Earth rotation
/// angle (IERS Conventions 2010, equation 5.15, with UT1 taken as UTC).
fn rotation_at(seconds: f64) -> [f64; 16] {
    let days = (seconds - J2000_UNIX_SECONDS) / 86_400.0;
    let turns = 0.779_057_273_264 + 1.002_737_811_911_354_6 * days;
    let theta = std::f64::consts::TAU * (turns - turns.floor());
    let (s, c) = (math::sin(theta), math::cos(theta));
    [
        c, s, 0.0, 0.0, //
        -s, c, 0.0, 0.0, //
        0.0, 0.0, 1.0, 0.0, //
        0.0, 0.0, 0.0, 1.0,
    ]
}

/// `a · b`, 4×4 column-major, into `out`, as 2.0's `mat4.multiply`.
fn multiply(out: &mut [f64; 16], a: &[f64; 16], b: &[f64; 16]) {
    for col in 0..4 {
        let b0 = b[col * 4];
        let b1 = b[col * 4 + 1];
        let b2 = b[col * 4 + 2];
        let b3 = b[col * 4 + 3];
        for row in 0..4 {
            out[col * 4 + row] = a[row] * b0 + a[4 + row] * b1 + a[8 + row] * b2 + a[12 + row] * b3;
        }
    }
}

fn rotation_for(s: &mut State, seconds: f64) {
    // `!=` is true for NaN, so the first tick makes it.
    if s.seconds != seconds {
        s.rotation = rotation_at(seconds);
        s.seconds = seconds;
    }
}

fn reserve(out: &mut Vec<f64>, values: usize) {
    if out.len() < values {
        out.resize(values, 0.0);
    }
}

/// Does nothing: the floor of a crossing.
#[unsafe(no_mangle)]
pub extern "C" fn crossing_noop() -> u32 {
    0
}

/// Removes every anchor.
#[unsafe(no_mangle)]
pub extern "C" fn crossing_clear() {
    let s = state();
    s.anchors.clear();
    s.seconds = f64::NAN;
}

/// Adds an anchor: the east-north-up reference frame on WGS84 at the
/// Earth-fixed point (x, y, z), in meters. Returns its index.
#[unsafe(no_mangle)]
pub extern "C" fn crossing_add_anchor(x: f64, y: f64, z: f64) -> u32 {
    let s = state();
    s.anchors
        .push(east_north_up_to_fixed([x, y, z], &Ellipsoid::WGS84));
    (s.anchors.len() - 1) as u32
}

/// Makes room for `values` output values and returns where they start. The
/// pointer stays good until a later call makes more room.
#[unsafe(no_mangle)]
pub extern "C" fn crossing_out(values: u32) -> *mut f64 {
    let s = state();
    reserve(&mut s.out, values as usize);
    s.out.as_mut_ptr()
}

/// Places anchor `index` at `seconds`: its 4×4 in the inertial reference
/// frame, into the output column's first 16 values. Returns 0, or 1 for an
/// index past the anchors or an output column under 16 values.
#[unsafe(no_mangle)]
pub extern "C" fn crossing_place_one(index: u32, seconds: f64) -> u32 {
    let s = state();
    let Some(anchor) = s.anchors.get(index as usize).copied() else {
        return 1;
    };
    if s.out.len() < 16 {
        return 1;
    }
    rotation_for(s, seconds);
    let rotation = s.rotation;
    multiply(&mut s.out.as_chunks_mut::<16>().0[0], &rotation, &anchor);
    0
}

/// Places anchors 0 to `count` − 1 at `seconds`, 16 values each, in order,
/// into the output column. Returns 0, or 1 when there are fewer anchors or
/// the output column is too short.
#[unsafe(no_mangle)]
pub extern "C" fn crossing_place_batch(count: u32, seconds: f64) -> u32 {
    let s = state();
    let count = count as usize;
    if count > s.anchors.len() || s.out.len() < count * 16 {
        return 1;
    }
    rotation_for(s, seconds);
    let rotation = s.rotation;
    for (anchor, out) in s.anchors[..count].iter().zip(s.out.as_chunks_mut::<16>().0) {
        multiply(out, &rotation, anchor);
    }
    0
}

/// Carries `count` points, 3 values each in the output column, from anchor
/// `index`'s reference frame into the inertial one at `seconds`, in place.
/// Returns 0, or 1 for an index past the anchors or a column too short.
#[unsafe(no_mangle)]
pub extern "C" fn crossing_points(index: u32, seconds: f64, count: u32) -> u32 {
    let s = state();
    let count = count as usize;
    let Some(anchor) = s.anchors.get(index as usize).copied() else {
        return 1;
    };
    if s.out.len() < count * 3 {
        return 1;
    }
    rotation_for(s, seconds);
    let rotation = s.rotation;
    let mut m = [0.0; 16];
    multiply(&mut m, &rotation, &anchor);
    for p in s.out[..count * 3].as_chunks_mut::<3>().0 {
        let (x, y, z) = (p[0], p[1], p[2]);
        p[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
        p[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        p[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    }
    0
}
