//! A slice: the part of a source a tile and everything below it need, as
//! plain data the host holds and passes back (the design note's "state stays
//! plain data", section 3.3).
//!
//! A slice is cut **loosely**: it holds whole original segments, never a
//! position the tiler made. For each line or ring it keeps
//!
//! - every segment that meets the cut box (the tile's buffered box grown by
//!   its tolerance), with both its ends;
//! - beyond each run of those, in both directions, the **anchors**: each
//!   position more important than every position between it and the run.
//!   Whatever tolerance a tile below uses, the simplified part's segments
//!   that reach its box end at positions the slice holds, so every tile
//!   clips the same simplified part, whichever slice it was cut from;
//! - for each stretch it leaves out, a **gap**: the largest importance in
//!   the stretch (so a tile knows whether the simplified part has positions
//!   there) and, for a ring, the angle the stretch sweeps around the cut
//!   box's center (so a tile can close the ring around its box the same
//!   way, `clip.rs`).
//!
//! A slice comes back from the host, so [`Slice::decode`] checks it as it
//! checks a source's bytes: as untrusted input.

use crate::clip::{clip_segment, recenter, sweep};
use crate::features::{Features, Kind, PartKind};
use crate::scheme::{Rect, Scheme};
use crate::simplify;
use cesium_decoded_tile::{Budget, MAX_ACCESSOR_COUNT, MAX_FEATURES, Refusal};
use std::f64::consts::PI;

/// No gap before a position: the one before it is its neighbor in the
/// source. Also a slice's `floor` when nothing was simplified away.
pub(crate) const NONE: f64 = -1.0;

/// A slice's encoded bytes: 64 MiB, as the source framework's limit on a
/// state or an index the host holds (`MAX_STATE_BYTES`).
pub const MAX_SLICE_BYTES: u64 = 64 << 20;

/// The encoded slice's first four bytes: `CRTS`.
pub const SLICE_MAGIC: u32 = u32::from_le_bytes(*b"CRTS");
/// The slice format's major version; another is refused.
pub const SLICE_VERSION_MAJOR: u16 = 0;
/// The slice format's minor version.
pub const SLICE_VERSION_MINOR: u16 = 1;

const HEADER_BYTES: u64 = 4 + 2 + 2 + 1 + 1 + 2 + 4 * 8 + 8 + 4 * 3;
const FEATURE_BYTES: u64 = 8 + 1 + 4;
const PART_BYTES: u64 = 1 + 8 + 4;
const VERTEX_BYTES: u64 = 3 * 8 + 3 * 8;
/// What a cut needs for a while per position of its longest part, beyond
/// what it keeps: a flag, a kept position's index, and a run's ends.
const SCRATCH_BYTES: u64 = 1 + 8 + 8;

/// What `features` hold in memory, bytes: what a copy of them is charged.
fn features_bytes(f: &Features) -> u64 {
    let (fc, pc, vc) = (
        f.keys.len() as u64,
        f.part_kinds.len() as u64,
        f.positions.len() as u64,
    );
    fc * (8 + 1 + 4) + 4 + pc * (1 + 4) + 4 + vc * 24
}

/// The most positions any one part of `f` has.
pub(crate) fn longest_part(f: &Features) -> u64 {
    f.part_positions
        .windows(2)
        .map(|w| u64::from(w[1].saturating_sub(w[0])))
        .max()
        .unwrap_or(0)
}

