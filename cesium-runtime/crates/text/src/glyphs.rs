use crate::{Error, Face, MAX_TABLE_CURVES, MAX_TABLE_POINTS, greater, less};
use harfrust::GlyphId;
use harfrust::font::glyph::outline::{DrawMemory, DrawOptions, PathSink};

/// The most quadratic pieces one cubic curve becomes.
const MAX_CUBIC_SPLITS: usize = 16;
/// How far a quadratic may stray from the cubic it replaces, in em.
const CUBIC_TOLERANCE: f32 = 1.0 / 4096.0;

/// A font's outlines as the drawing side reads them: one row per glyph, in
/// the font's own glyph order, so a glyph's id is its row.
///
/// Every outline piece is a quadratic Bézier curve of three control points.
/// A line is a quadratic whose middle point is its midpoint; a cubic curve
/// (from a PostScript-outlined font) becomes up to 16 quadratics within 1/4096
/// em. Contours are closed. Lengths are in em, y up, and the origin is the
/// glyph's origin on the baseline.
#[derive(Debug, Clone, PartialEq)]
pub struct GlyphTable {
    /// `glyph_count + 1` entries: glyph `g`'s curves are rows
    /// `curve_offsets[g]..curve_offsets[g + 1]` of `curves`.
    pub curve_offsets: Vec<u32>,
    /// Six numbers per curve: x and y of its start, control and end points.
    pub curves: Vec<f32>,
    /// One per glyph: its horizontal advance, in em, as the font states it
    /// (not shaped).
    pub advances: Vec<f32>,
    /// Four per glyph: the box around its control points, as x min, y min,
    /// x max and y max. All zero for a glyph with no outline.
    pub bounds: Vec<f32>,
}

/// The caps on one glyph-table job's work and output. The job's own are
/// [`MAX_TABLE_CURVES`] and [`MAX_TABLE_POINTS`]; the tests use smaller ones.
#[derive(Debug, Clone, Copy)]
pub(crate) struct TableLimits {
    /// The most curves the table holds.
    pub curves: usize,
    /// The most outline points the job reads, kept or not.
    pub points: usize,
}

/// Which cap a job passed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Over {
    Curves,
    Points,
}

/// Collects a glyph's outline as quadratics, within the job's caps: once one
/// is passed it writes nothing more and says which.
struct Quads<'a> {
    out: &'a mut Vec<f32>,
    inv_em: f32,
    start: (f32, f32),
    at: (f32, f32),
    open: bool,
    bounds: [f32; 4],
    any: bool,
    limits: TableLimits,
    /// The points read so far in the job, this glyph's included.
    points: usize,
    over: Option<Over>,
    /// A point, or a curve made from points, wasn't finite: read-fonts
    /// doesn't clamp what its variable composites compute (f32 matrix
    /// products nested up to 64 levels), so the glyph is undrawable.
    nonfinite: bool,
}

impl Quads<'_> {
    fn point(&mut self, x: f32, y: f32) -> (f32, f32) {
        self.points += 1;
        if self.points > self.limits.points {
            self.over.get_or_insert(Over::Points);
        }
        let p = (x * self.inv_em, y * self.inv_em);
        if !(p.0.is_finite() && p.1.is_finite()) {
            self.nonfinite = true;
        }
        // By comparison, not `f32::min`, so +0 and −0 give one answer.
        if self.any {
            self.bounds[0] = less(self.bounds[0], p.0);
            self.bounds[1] = less(self.bounds[1], p.1);
            self.bounds[2] = greater(self.bounds[2], p.0);
            self.bounds[3] = greater(self.bounds[3], p.1);
        } else {
            self.bounds = [p.0, p.1, p.0, p.1];
            self.any = true;
        }
        p
    }

    fn push(&mut self, a: (f32, f32), b: (f32, f32), c: (f32, f32)) {
        if self.over.is_some() || self.nonfinite {
            return;
        }
        let curve = [a.0, a.1, b.0, b.1, c.0, c.1];
        // Finite points can still make a curve that isn't: a midpoint or a
        // cubic's piece that overflows.
        if !curve.iter().all(|v| v.is_finite()) {
            self.nonfinite = true;
            return;
        }
        if self.out.len() / 6 >= self.limits.curves {
            self.over = Some(Over::Curves);
            return;
        }
        self.out.extend_from_slice(&curve);
    }

    /// Ends a glyph whose curves start at row `before` of the table's
    /// numbers: its bounds, or the job's refusal when a cap was passed. A
    /// glyph that didn't draw, or that had a point or curve that isn't
    /// finite, is undrawable: its curves are dropped and its bounds are
    /// zero, the same as a space.
    fn finish(&mut self, drawn: bool, before: usize) -> Result<[f32; 4], Error> {
        if drawn {
            self.close();
        }
        match self.over {
            Some(Over::Curves) => {
                return Err(Error("the glyph table passes its limit on curves"));
            }
            Some(Over::Points) => {
                return Err(Error(
                    "the glyph table's outlines pass their limit on points",
                ));
            }
            None => {}
        }
        if !drawn || self.nonfinite {
            self.out.truncate(before);
            return Ok([0.0; 4]);
        }
        Ok(if self.any { self.bounds } else { [0.0; 4] })
    }

    fn line(&mut self, to: (f32, f32)) {
        let from = self.at;
        self.push(from, ((from.0 + to.0) * 0.5, (from.1 + to.1) * 0.5), to);
        self.at = to;
    }
}

