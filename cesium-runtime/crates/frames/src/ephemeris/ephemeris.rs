//! The Sun, the Earth-Moon barycenter, the Earth and the Moon from an SPK
//! such as JPL's DE440, and the Moon's orientation from a binary PCK, ported
//! from `@cesium/frames`' `packages/frames/src/ephemeris/Ephemeris.ts`
//! operation for operation.
//!
//! 2.0 reads its own packs (`cesium-chebyshev-pack/1`); the runtime reads
//! NAIF's kernels themselves, a host's or the default package's SPK and PCK
//! excerpts (CS-1940). Positions are meters and velocities m/s in the ICRF,
//! relative to the solar system barycenter, as `[x, y, z, vx, vy, vz]`.
//! Times are TDB seconds past J2000 (SPICE's ET); `crate::scales` converts
//! from TT.
//!
//! Every answer names the ephemeris it used ([`Answer::ephemeris`]): the
//! label the host bound each kernel with and what the kernel says of
//! itself. An instant outside the kernels' span is refused; nothing is
//! extrapolated.
//!
//! What's stated: positions and orientations are the kernels' own, to the
//! rounding of the Chebyshev sums. The accuracy of DE440 and of the lunar
//! orientation is JPL's to state, not this crate's. 2.0's data tests check
//! the evaluation against SPICE and jplephem at 40 instants: positions within
//! 1 mm and velocities within 10⁻⁶ m/s, angles and matrix entries within
//! 10⁻¹² (`test/data/runtimeEphemeris.test.ts` in Cesium 2.0's repository).

use super::chebyshev;
use super::daf::{Limits, Refusal};
use super::spk::{Chebyshev, Kernel, KernelKind, Segment};
use cesium_math::elementary::{cos, sin};

/// Earth/Moon mass ratio of DE440 (EMRAT, from the kernel's header
/// constants). Only DE440 and DE441 have this value; another ephemeris
/// with another ratio places the Earth and the Moon with this one's error.
#[allow(clippy::excessive_precision)] // As the kernel and 2.0 print it.
pub const EMRAT: f64 = 81.300568221497215;

/// NAIF's ID of the J2000 reference frame, which DE440 takes as the ICRF.
pub const J2000: i32 = 1;
/// NAIF's body-frame class ID of the Moon's principal axes (MOON_PA_DE440).
pub const MOON_PA: i32 = 31008;

/// One kernel an ephemeris was read from.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KernelName {
    /// What the host bound the kernel as: its file name and hash, or the
    /// default package's name.
    pub label: String,
    /// The DAF's internal file name.
    pub internal_name: String,
    /// The kernel's size in bytes.
    pub bytes: usize,
}

/// The ephemeris an answer came from: the planets' SPK and the Moon's
/// orientation PCK.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EphemerisName {
    pub planets: KernelName,
    pub orientation: KernelName,
}

/// A value with the ephemeris it came from.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Answer<'a, T> {
    pub value: T,
    pub ephemeris: &'a EphemerisName,
}

/// Which kernel a problem is in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Which {
    Planets,
    Orientation,
}

/// Why an ephemeris couldn't be made from two kernels.
#[derive(Clone, Debug, PartialEq)]
pub enum EphemerisError {
    /// The kernel was refused by the reader.
    Refused { which: Which, refusal: Refusal },
    /// The planets kernel isn't an SPK, or the orientation kernel a PCK.
    WrongKind { which: Which },
    /// No type-2 segment for this target and center.
    Missing {
        which: Which,
        target: i32,
        center: i32,
    },
    /// A segment for one of the bodies isn't in the J2000 reference frame.
    WrongFrame {
        which: Which,
        segment: usize,
        frame: i32,
    },
    /// The bodies' segments share no span.
    NoCommonSpan,
}

/// Why an instant wasn't answered.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Unanswered {
    /// The instant lies outside the kernels' span, or in a gap between a
    /// body's segments.
    Outside { tdb: f64, span: [f64; 2] },
}