/// What a tile and its descendants need of a source.
#[derive(Clone, Debug, PartialEq)]
pub struct Slice {
    pub(crate) scheme: Scheme,
    /// The box it was cut to; `None` for a whole source.
    pub(crate) cut: Option<Rect>,
    /// Positions at or below this importance were left out of every part
    /// (a generalized slice for the levels above an index's); [`NONE`] when
    /// none were.
    pub(crate) floor: f64,
    pub(crate) features: Features,
    /// Per part: a line's whole length, or a ring's whole area, in the plane
    /// (0 for points): what small features are dropped by.
    pub(crate) sizes: Vec<f64>,
    /// Per position: its importance (`simplify.rs`), squared plane units.
    pub(crate) importance: Vec<f64>,
    /// Per position: [`NONE`], or the largest importance in the stretch left
    /// out before it.
    pub(crate) gaps: Vec<f64>,
    /// Per position of a ring after a gap: the angle that stretch sweeps
    /// around the cut box's center, radians; 0 elsewhere.
    pub(crate) sweeps: Vec<f64>,
}

impl Slice {
    /// A whole source, every part's importance computed once. Its features
    /// are checked first ([`Features::check`]), since every column is
    /// public.
    pub fn whole(
        scheme: Scheme,
        features: &Features,
        budget: &mut Budget,
    ) -> Result<Slice, Refusal> {
        features.check()?;
        let n = features.positions.len() as u64;
        let mut importance =
            budget.vec(n, MAX_ACCESSOR_COUNT, "positions past MAX_ACCESSOR_COUNT")?;
        importance.resize(n as usize, f64::INFINITY);
        let mut sizes = budget.vec(
            features.part_kinds.len() as u64,
            MAX_FEATURES,
            "features or parts past MAX_FEATURES",
        )?;
        for (part, kind) in features.part_kinds.iter().enumerate() {
            let range =
                features.part_positions[part] as usize..features.part_positions[part + 1] as usize;
            let points = &features.positions[range.clone()];
            match kind {
                PartKind::Points => sizes.push(0.0),
                PartKind::Line => {
                    simplify::importance(points, false, &mut importance[range])?;
                    sizes.push(simplify::length(points));
                }
                PartKind::Outer | PartKind::Hole => {
                    simplify::importance(points, true, &mut importance[range])?;
                    sizes.push(simplify::signed_area(points).abs());
                }
            }
        }
        budget.charge(features_bytes(features))?;
        Slice::plain(scheme, features.clone(), sizes, importance, budget)
    }

    /// A source taken as it is, with nothing to simplify: every position
    /// kept at every level (an overzoomed tile's ancestor). Its features
    /// are checked first.
    pub(crate) fn unsimplified(
        scheme: Scheme,
        features: &Features,
        budget: &mut Budget,
    ) -> Result<Slice, Refusal> {
        features.check()?;
        let n = features.positions.len() as u64;
        let mut importance =
            budget.vec(n, MAX_ACCESSOR_COUNT, "positions past MAX_ACCESSOR_COUNT")?;
        importance.resize(n as usize, f64::INFINITY);
        let mut sizes = budget.vec(
            features.part_kinds.len() as u64,
            MAX_FEATURES,
            "features or parts past MAX_FEATURES",
        )?;
        sizes.resize(features.part_kinds.len(), f64::INFINITY);
        budget.charge(features_bytes(features))?;
        Slice::plain(scheme, features.clone(), sizes, importance, budget)
    }

    fn plain(
        scheme: Scheme,
        features: Features,
        sizes: Vec<f64>,
        importance: Vec<f64>,
        budget: &mut Budget,
    ) -> Result<Slice, Refusal> {
        let n = features.positions.len() as u64;
        let mut gaps = budget.vec(n, MAX_ACCESSOR_COUNT, "positions past MAX_ACCESSOR_COUNT")?;
        gaps.resize(n as usize, NONE);
        let mut sweeps = budget.vec(n, MAX_ACCESSOR_COUNT, "positions past MAX_ACCESSOR_COUNT")?;
        sweeps.resize(n as usize, 0.0);
        budget.charge(size_of::<Slice>() as u64)?;
        Ok(Slice {
            scheme,
            cut: None,
            floor: NONE,
            features,
            sizes,
            importance,
            gaps,
            sweeps,
        })
    }

    /// Its scheme.
    pub fn scheme(&self) -> Scheme {
        self.scheme
    }