impl PathSink for Quads<'_> {
    fn move_to(&mut self, x: f32, y: f32) {
        self.close();
        let p = self.point(x, y);
        self.start = p;
        self.at = p;
        self.open = true;
    }

    fn line_to(&mut self, x: f32, y: f32) {
        let p = self.point(x, y);
        self.line(p);
    }

    fn quad_to(&mut self, cx0: f32, cy0: f32, x: f32, y: f32) {
        let c = self.point(cx0, cy0);
        let p = self.point(x, y);
        let from = self.at;
        self.push(from, c, p);
        self.at = p;
    }

    fn curve_to(&mut self, cx0: f32, cy0: f32, cx1: f32, cy1: f32, x: f32, y: f32) {
        let c0 = self.point(cx0, cy0);
        let c1 = self.point(cx1, cy1);
        let p3 = self.point(x, y);
        let p0 = self.at;
        // The distance between the cubic and its best quadratic shrinks as
        // the cube of the number of pieces.
        let dx = p3.0 - 3.0 * c1.0 + 3.0 * c0.0 - p0.0;
        let dy = p3.1 - 3.0 * c1.1 + 3.0 * c0.1 - p0.1;
        let deviation = (dx * dx + dy * dy).sqrt() * (3.0_f32.sqrt() / 36.0);
        let mut pieces = 1;
        while pieces < MAX_CUBIC_SPLITS
            && deviation / ((pieces * pieces * pieces) as f32) > CUBIC_TOLERANCE
        {
            pieces += 1;
        }
        let n = pieces as f32;
        let mut previous = p0;
        for i in 0..pieces {
            let (s0, s1, s2, s3) = cubic_piece(p0, c0, c1, p3, i as f32 / n, (i + 1) as f32 / n);
            // The quadratic that agrees with the piece at both ends and at
            // the middle of its tangents.
            let control = (
                (3.0 * (s1.0 + s2.0) - s0.0 - s3.0) * 0.25,
                (3.0 * (s1.1 + s2.1) - s0.1 - s3.1) * 0.25,
            );
            self.push(previous, control, s3);
            previous = s3;
        }
        self.at = p3;
    }

    fn close(&mut self) {
        if self.open {
            if self.at != self.start {
                let start = self.start;
                self.line(start);
            }
            self.open = false;
        }
    }
}

type P = (f32, f32);

