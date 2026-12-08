use crate::simplify::{Pt, hypot, simplify};
use crate::{Error, Face, MAX_GLYPHS, MAX_LABEL_BYTES, MAX_LABELS, greater, less};
use harfrust::{Buffer, ShapeOptions, ShaperFont, shape};

/// The most candidate positions a label has: the stride of `candidates`.
pub const MAX_CANDIDATES: usize = 8;
/// The most vertices of a line a label carries: the stride of `window`.
pub const MAX_WINDOW: usize = 16;

/// Bits of a label's `flags`.
pub mod flags {
    /// The label has a window of its line (`window_count` is 2 or more).
    pub const WINDOW: u32 = 1;
    /// The window's simplification strays further from the line than half a
    /// pixel (the 16-vertex cap bit), or the line was thinned before it was
    /// simplified.
    pub const WINDOW_COARSE: u32 = 2;
    /// The text shaped to no glyphs.
    pub const EMPTY: u32 = 4;
    /// The line is shorter than the label at its largest size: the window is
    /// all of it.
    pub const LINE_SHORT: u32 = 8;
    /// A line label whose line has fewer than two distinct vertices: it has
    /// no window.
    pub const BAD_LINE: u32 = 16;
}

/// How a label sits against its anchor.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Placement {
    /// At a point: eight candidates around it, right first.
    Point = 0,
    /// At a point, centered on it: one candidate.
    Center = 1,
    /// Along a line: one candidate, centered on the anchor, and a window of
    /// the line.
    Line = 2,
}

impl Placement {
    fn from_code(code: u32) -> Result<Self, Error> {
        match code {
            0 => Ok(Self::Point),
            1 => Ok(Self::Center),
            2 => Ok(Self::Line),
            _ => Err(Error("a placement code is not 0, 1 or 2")),
        }
    }
}

/// The labels one job places: columns, one row per label unless said.
pub struct Labels<'a> {
    /// All the labels' text, UTF-8, back to back.
    pub text: &'a [u8],
    /// `n + 1` byte offsets into `text`; label `i` is `text_offsets[i]..text_offsets[i + 1]`.
    pub text_offsets: &'a [u32],
    /// Three per label: its anchor's x, y and z, passed through untouched.
    pub anchors: &'a [f64],
    /// Each label's feature key, passed through untouched.
    pub feature_keys: &'a [u32],
    /// Each label's size in pixels.
    pub sizes: &'a [f32],
    /// The largest size in pixels each label may show at: the window of a
    /// line label covers its extent at this size.
    pub max_sizes: &'a [f32],
    /// Each label's `Placement` code.
    pub placements: &'a [u32],
    /// `n + 1` offsets, in vertices, into `line`: label `i`'s line is
    /// vertices `line_offsets[i]..line_offsets[i + 1]`. An empty range for a
    /// label that isn't along a line.
    pub line_offsets: &'a [u32],
    /// Two per vertex: x and y, in the line's own units.
    pub line: &'a [f64],
    /// Each line label's anchor, as a distance in the line's units from its
    /// first vertex.
    pub anchor_distances: &'a [f64],
    /// The line's units in one pixel at the tile's level; half of it is the
    /// tolerance the window is simplified to.
    pub units_per_pixel: f64,
    /// The space, in em, between a point label and its anchor.
    pub padding: f32,
}

/// What a label job writes: columns, with the same rows as its input
/// (`glyph_*` have a row per glyph instead).
#[derive(Debug, Clone, PartialEq, Default)]
pub struct LabelRows {
    /// `n + 1` offsets: label `i`'s glyphs are rows `glyph_offsets[i]..glyph_offsets[i + 1]`.
    pub glyph_offsets: Vec<u32>,
    /// Per glyph: its glyph's row in the glyph table.
    pub glyph_id: Vec<u32>,
    /// Two per glyph: its x and y offset from the run's origin, in em.
    pub glyph_offset: Vec<f32>,
    /// Per glyph: its advance, in em.
    pub glyph_advance: Vec<f32>,
    /// Three per label: the run's width, and the line's ascent and descent
    /// above and below the baseline, in em at size 1.
    pub extent: Vec<f32>,
    /// Per label: how many of its `MAX_CANDIDATES` slots are used.
    pub candidate_count: Vec<u32>,
    /// `MAX_CANDIDATES` pairs per label: the run's origin (its left end on
    /// the baseline) relative to the anchor, in em at size 1, most preferred
    /// first. Unused slots are zero.
    pub candidates: Vec<f32>,
    /// Per label: `flags`.
    pub flags: Vec<u32>,
    /// Per label: how many of its `MAX_WINDOW` vertices are used.
    pub window_count: Vec<u32>,
    /// `MAX_WINDOW` pairs per label: the window's vertices, x then y, in the
    /// line's units, relative to the anchor on the line. The unused slots repeat the last vertex.
    pub window: Vec<f32>,
    /// Per label: the distance along the window from its first vertex to the
    /// anchor's nearest point on it, in the line's units.
    pub window_anchor_distance: Vec<f32>,
    /// Per label: how far the window may stray from the line, in the line's
    /// units.
    pub window_error: Vec<f32>,
}