    /// The box it was cut to, or `None` for a whole source.
    pub fn cut_box(&self) -> Option<Rect> {
        self.cut
    }

    /// How many features it holds.
    pub fn feature_count(&self) -> usize {
        self.features.len()
    }

    /// How many positions it holds.
    pub fn position_count(&self) -> usize {
        self.features.positions.len()
    }

    /// Its encoded length in bytes.
    pub fn encoded_len(&self) -> u64 {
        HEADER_BYTES
            + self.features.len() as u64 * FEATURE_BYTES
            + 4
            + self.features.part_kinds.len() as u64 * PART_BYTES
            + 4
            + self.features.positions.len() as u64 * VERTEX_BYTES
    }

    /// What it holds in memory, bytes, and what a job is charged for it:
    /// its columns, which hold the numbers its bytes do, and itself.
    pub(crate) fn held_bytes(&self) -> u64 {
        self.encoded_len() - HEADER_BYTES + size_of::<Slice>() as u64
    }

    fn center(&self) -> [f64; 2] {
        self.cut.map_or([0.0, 0.0], Rect::center)
    }

    /// The angle stretch `i` of a part sweeps around `c`: the source segment
    /// ending at position `i`, or the gap before it, recentered.
    pub(crate) fn piece_sweep(&self, i: usize, c: [f64; 2]) -> f64 {
        let p = &self.features.positions;
        if self.gaps[i] == NONE {
            sweep(p[i - 1], p[i], c)
        } else {
            recenter(self.sweeps[i], p[i - 1], p[i], self.center(), c)
        }
    }

    /// Every part with its positions at or below `floor` left out: what the
    /// levels above an index's need, at tolerances of `sqrt(floor)` or more.
    pub fn generalized(&self, floor: f64, budget: &mut Budget) -> Result<Slice, Refusal> {
        if self.cut.is_some() || self.floor != NONE || !non_negative(floor) {
            return Err(Refusal("only a whole source is generalized"));
        }
        let f = &self.features;
        // Each part's kept indices, for a while.
        budget.charge(longest_part(f) * 8)?;
        let mut out = Builder::new(self.scheme, None, floor, budget)?;
        for feature in 0..f.len() {
            for part in f.parts(feature) {
                let range = f.part_positions[part] as usize..f.part_positions[part + 1] as usize;
                let kind = f.part_kinds[part];
                let kept: Vec<usize> = if kind == PartKind::Points {
                    range.collect()
                } else {
                    range.filter(|&i| self.importance[i] > floor).collect()
                };
                out.part_from(self, part, &kept, |_, _| 0.0, budget)?;
            }
            out.end_feature(f.keys[feature], f.kinds[feature], budget)?;
        }
        Ok(out.finish())
    }

    /// The slice cut to `cut`, which must lie in this slice's own cut box.
    pub fn cut(&self, cut: Rect, budget: &mut Budget) -> Result<Slice, Refusal> {
        if !cut.is_valid() {
            return Err(Refusal("a cut box that isn't finite"));
        }
        if self.floor != NONE {
            return Err(Refusal("a generalized slice isn't cut"));
        }
        if let Some(own) = self.cut
            && !own.holds(cut)
        {
            return Err(Refusal("a cut box past the slice's own"));
        }
        let c = cut.center();
        let f = &self.features;
        // What `keep` needs for a while, for the longest part; then each
        // part's kept positions are counted before they are charged.
        budget.charge(longest_part(f) * SCRATCH_BYTES)?;
        let mut out = Builder::new(self.scheme, Some(cut), NONE, budget)?;
        for feature in 0..f.len() {
            let mut outer_kept = false;
            for part in f.parts(feature) {
                let start = f.part_positions[part] as usize;
                let end = f.part_positions[part + 1] as usize;
                let kind = f.part_kinds[part];
                let kept = match kind {
                    PartKind::Points => (start..end)
                        .filter(|&i| cut.contains(f.positions[i][0], f.positions[i][1]))
                        .collect(),
                    PartKind::Line | PartKind::Outer | PartKind::Hole => {
                        if kind == PartKind::Hole && !outer_kept {
                            continue;
                        }
                        self.keep(start, end, kind.is_ring(), cut)
                    }
                };
                let kept_any = !kept.is_empty();
                if kind == PartKind::Outer {
                    outer_kept = kept_any;
                }
                if kept_any {
                    out.part_from(
                        self,
                        part,
                        &kept,
                        |from, to| (from + 1..=to).map(|i| self.piece_sweep(i, c)).sum(),
                        budget,
                    )?;
                }
            }
            out.end_feature(f.keys[feature], f.kinds[feature], budget)?;
        }
        Ok(out.finish())
    }