/// One body's segments, its records copied out of the kernel.
#[derive(Clone, Debug)]
struct Body {
    pieces: Vec<Piece>,
}

#[derive(Clone, Debug)]
struct Piece {
    start: f64,
    end: f64,
    init: f64,
    interval: f64,
    record_size: usize,
    records: Vec<f64>,
}

impl Body {
    /// `budget` is the doubles the kernel's bodies may still copy: no more
    /// than the file holds, so summaries that point at the same records
    /// again are refused rather than copied again.
    fn from(
        kernel: &Kernel,
        which: Which,
        target: i32,
        center: i32,
        budget: &mut usize,
    ) -> Result<Body, EphemerisError> {
        let mut pieces = Vec::new();
        for segment in kernel.segments.iter() {
            let Segment::Chebyshev(c) = segment else {
                continue;
            };
            if c.target != target || c.center != center {
                continue;
            }
            if c.frame != J2000 {
                return Err(EphemerisError::WrongFrame {
                    which,
                    segment: c.index,
                    frame: c.frame,
                });
            }
            *budget =
                budget
                    .checked_sub(c.count * c.record_size)
                    .ok_or(EphemerisError::Refused {
                        which,
                        refusal: Refusal::TooMuchData { segment: c.index },
                    })?;
            pieces.push(Piece::from(kernel, c));
        }
        if pieces.is_empty() {
            return Err(EphemerisError::Missing {
                which,
                target,
                center,
            });
        }
        Ok(Body { pieces })
    }

    /// The span from the earliest start to the latest end.
    fn hull(&self) -> [f64; 2] {
        let start = self
            .pieces
            .iter()
            .map(|p| p.start)
            .fold(f64::INFINITY, f64::min);
        let end = self
            .pieces
            .iter()
            .map(|p| p.end)
            .fold(f64::NEG_INFINITY, f64::max);
        [start, end]
    }

    /// The piece that covers `tdb`: of several, the last in the file, as
    /// SPICE takes the last-loaded segment.
    fn at(&self, tdb: f64) -> Option<&Piece> {
        self.pieces
            .iter()
            .rev()
            .find(|p| tdb >= p.start && tdb <= p.end)
    }
}

impl Piece {
    fn from(kernel: &Kernel, c: &Chebyshev) -> Piece {
        Piece {
            start: c.start,
            end: c.end,
            init: c.init,
            interval: c.interval,
            record_size: c.record_size,
            records: kernel.records(c),
        }
    }

    fn evaluate(&self, tdb: f64) -> [f64; 6] {
        chebyshev::evaluate(
            &self.records,
            self.record_size,
            self.init,
            self.interval,
            tdb,
        )
    }
}

/// A passive ("frame") rotation of the axes about x, y or z, row-major, as
/// 2.0's `frameRotation`.
pub fn frame_rotation(axis: u8, angle: f64) -> [f64; 9] {
    let c = cos(angle);
    let s = sin(angle);
    match axis {
        1 => [1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c],
        2 => [c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c],
        _ => [c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0],
    }
}