fn check_finite(values: &[f64], what: &'static str) -> Result<(), Error> {
    if values.iter().all(|v| v.is_finite()) {
        Ok(())
    } else {
        Err(Error(what))
    }
}

fn offsets_ok(offsets: &[u32], n: usize, len: usize, what: &'static str) -> Result<(), Error> {
    let fine = offsets.len() == n + 1
        && offsets[0] == 0
        && offsets[n] as usize == len
        && offsets.windows(2).all(|w| w[0] <= w[1]);
    if fine { Ok(()) } else { Err(Error(what)) }
}

/// Shapes every label's text and writes its candidates and window.
///
/// # Errors
///
/// Names the column that is the wrong length, out of order, not UTF-8,
/// not finite, or over a limit ([`MAX_LABELS`], [`MAX_LABEL_BYTES`],
/// [`MAX_GLYPHS`]), or the code that isn't a placement; and a line label
/// whose inputs are finite but extreme enough that its reach, its line's
/// length or its window in float32 isn't.
pub fn place_labels(face: &Face, labels: &Labels<'_>) -> Result<LabelRows, Error> {
    let n = labels.feature_keys.len();
    if n > MAX_LABELS {
        return Err(Error("too many labels"));
    }
    if labels.anchors.len() != 3 * n
        || labels.sizes.len() != n
        || labels.max_sizes.len() != n
        || labels.placements.len() != n
        || labels.anchor_distances.len() != n
    {
        return Err(Error("a label column's length isn't the label count"));
    }
    offsets_ok(
        labels.text_offsets,
        n,
        labels.text.len(),
        "the text offsets don't fit the text",
    )?;
    let vertices = labels.line.len() / 2;
    if !labels.line.len().is_multiple_of(2) {
        return Err(Error("the line column isn't pairs"));
    }
    offsets_ok(
        labels.line_offsets,
        n,
        vertices,
        "the line offsets don't fit the line",
    )?;
    check_finite(labels.anchors, "an anchor isn't finite")?;
    check_finite(labels.line, "a line vertex isn't finite")?;
    check_finite(labels.anchor_distances, "an anchor distance isn't finite")?;
    if !(labels.units_per_pixel.is_finite() && labels.units_per_pixel > 0.0) {
        return Err(Error("units per pixel isn't a positive number"));
    }
    if !(labels.padding.is_finite() && labels.padding >= 0.0) {
        return Err(Error("the padding isn't a non-negative number"));
    }
    if !labels
        .sizes
        .iter()
        .chain(labels.max_sizes)
        .all(|s| s.is_finite() && *s >= 0.0)
    {
        return Err(Error("a size isn't a non-negative number"));
    }

    let upem = f32::from(face.units_per_em());
    let shaper = ShaperFont::new(&face.font).with_scale(i32::from(face.units_per_em()));
    let mut buffer = Buffer::new();
    let mut rows = LabelRows {
        glyph_offsets: Vec::with_capacity(n + 1),
        extent: Vec::with_capacity(3 * n),
        candidate_count: Vec::with_capacity(n),
        candidates: vec![0.0; MAX_CANDIDATES * 2 * n],
        flags: Vec::with_capacity(n),
        window_count: Vec::with_capacity(n),
        window: vec![0.0; MAX_WINDOW * 2 * n],
        window_anchor_distance: Vec::with_capacity(n),
        window_error: Vec::with_capacity(n),
        ..LabelRows::default()
    };
    rows.glyph_offsets.push(0);
    let (ascent, descent) = (face.ascent(), face.descent());
    for i in 0..n {
        let placement = Placement::from_code(labels.placements[i])?;
        let bytes =
            &labels.text[labels.text_offsets[i] as usize..labels.text_offsets[i + 1] as usize];
        if bytes.len() > MAX_LABEL_BYTES {
            return Err(Error("a label's text is over the byte limit"));
        }
        let text = std::str::from_utf8(bytes).map_err(|_| Error("a label's text isn't UTF-8"))?;

        // Shape: positions come back in font units (the scale is the em).
        buffer.clear();
        buffer.push_str(text);
        buffer.guess_segment_properties();
        let mut label_flags = 0;
        let mut width = 0.0_f32;
        if shape(&shaper, &mut buffer, ShapeOptions::new()).is_err() {
            buffer.clear();
        }
        let (infos, positions) = (buffer.glyph_infos(), buffer.glyph_positions());
        if infos.is_empty() || positions.len() != infos.len() {
            label_flags |= flags::EMPTY;
        } else {
            if rows.glyph_id.len() + infos.len() > MAX_GLYPHS {
                return Err(Error("too many glyphs"));
            }
            let mut pen = (0.0_f32, 0.0_f32);
            for (info, pos) in infos.iter().zip(positions) {
                rows.glyph_id.push(info.glyph_id);
                rows.glyph_offset.push((pen.0 + pos.x_offset as f32) / upem);
                rows.glyph_offset.push((pen.1 + pos.y_offset as f32) / upem);
                rows.glyph_advance.push(pos.x_advance as f32 / upem);
                pen.0 += pos.x_advance as f32;
                pen.1 += pos.y_advance as f32;
            }
            width = pen.0 / upem;
        }
        rows.glyph_offsets.push(rows.glyph_id.len() as u32);
        rows.extent.extend_from_slice(&[width, ascent, descent]);

        // Candidates: where the run's origin goes, so its box sits where the
        // name says. The box spans the line's ascent above and descent below
        // the baseline.
        let pad = labels.padding;
        let mid = -(ascent - descent) * 0.5; // origin.y that centers the box on the anchor
        let slots: &[(f32, f32)] = &match placement {
            Placement::Point => [
                (pad, mid),                    // right
                (-pad - width, mid),           // left
                (-width * 0.5, pad + descent), // above
                (-width * 0.5, -pad - ascent), // below
                (pad, pad + descent),          // above and right
                (-pad - width, pad + descent), // above and left
                (pad, -pad - ascent),          // below and right
                (-pad - width, -pad - ascent), // below and left
            ],
            Placement::Center | Placement::Line => {
                let c = (-width * 0.5, mid);
                [c, c, c, c, c, c, c, c]
            }
        };
        let count = if placement == Placement::Point {
            MAX_CANDIDATES
        } else {
            1
        };
        for (k, (x, y)) in slots.iter().take(count).enumerate() {
            rows.candidates[(i * MAX_CANDIDATES + k) * 2] = *x;
            rows.candidates[(i * MAX_CANDIDATES + k) * 2 + 1] = *y;
        }
        rows.candidate_count.push(count as u32);

        // The window, for a line label.
        let (mut wcount, mut wanchor, mut werror) = (0_u32, 0.0_f32, 0.0_f32);
        if placement == Placement::Line {
            let line_pts: Vec<Pt> = (labels.line_offsets[i] as usize
                ..labels.line_offsets[i + 1] as usize)
                .map(|v| (labels.line[2 * v], labels.line[2 * v + 1]))
                .collect();
            let reach = f64::from(width) * f64::from(labels.max_sizes[i]) * labels.units_per_pixel;
            if !reach.is_finite() {
                return Err(Error("a line label's reach isn't finite"));
            }
            match window(
                &line_pts,
                labels.anchor_distances[i],
                reach,
                labels.units_per_pixel * 0.5,
            )? {
                Some(w) => {
                    label_flags |= flags::WINDOW;
                    if w.coarse {
                        label_flags |= flags::WINDOW_COARSE;
                    }
                    if w.short {
                        label_flags |= flags::LINE_SHORT;
                    }
                    wcount = w.points.len() as u32;
                    for k in 0..MAX_WINDOW {
                        let p = w.points[k.min(w.points.len() - 1)];
                        rows.window[(i * MAX_WINDOW + k) * 2] = (p.0 - w.anchor.0) as f32;
                        rows.window[(i * MAX_WINDOW + k) * 2 + 1] = (p.1 - w.anchor.1) as f32;
                    }
                    wanchor = w.anchor_distance as f32;
                    werror = w.error as f32;
                    // Finite in f64 can still be past float32's range.
                    let written = &rows.window[i * MAX_WINDOW * 2..(i + 1) * MAX_WINDOW * 2];
                    if !(written.iter().all(|v| v.is_finite())
                        && wanchor.is_finite()
                        && werror.is_finite())
                    {
                        return Err(Error("a line label's window doesn't fit float32"));
                    }
                }
                None => label_flags |= flags::BAD_LINE,
            }
        }
        rows.flags.push(label_flags);
        rows.window_count.push(wcount);
        rows.window_anchor_distance.push(wanchor);
        rows.window_error.push(werror);
    }
    Ok(rows)
}