    /// Which positions of the line or ring `start..end` the cut keeps; none
    /// when it leaves the part out.
    fn keep(&self, start: usize, end: usize, ring: bool, cut: Rect) -> Vec<usize> {
        let p = &self.features.positions;
        let n = end - start;
        let mut keep = vec![false; n];
        let mut any = false;
        for i in 0..n - 1 {
            let (a, b) = (start + i, start + i + 1);
            if self.gaps[b] == NONE && clip_segment(p[a], p[b], cut).is_some() {
                keep[i] = true;
                keep[i + 1] = true;
                any = true;
            }
        }
        if !any {
            if !ring {
                return Vec::new();
            }
            // A ring that never meets the box still covers it if it turns
            // around it.
            let c = cut.center();
            let turned: f64 = (start + 1..end).map(|i| self.piece_sweep(i, c)).sum();
            if (turned / (2.0 * PI)).round() == 0.0 {
                return Vec::new();
            }
        }
        // The anchors on either side of each run of kept positions.
        let runs = runs(&keep);
        for (r, &(s, t)) in runs.iter().enumerate() {
            let stop = runs.get(r + 1).map_or(n, |next| next.0);
            let mut most = NONE;
            for k in t + 1..stop {
                most = most.max(self.gaps[start + k]);
                let v = self.importance[start + k];
                if v > most {
                    keep[k] = true;
                }
                most = most.max(v);
            }
            let stop = if r == 0 { 0 } else { runs[r - 1].1 + 1 };
            let mut most = NONE;
            for k in (stop..s).rev() {
                most = most.max(self.gaps[start + k + 1]);
                let v = self.importance[start + k];
                if v > most {
                    keep[k] = true;
                }
                most = most.max(v);
            }
        }
        // Positions every tolerance keeps (a part's ends, a ring's first
        // splits) stay too.
        for (k, kept) in keep.iter_mut().enumerate() {
            if self.importance[start + k] == f64::INFINITY {
                *kept = true;
            }
        }
        (0..n).filter(|&k| keep[k]).map(|k| start + k).collect()
    }