/// `a * b` for row-major 3×3 matrices, in 2.0's order of operations.
pub fn multiply3(a: &[f64; 9], b: &[f64; 9]) -> [f64; 9] {
    let mut out = [0.0; 9];
    for i in 0..3 {
        for j in 0..3 {
            out[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
        }
    }
    out
}

/// The rotation from the Moon's principal axes (MOON_PA) to its mean Earth
/// and polar axes (MOON_ME), row-major. `moon_de440_250416.tf` defines
/// MOON_ME_DE440_ME421 by the angles (67.8526, 78.6944, 0.2785) arcseconds
/// about axes (3, 2, 1) relative to MOON_PA_DE440, as the inverse of the
/// cited rotation, so PA to ME is `[-a3]1 [-a2]2 [-a1]3`. Ported from 2.0's
/// `MOON_PA_TO_ME`.
pub fn moon_pa_to_me() -> [f64; 9] {
    const ARCSECOND: f64 = core::f64::consts::PI / 648_000.0;
    let [a1, a2, a3] = [67.8526, 78.6944, 0.2785].map(|a: f64| a * ARCSECOND);
    let t = multiply3(&frame_rotation(1, -a3), &frame_rotation(2, -a2));
    multiply3(&t, &frame_rotation(3, -a1))
}

/// The Sun, the Earth-Moon barycenter, the Earth and the Moon, and the
/// Moon's orientation, from an SPK and a binary PCK.
#[derive(Clone, Debug)]
pub struct Ephemeris {
    name: EphemerisName,
    span: [f64; 2],
    sun: Body,
    emb: Body,
    moon: Body,
    principal_axes: Body,
    pa_to_me: [f64; 9],
}

impl Ephemeris {
    /// Read an ephemeris from the planets' SPK (the Sun, 10 relative to 0;
    /// the Earth-Moon barycenter, 3 relative to 0; the Moon, 301 relative to
    /// 3, all type 2 in J2000) and the Moon's orientation PCK (31008, type 2
    /// in J2000). Each label is what the host bound the kernel as, and each
    /// answer carries it. The records the bodies use are copied, so the
    /// bytes can go once this returns.
    pub fn from_kernels(
        planets: &[u8],
        planets_label: &str,
        orientation: &[u8],
        orientation_label: &str,
        limits: &Limits,
    ) -> Result<Ephemeris, EphemerisError> {
        let read = |bytes, which, kind| {
            // The discrete-state segments are checked but not copied: the
            // ephemeris uses only type 2.
            let kernel = Kernel::read_type_2(bytes, limits)
                .map_err(|refusal| EphemerisError::Refused { which, refusal })?;
            if kernel.kind != kind {
                return Err(EphemerisError::WrongKind { which });
            }
            Ok(kernel)
        };
        let p = read(planets, Which::Planets, KernelKind::Spk)?;
        let o = read(orientation, Which::Orientation, KernelKind::Pck)?;
        let name = |kernel: &Kernel, label: &str| KernelName {
            label: label.to_string(),
            internal_name: kernel.daf.internal_name.clone(),
            bytes: kernel.daf.bytes().len(),
        };
        let mut budget = planets.len() / 8;
        let sun = Body::from(&p, Which::Planets, 10, 0, &mut budget)?;
        let emb = Body::from(&p, Which::Planets, 3, 0, &mut budget)?;
        let moon = Body::from(&p, Which::Planets, 301, 3, &mut budget)?;
        let mut budget = orientation.len() / 8;
        let principal_axes = Body::from(&o, Which::Orientation, MOON_PA, 0, &mut budget)?;
        let hulls = [&sun, &emb, &moon, &principal_axes].map(Body::hull);
        let span = [
            hulls.iter().map(|h| h[0]).fold(f64::NEG_INFINITY, f64::max),
            hulls.iter().map(|h| h[1]).fold(f64::INFINITY, f64::min),
        ];
        if span[0].partial_cmp(&span[1]).is_none_or(|o| o.is_gt()) {
            return Err(EphemerisError::NoCommonSpan);
        }
        Ok(Ephemeris {
            name: EphemerisName {
                planets: name(&p, planets_label),
                orientation: name(&o, orientation_label),
            },
            span,
            sun,
            emb,
            moon,
            principal_axes,
            pa_to_me: moon_pa_to_me(),
        })
    }

    /// The ephemeris every answer names.
    pub fn name(&self) -> &EphemerisName {
        &self.name
    }

    /// The span every body covers, TDB seconds past J2000: from the latest
    /// first instant to the earliest last one. A body read from several
    /// segments may have a gap inside it, which is refused too.
    pub fn span(&self) -> [f64; 2] {
        self.span
    }

    /// Whether the instant lies inside [`Ephemeris::span`].
    pub fn contains(&self, tdb: f64) -> bool {
        tdb >= self.span[0] && tdb <= self.span[1]
    }

    fn answer<T>(&self, value: T) -> Answer<'_, T> {
        Answer {
            value,
            ephemeris: &self.name,
        }
    }

    fn outside(&self, tdb: f64) -> Unanswered {
        Unanswered::Outside {
            tdb,
            span: self.span,
        }
    }

    fn evaluate(&self, body: &Body, tdb: f64) -> Result<[f64; 6], Unanswered> {
        if !self.contains(tdb) {
            return Err(self.outside(tdb));
        }
        body.at(tdb)
            .map(|p| p.evaluate(tdb))
            .ok_or_else(|| self.outside(tdb))
    }

    fn meters(&self, body: &Body, tdb: f64) -> Result<Answer<'_, [f64; 6]>, Unanswered> {
        let km = self.evaluate(body, tdb)?;
        Ok(self.answer(km.map(|x| x * 1000.0)))
    }

    /// The Sun's center.
    pub fn sun(&self, tdb: f64) -> Result<Answer<'_, [f64; 6]>, Unanswered> {
        self.meters(&self.sun, tdb)
    }

    /// The Earth-Moon barycenter.
    pub fn earth_moon_barycenter(&self, tdb: f64) -> Result<Answer<'_, [f64; 6]>, Unanswered> {
        self.meters(&self.emb, tdb)
    }

    /// The Earth's center. DE440's 301/3 segment is the Moon relative to the
    /// barycenter, and EMB = (EMRAT × Earth + Moon) / (EMRAT + 1), so
    /// Earth = EMB − (Moon − EMB) / EMRAT.
    pub fn earth(&self, tdb: f64) -> Result<Answer<'_, [f64; 6]>, Unanswered> {
        let emb = self.evaluate(&self.emb, tdb)?;
        let m = self.evaluate(&self.moon, tdb)?;
        Ok(self.answer(core::array::from_fn(|i| (emb[i] - m[i] / EMRAT) * 1000.0)))
    }

    /// The Moon's center.
    pub fn moon(&self, tdb: f64) -> Result<Answer<'_, [f64; 6]>, Unanswered> {
        let emb = self.evaluate(&self.emb, tdb)?;
        let m = self.evaluate(&self.moon, tdb)?;
        Ok(self.answer(core::array::from_fn(|i| (emb[i] + m[i]) * 1000.0)))
    }

    /// The Moon relative to the Earth: (Moon − EMB) × (1 + EMRAT) / EMRAT.
    pub fn moon_from_earth(&self, tdb: f64) -> Result<Answer<'_, [f64; 6]>, Unanswered> {
        let m = self.evaluate(&self.moon, tdb)?;
        let k = (1000.0 * (1.0 + EMRAT)) / EMRAT;
        Ok(self.answer(m.map(|x| x * k)))
    }

    /// The PCK's Euler angles `[phi, theta, psi]` in radians, with their
    /// rates per second in `[3..6]`, as stored: psi isn't wrapped and runs to
    /// thousands of radians.
    pub fn moon_euler_angles(&self, tdb: f64) -> Result<Answer<'_, [f64; 6]>, Unanswered> {
        Ok(self.answer(self.evaluate(&self.principal_axes, tdb)?))
    }

    /// The rotation from the ICRF to the Moon's principal axes
    /// (MOON_PA_DE440), row-major: `pa = M × icrf`, with
    /// `M = [psi]3 [theta]1 [phi]3` (rotations of the axes), as NAIF's PCK
    /// Required Reading defines them.
    pub fn moon_principal_axes(&self, tdb: f64) -> Result<Answer<'_, [f64; 9]>, Unanswered> {
        let e = self.evaluate(&self.principal_axes, tdb)?;
        let t = multiply3(&frame_rotation(1, e[1]), &frame_rotation(3, e[0]));
        Ok(self.answer(multiply3(&frame_rotation(3, e[2]), &t)))
    }

    /// The rotation from the ICRF to the Moon's mean Earth and polar axes:
    /// [`moon_pa_to_me`] × the principal axes.
    pub fn moon_mean_earth(&self, tdb: f64) -> Result<Answer<'_, [f64; 9]>, Unanswered> {
        let pa = self.moon_principal_axes(tdb)?.value;
        Ok(self.answer(multiply3(&self.pa_to_me, &pa)))
    }
}