fn lerp(a: P, b: P, t: f32) -> P {
    (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
}

/// The control points of the part of a cubic between `t0` and `t1`, by
/// de Casteljau's construction. The end points are the curve's own when `t`
/// is 0 or 1.
fn cubic_piece(p0: P, p1: P, p2: P, p3: P, t0: f32, t1: f32) -> (P, P, P, P) {
    let split = |p0: P, p1: P, p2: P, p3: P, t: f32| {
        let (a, b, c) = (lerp(p0, p1, t), lerp(p1, p2, t), lerp(p2, p3, t));
        let (d, e) = (lerp(a, b, t), lerp(b, c, t));
        let m = lerp(d, e, t);
        // (the left part, the right part)
        ((p0, a, d, m), (m, e, c, p3))
    };
    let (_, right) = split(p0, p1, p2, p3, t0);
    if t1 >= 1.0 {
        return right;
    }
    // t1 re-expressed on the right part, whose parameter runs t0 to 1.
    let local = (t1 - t0) / (1.0 - t0);
    let (left, _) = split(right.0, right.1, right.2, right.3, local);
    left
}

/// Builds the glyph table of every glyph in `face`.
///
/// A glyph whose outline can't be read (a damaged one) gets no curves, the
/// same as a space.
///
/// # Errors
///
/// When the table would pass [`MAX_TABLE_CURVES`] curves, or the outlines
/// [`MAX_TABLE_POINTS`] points: a hostile font (composites that each point at
/// one glyph of 65,536 points, say) is refused by name, and the job stops at
/// the glyph that passed the cap.
pub fn glyph_table(face: &Face) -> Result<GlyphTable, Error> {
    glyph_table_within(
        face,
        TableLimits {
            curves: MAX_TABLE_CURVES,
            points: MAX_TABLE_POINTS,
        },
    )
}

/// [`glyph_table`] with the caps given.
pub(crate) fn glyph_table_within(face: &Face, limits: TableLimits) -> Result<GlyphTable, Error> {
    let count = face.glyph_count();
    let outlines = face.font.outline_glyphs();
    let metrics = face.font.glyph_metrics();
    let inv_em = 1.0 / f32::from(face.units_per_em());
    let mut table = GlyphTable {
        curve_offsets: Vec::with_capacity(count as usize + 1),
        curves: Vec::new(),
        advances: Vec::with_capacity(count as usize),
        bounds: Vec::with_capacity(count as usize * 4),
    };
    let mut points = 0;
    for glyph in 0..count {
        let id = GlyphId::new(glyph);
        // Under the curve cap, which is far below 2^32, so it fits.
        table.curve_offsets.push((table.curves.len() / 6) as u32);
        table.advances.push(metrics.h_advance(id) * inv_em);
        let mut bounds = [0.0; 4];
        if let Some(outline) = outlines.get(id) {
            let before = table.curves.len();
            let mut quads = Quads {
                out: &mut table.curves,
                inv_em,
                start: (0.0, 0.0),
                at: (0.0, 0.0),
                open: false,
                bounds: [0.0; 4],
                any: false,
                limits,
                points,
                over: None,
                nonfinite: false,
            };
            let drawn = outline
                .draw(&DrawOptions::default(), DrawMemory::Scratch, &mut quads)
                .is_ok();
            bounds = quads.finish(drawn, before)?;
            points = quads.points;
        }
        table.bounds.extend_from_slice(&bounds);
    }
    table.curve_offsets.push((table.curves.len() / 6) as u32);
    Ok(table)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FONT: &[u8] = include_bytes!("../../../wasm/fonts/NotoSans-Latin-Regular.ttf");

    fn sink(out: &mut Vec<f32>, units_per_em: f32) -> Quads<'_> {
        Quads {
            out,
            inv_em: 1.0 / units_per_em,
            start: (0.0, 0.0),
            at: (0.0, 0.0),
            open: false,
            bounds: [0.0; 4],
            any: false,
            limits: TableLimits {
                curves: usize::MAX,
                points: usize::MAX,
            },
            points: 0,
            over: None,
            nonfinite: false,
        }
    }

    fn cubic_at(p: [P; 4], t: f32) -> P {
        let u = 1.0 - t;
        let (a, b, c, d) = (u * u * u, 3.0 * u * u * t, 3.0 * u * t * t, t * t * t);
        (
            a * p[0].0 + b * p[1].0 + c * p[2].0 + d * p[3].0,
            a * p[0].1 + b * p[1].1 + c * p[2].1 + d * p[3].1,
        )
    }

    fn quad_at(q: &[f32], s: f32) -> P {
        let u = 1.0 - s;
        (
            u * u * q[0] + 2.0 * u * s * q[2] + s * s * q[4],
            u * u * q[1] + 2.0 * u * s * q[3] + s * s * q[5],
        )
    }

    /// Draws one closed cubic in a 1000-unit em and checks its quadratics:
    /// they chain end to end, there are at most 16, and each stays within
    /// `bound` em of its part of the cubic, sampled at the same parameter
    /// (which bounds the distance between the curves from above).
    fn check_cubic(p: [P; 4], bound: f32) -> usize {
        let mut out = Vec::new();
        let mut q = sink(&mut out, 1000.0);
        q.move_to(p[0].0, p[0].1);
        q.curve_to(p[1].0, p[1].1, p[2].0, p[2].1, p[3].0, p[3].1);
        q.close();
        // As the sink scales: by the reciprocal of the em.
        let em = |a: P| (a.0 * (1.0 / 1000.0), a.1 * (1.0 / 1000.0));
        let pe = [em(p[0]), em(p[1]), em(p[2]), em(p[3])];
        // The closing line, when the cubic doesn't end where it began.
        let closing = usize::from(p[3] != p[0]);
        let pieces = out.len() / 6 - closing;
        assert!((1..=MAX_CUBIC_SPLITS).contains(&pieces), "{pieces}");
        let mut previous = pe[0];
        for i in 0..pieces {
            let c = &out[i * 6..i * 6 + 6];
            assert_eq!(
                (c[0], c[1]),
                previous,
                "piece {i} starts where the last ended"
            );
            previous = (c[4], c[5]);
            for k in 0..=32 {
                let s = k as f32 / 32.0;
                let t = (i as f32 + s) / pieces as f32;
                let (a, b) = (quad_at(c, s), cubic_at(pe, t));
                let d = ((a.0 - b.0) * (a.0 - b.0) + (a.1 - b.1) * (a.1 - b.1)).sqrt();
                assert!(d <= bound, "piece {i} at {s}: {d} em");
            }
        }
        assert_eq!(previous, pe[3], "the last piece ends at the cubic's end");
        pieces
    }

    #[test]
    fn a_cubic_becomes_quadratics_within_1_4096_em() {
        // A wide arch, an S, and a loop-like curve: each needs several pieces.
        // The bound allows float32 rounding on top of the tolerance.
        let slack = 1e-6;
        let arch = check_cubic(
            [(0.0, 0.0), (0.0, 900.0), (900.0, 900.0), (900.0, 0.0)],
            CUBIC_TOLERANCE + slack,
        );
        assert!(arch > 1, "{arch}");
        let s = check_cubic(
            [(0.0, 0.0), (800.0, 0.0), (-100.0, 700.0), (700.0, 700.0)],
            CUBIC_TOLERANCE + slack,
        );
        assert!(s > 1, "{s}");
        // A cubic that is already a quadratic (its control points at 1/3 and
        // 2/3 of one quadratic's) is one piece, exactly.
        assert_eq!(
            check_cubic(
                [(0.0, 0.0), (200.0, 400.0), (400.0, 400.0), (600.0, 0.0)],
                slack
            ),
            1
        );
    }

    #[test]
    fn a_cubic_too_wild_for_16_pieces_stops_at_16() {
        // About 100 em across: 16 pieces can't meet 1/4096 em. The count is
        // capped; the error is what it is (the font is far past any real one).
        let mut out = Vec::new();
        let mut q = sink(&mut out, 1000.0);
        q.move_to(0.0, 0.0);
        q.curve_to(0.0, 100_000.0, 100_000.0, 100_000.0, 100_000.0, 0.0);
        q.close();
        assert_eq!(out.len() / 6, MAX_CUBIC_SPLITS + 1);
    }

    #[test]
    fn a_point_that_isnt_finite_makes_the_glyph_undrawable() {
        for bad in [f32::INFINITY, f32::NEG_INFINITY, f32::NAN] {
            let mut out = vec![1.0; 6];
            let mut q = sink(&mut out, 1000.0);
            q.move_to(0.0, 0.0);
            q.line_to(500.0, 0.0);
            q.line_to(bad, 500.0);
            q.line_to(0.0, 500.0);
            // The curves before the bad point are dropped too, and the
            // table's earlier rows are kept.
            assert_eq!(q.finish(true, 6), Ok([0.0; 4]), "{bad}");
            assert_eq!(out, vec![1.0; 6], "{bad}");
        }
        // Finite points whose curve overflows: the closing line's midpoint.
        let mut out = Vec::new();
        let mut q = sink(&mut out, 1.0);
        q.move_to(f32::MAX, 0.0);
        q.line_to(f32::MAX, f32::MAX);
        assert_eq!(q.finish(true, 0), Ok([0.0; 4]));
        assert!(out.is_empty());
        // A finite glyph is unchanged.
        let mut out = Vec::new();
        let mut q = sink(&mut out, 1000.0);
        q.move_to(0.0, 0.0);
        q.line_to(500.0, 0.0);
        q.line_to(0.0, 500.0);
        assert_eq!(q.finish(true, 0), Ok([0.0, 0.0, 0.5, 0.5]));
        assert_eq!(out.len(), 3 * 6);
    }

    #[test]
    fn bounds_keep_the_first_zero_of_either_sign() {
        let mut out = Vec::new();
        let mut q = sink(&mut out, 1000.0);
        q.move_to(0.0, 0.0);
        q.line_to(-0.0, -0.0);
        q.line_to(500.0, 500.0);
        let bounds = q.finish(true, 0).unwrap();
        assert!(bounds[0].is_sign_positive() && bounds[1].is_sign_positive());
        let mut out = Vec::new();
        let mut q = sink(&mut out, 1000.0);
        q.move_to(-0.0, -0.0);
        q.line_to(0.0, 0.0);
        q.line_to(500.0, 500.0);
        let bounds = q.finish(true, 0).unwrap();
        assert!(bounds[0].is_sign_negative() && bounds[1].is_sign_negative());
    }

    #[test]
    fn the_caps_refuse_by_name_at_any_size() {
        let face = Face::new(FONT).unwrap();
        let full = glyph_table(&face).unwrap();
        let curves = full.curves.len() / 6;
        // Exactly enough is fine; one fewer is refused.
        let at = |curves, points| glyph_table_within(&face, TableLimits { curves, points });
        assert_eq!(at(curves, usize::MAX).unwrap(), full);
        assert_eq!(
            at(curves - 1, usize::MAX),
            Err(Error("the glyph table passes its limit on curves"))
        );
        assert_eq!(
            at(usize::MAX, 100),
            Err(Error(
                "the glyph table's outlines pass their limit on points"
            ))
        );
    }
}