    /// The slice as bytes, little-endian (the format is in the crate's
    /// README). Refused past [`MAX_SLICE_BYTES`], as [`Slice::decode`]
    /// refuses it, so a slice the host couldn't hand back is never written.
    pub fn encode(&self) -> Result<Vec<u8>, Refusal> {
        if self.encoded_len() > MAX_SLICE_BYTES {
            return Err(Refusal("a slice past MAX_SLICE_BYTES"));
        }
        let f = &self.features;
        let mut out = Vec::with_capacity(self.encoded_len() as usize);
        out.extend_from_slice(&SLICE_MAGIC.to_le_bytes());
        out.extend_from_slice(&SLICE_VERSION_MAJOR.to_le_bytes());
        out.extend_from_slice(&SLICE_VERSION_MINOR.to_le_bytes());
        out.push(self.scheme as u8);
        out.push(u8::from(self.cut.is_some()));
        out.extend_from_slice(&[0, 0]);
        let cut = self.cut.unwrap_or(Rect {
            min_x: 0.0,
            min_y: 0.0,
            max_x: 0.0,
            max_y: 0.0,
        });
        for v in [cut.min_x, cut.min_y, cut.max_x, cut.max_y, self.floor] {
            out.extend_from_slice(&v.to_le_bytes());
        }
        for v in [f.len(), f.part_kinds.len(), f.positions.len()] {
            out.extend_from_slice(&(v as u32).to_le_bytes());
        }
        for k in &f.keys {
            out.extend_from_slice(&k.to_le_bytes());
        }
        out.extend(f.kinds.iter().map(|k| *k as u8));
        for v in &f.feature_parts {
            out.extend_from_slice(&v.to_le_bytes());
        }
        out.extend(f.part_kinds.iter().map(|k| *k as u8));
        for v in &self.sizes {
            out.extend_from_slice(&v.to_le_bytes());
        }
        for v in &f.part_positions {
            out.extend_from_slice(&v.to_le_bytes());
        }
        for (i, p) in f.positions.iter().enumerate() {
            for v in [
                p[0],
                p[1],
                p[2],
                self.importance[i],
                self.gaps[i],
                self.sweeps[i],
            ] {
                out.extend_from_slice(&v.to_le_bytes());
            }
        }
        debug_assert_eq!(out.len() as u64, self.encoded_len());
        Ok(out)
    }

    /// A slice from its bytes, checked: every count against a named limit
    /// and the bytes left before anything is sized by it, every offset, every
    /// kind, and every number.
    pub fn decode(bytes: &[u8], budget: &mut Budget) -> Result<Slice, Refusal> {
        const SHORT: Refusal = Refusal("a slice's bytes end before what they state");
        const BAD: Refusal = Refusal("a slice that isn't well formed");
        if bytes.len() as u64 > MAX_SLICE_BYTES {
            return Err(Refusal("a slice past MAX_SLICE_BYTES"));
        }
        let mut r = Reader { bytes, at: 0 };
        if r.u32()? != SLICE_MAGIC {
            return Err(Refusal("not a slice (its magic isn't CRTS)"));
        }
        if r.u16()? != SLICE_VERSION_MAJOR {
            return Err(Refusal("a slice of another major version"));
        }
        let _minor = r.u16()?;
        let scheme = Scheme::from_u8(r.u8()?).ok_or(BAD)?;
        let has_cut = match r.u8()? {
            0 => false,
            1 => true,
            _ => return Err(BAD),
        };
        r.take(2)?;
        let cut = Rect {
            min_x: r.f64()?,
            min_y: r.f64()?,
            max_x: r.f64()?,
            max_y: r.f64()?,
        };
        if has_cut && !cut.is_valid() {
            return Err(BAD);
        }
        let floor = r.f64()?;
        if floor != NONE && !(non_negative(floor) && floor.is_finite()) {
            return Err(BAD);
        }
        let features = u64::from(r.u32()?);
        let parts = u64::from(r.u32()?);
        let positions = u64::from(r.u32()?);
        if features > MAX_FEATURES || parts > MAX_FEATURES {
            return Err(Refusal("features or parts past MAX_FEATURES"));
        }
        if positions > MAX_ACCESSOR_COUNT {
            return Err(Refusal("positions past MAX_ACCESSOR_COUNT"));
        }
        let need = features * FEATURE_BYTES + 4 + parts * PART_BYTES + 4 + positions * VERTEX_BYTES;
        if need != r.left() as u64 {
            return Err(SHORT);
        }
        budget.charge(need)?;
        let (fc, pc, vc) = (features as usize, parts as usize, positions as usize);
        let keys = (0..fc).map(|_| r.u64()).collect::<Result<Vec<_>, _>>()?;
        let kinds = (0..fc)
            .map(|_| r.u8().and_then(|k| Kind::from_u8(k).ok_or(BAD)))
            .collect::<Result<Vec<_>, _>>()?;
        let feature_parts = (0..=fc).map(|_| r.u32()).collect::<Result<Vec<_>, _>>()?;
        let part_kinds = (0..pc)
            .map(|_| r.u8().and_then(|k| PartKind::from_u8(k).ok_or(BAD)))
            .collect::<Result<Vec<_>, _>>()?;
        let sizes = (0..pc).map(|_| r.f64()).collect::<Result<Vec<_>, _>>()?;
        let part_positions = (0..=pc).map(|_| r.u32()).collect::<Result<Vec<_>, _>>()?;
        let mut xyz = Vec::with_capacity(vc);
        let mut importance = Vec::with_capacity(vc);
        let mut gaps = Vec::with_capacity(vc);
        let mut sweeps = Vec::with_capacity(vc);
        for _ in 0..vc {
            xyz.push([r.f64()?, r.f64()?, r.f64()?]);
            importance.push(r.f64()?);
            gaps.push(r.f64()?);
            sweeps.push(r.f64()?);
        }
        let features = Features {
            keys,
            kinds,
            feature_parts,
            part_kinds,
            part_positions,
            positions: xyz,
        };
        // Offsets from 0, never back, to the end; kinds that fit; parts long
        // enough; rings closed; positions finite.
        features.check().map_err(|_| BAD)?;
        let (part_kinds, part_positions) = (&features.part_kinds, &features.part_positions);
        for part in 0..pc {
            let range = part_positions[part] as usize..part_positions[part + 1] as usize;
            let kind = part_kinds[part];
            if !non_negative(sizes[part]) {
                return Err(BAD);
            }
            for i in range.clone() {
                let first = i == range.start;
                let gap_ok = gaps[i] == NONE
                    || (!first
                        && kind != PartKind::Points
                        && gaps[i] >= 0.0
                        && gaps[i].is_finite());
                let sweep_ok = sweeps[i].is_finite()
                    && (sweeps[i] == 0.0 || (kind.is_ring() && gaps[i] != NONE));
                if !non_negative(importance[i]) || !gap_ok || !sweep_ok {
                    return Err(BAD);
                }
            }
        }
        // A gap stands for a stretch outside the cut box; a whole source has
        // none, and only a generalized one leaves positions out without one.
        if !has_cut && floor == NONE && gaps.iter().any(|g| *g != NONE) {
            return Err(BAD);
        }
        Ok(Slice {
            scheme,
            cut: has_cut.then_some(cut),
            floor,
            features,
            sizes,
            importance,
            gaps,
            sweeps,
        })
    }
}