/// A label's window of its line.
struct Window {
    points: Vec<Pt>,
    anchor: Pt,
    anchor_distance: f64,
    error: f64,
    coarse: bool,
    short: bool,
}

/// The point at distance `d` along `line`, whose cumulative distances are `cum`.
fn point_at(line: &[Pt], cum: &[f64], d: f64) -> Pt {
    let d = d.clamp(0.0, *cum.last().unwrap());
    let k = cum.partition_point(|&c| c <= d).clamp(1, line.len() - 1);
    let span = cum[k] - cum[k - 1];
    let t = if span > 0.0 {
        (d - cum[k - 1]) / span
    } else {
        0.0
    };
    (
        line[k - 1].0 + (line[k].0 - line[k - 1].0) * t,
        line[k - 1].1 + (line[k].1 - line[k - 1].1) * t,
    )
}

/// The part of `line` within `reach / 2` of distance `at`, simplified to
/// `tolerance` and at most `MAX_WINDOW` vertices; `None` when the line has
/// no length.
///
/// # Errors
///
/// When the line's length, or its square, isn't finite: past that, the
/// distances the window is made of would be infinite or NaN.
fn window(line: &[Pt], at: f64, reach: f64, tolerance: f64) -> Result<Option<Window>, Error> {
    if line.len() < 2 {
        return Ok(None);
    }
    let mut cum = Vec::with_capacity(line.len());
    cum.push(0.0_f64);
    for pair in line.windows(2) {
        let step = hypot(pair[1].0 - pair[0].0, pair[1].1 - pair[0].1);
        cum.push(cum[cum.len() - 1] + step);
    }
    let total = cum[cum.len() - 1];
    if !(total * total).is_finite() {
        return Err(Error("a line label's line is too long to measure"));
    }
    // Finite (above), and a sum of lengths: zero is the only length left.
    if total <= 0.0 {
        return Ok(None);
    }
    let at = at.clamp(0.0, total);
    let anchor = point_at(line, &cum, at);
    let (d0, d1) = (
        greater(0.0, at - reach * 0.5),
        less(total, at + reach * 0.5),
    );
    let mut pts = vec![point_at(line, &cum, d0)];
    for (v, &c) in line.iter().zip(&cum) {
        if c > d0 && c < d1 {
            pts.push(*v);
        }
    }
    pts.push(point_at(line, &cum, d1));
    pts.dedup();
    if pts.len() < 2 {
        // The label's reach is a point: keep a sliver of the line there.
        let k = cum.partition_point(|&c| c <= at).clamp(1, line.len() - 1);
        pts = vec![line[k - 1], line[k]];
    }
    let s = simplify(&pts, tolerance, MAX_WINDOW);
    // Where the anchor falls along the simplified window: its nearest point.
    let (mut best, mut best_d, mut along) = (f64::INFINITY, 0.0, 0.0);
    let mut run = 0.0;
    for pair in s.points.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        let len = (dx * dx + dy * dy).sqrt();
        let t = if len > 0.0 {
            (((anchor.0 - a.0) * dx + (anchor.1 - a.1) * dy) / (len * len)).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let q = (a.0 + dx * t, a.1 + dy * t);
        let dist = hypot(anchor.0 - q.0, anchor.1 - q.1);
        if dist < best {
            (best, best_d) = (dist, run + t * len);
        }
        run += len;
        along = best_d;
    }
    Ok(Some(Window {
        points: s.points,
        anchor,
        anchor_distance: along,
        error: s.error,
        coarse: s.thinned || s.error > tolerance,
        short: reach > total,
    }))
}