/// Whether `x` is 0 or more: false for NaN.
fn non_negative(x: f64) -> bool {
    x >= 0.0
}

/// Maximal runs of `true`, as (first, last) inclusive.
fn runs(keep: &[bool]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < keep.len() {
        if keep[i] {
            let s = i;
            while i + 1 < keep.len() && keep[i + 1] {
                i += 1;
            }
            out.push((s, i));
        }
        i += 1;
    }
    out
}

/// Builds a slice from positions kept of another.
struct Builder {
    slice: Slice,
}

impl Builder {
    /// An empty slice; each part and feature is charged as it is added, so
    /// the slice is charged what it keeps ([`Slice::held_bytes`]).
    fn new(
        scheme: Scheme,
        cut: Option<Rect>,
        floor: f64,
        budget: &mut Budget,
    ) -> Result<Builder, Refusal> {
        // The slice itself, and the two offset columns' first entries.
        budget.charge(size_of::<Slice>() as u64 + 4 + 4)?;
        Ok(Builder {
            slice: Slice {
                scheme,
                cut,
                floor,
                features: Features::new(),
                sizes: Vec::new(),
                importance: Vec::new(),
                gaps: Vec::new(),
                sweeps: Vec::new(),
            },
        })
    }

    /// Adds part `part` of `from`, keeping the positions `kept` (indices
    /// into `from`, in order). A stretch left out between two kept positions
    /// becomes a gap: its largest importance, and for a ring the angle from
    /// `turned(first left out - 1, next kept)`. Charged before anything is
    /// added: the part, and each kept position.
    fn part_from(
        &mut self,
        from: &Slice,
        part: usize,
        kept: &[usize],
        turned: impl Fn(usize, usize) -> f64,
        budget: &mut Budget,
    ) -> Result<(), Refusal> {
        if kept.is_empty() {
            return Ok(());
        }
        budget.charge(PART_BYTES + kept.len() as u64 * VERTEX_BYTES)?;
        let kind = from.features.part_kinds[part];
        let ring = kind.is_ring();
        let s = &mut self.slice;
        let mut previous: Option<usize> = None;
        for &k in kept {
            s.features.positions.push(from.features.positions[k]);
            s.importance.push(from.importance[k]);
            match previous {
                None => {
                    s.gaps.push(NONE);
                    s.sweeps.push(0.0);
                }
                Some(_) if kind == PartKind::Points => {
                    // Points have no stretches between them.
                    s.gaps.push(NONE);
                    s.sweeps.push(0.0);
                }
                Some(p) => {
                    let mut gap = from.gaps[k];
                    for i in p + 1..k {
                        gap = gap.max(from.importance[i]).max(from.gaps[i]);
                    }
                    s.gaps.push(gap);
                    let left_out = k > p + 1 || from.gaps[k] != NONE;
                    s.sweeps.push(if ring && left_out && s.cut.is_some() {
                        turned(p, k)
                    } else {
                        0.0
                    });
                }
            }
            previous = Some(k);
        }
        s.sizes.push(from.sizes[part]);
        s.features.part_kinds.push(kind);
        s.features
            .part_positions
            .push(s.features.positions.len() as u32);
        Ok(())
    }

    fn end_feature(&mut self, key: u64, kind: Kind, budget: &mut Budget) -> Result<(), Refusal> {
        let f = &mut self.slice.features;
        if f.feature_parts.last().map(|&p| p as usize) != Some(f.part_kinds.len()) {
            budget.charge(FEATURE_BYTES)?;
            f.end_feature(key, kind);
        }
        Ok(())
    }

    /// The slice, holding no more than it was charged: each column grew as
    /// it was filled, and is trimmed to what it holds.
    fn finish(mut self) -> Slice {
        let s = &mut self.slice;
        s.features.keys.shrink_to_fit();
        s.features.kinds.shrink_to_fit();
        s.features.feature_parts.shrink_to_fit();
        s.features.part_kinds.shrink_to_fit();
        s.features.part_positions.shrink_to_fit();
        s.features.positions.shrink_to_fit();
        s.sizes.shrink_to_fit();
        s.importance.shrink_to_fit();
        s.gaps.shrink_to_fit();
        s.sweeps.shrink_to_fit();
        self.slice
    }
}

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn left(&self) -> usize {
        self.bytes.len() - self.at
    }

    fn take(&mut self, n: usize) -> Result<&'a [u8], Refusal> {
        if n > self.left() {
            return Err(Refusal("a slice's bytes end before what they state"));
        }
        let out = &self.bytes[self.at..self.at + n];
        self.at += n;
        Ok(out)
    }

    fn array<const N: usize>(&mut self) -> Result<[u8; N], Refusal> {
        let mut out = [0u8; N];
        out.copy_from_slice(self.take(N)?);
        Ok(out)
    }

    fn u8(&mut self) -> Result<u8, Refusal> {
        Ok(self.array::<1>()?[0])
    }

    fn u16(&mut self) -> Result<u16, Refusal> {
        self.array().map(u16::from_le_bytes)
    }

    fn u32(&mut self) -> Result<u32, Refusal> {
        self.array().map(u32::from_le_bytes)
    }

    fn u64(&mut self) -> Result<u64, Refusal> {
        self.array().map(u64::from_le_bytes)
    }

    fn f64(&mut self) -> Result<f64, Refusal> {
        self.array().map(f64::from_le_bytes)
    }
}
