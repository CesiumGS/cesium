//! `generate`: makes items from elements (the catalog's section 1.5):
//! a symbol at each point, items every so many meters along a line, or one
//! at a line's middle (a label's anchor). Cluster anchors are `aggregate`'s.
//!
//! An item is a billboard or decal record with its anchor, set, feature row
//! and heading written and every other field zero; `emit` completes it.
//!
//! Three passes, as a kernel runs them: each element counts its items (at
//! most `MAX_ITEMS_PER_ELEMENT`, the rest counted dropped); an exclusive
//! prefix sum over the counts gives each element's first slot; each element
//! writes its items there, and what lands past the capacity is counted
//! dropped. So items are in element order, then in order along the line,
//! on every executor. A line's items are written in one walk along it.
//!
//! An item exactly on a vertex lies on the segment before the vertex, and
//! takes that segment's heading; an item at 0 m lies on the first segment of
//! nonzero length. A segment of zero length is stepped over. A heading is in
//! (−π, π]: a segment due south has heading π, and a vertical one, with no
//! east or north component, heading 0.
//!
//! Pass 1 is `count_items`, and passes 2 and 3 are `write_items`, so a
//! kernel's passes can be checked one at a time.

use std::f64::consts::{FRAC_PI_2, PI};

use cesium_math::elementary::atan2;

use super::{Elements, StageError, exclusive_scan, refuse};
use crate::inputs::{SetFrame, dot, narrow, widen};
use crate::records::{Billboard, Decal, ShapeBuffer, ShapeKind};

/// The most items one element makes. More are counted dropped.
pub const MAX_ITEMS_PER_ELEMENT: usize = 64;
/// The most vertices a line has. A longer line is refused, naming it; the
/// session splits such lines before they reach a stage.
pub const MAX_LINE_VERTICES: usize = 1024;

/// Which items each element makes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Generator {
    /// One item at each point.
    AtPoint,
    /// Items along each line, at `start`, `start + spacing`, … meters from
    /// its first vertex, through its end.
    AlongLine { spacing: f64, start: f64 },
    /// One item halfway along each line, by length.
    LineMiddle,
}

/// What `generate` makes, and where.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GenerateParams {
    pub generator: Generator,
    pub kind: ShapeKind,
    /// Records the output holds.
    pub capacity: u32,
    /// The set's id, written in each record.
    pub set: u32,
}

/// What pass 1 says of one element: the items it writes (at most
/// `MAX_ITEMS_PER_ELEMENT`) and the ones beyond, which are counted dropped.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ElementCount {
    pub written: u32,
    pub beyond: u32,
}

/// The items `params` makes from `elements`: `count_items`, then
/// `write_items`. Headings are measured in `frame`, clockwise from north,
/// along the segment an item lies on; an item at a point has heading 0.
///
/// Refused, naming it: points for a line generator or lines for a point
/// generator, a spacing that isn't positive and finite or a start that isn't
/// finite and at least zero, a line of more than `MAX_LINE_VERTICES`
/// vertices, and elements that don't fit together or that `Elements::check`
/// refuses (more than `MAX_ELEMENTS`, a position that isn't finite).
pub fn generate(
    params: &GenerateParams,
    elements: Elements,
    frame: &SetFrame,
) -> Result<ShapeBuffer, StageError> {
    let counts = count_items(params, elements)?;
    write_items(params, elements, frame, &counts)
}

/// Pass 1: each element's count. Refused as `generate` refuses.
pub fn count_items(
    params: &GenerateParams,
    elements: Elements,
) -> Result<Vec<ElementCount>, StageError> {
    check(params, elements)?;
    let mut counts = Vec::with_capacity(elements.len());
    for e in 0..elements.len() {
        let (written, beyond) = count_invocation(params.generator, elements, e);
        counts.push(ElementCount { written, beyond });
    }
    Ok(counts)
}

/// Passes 2 and 3, from pass 1's `counts`: an exclusive prefix sum over the
/// written counts gives each element's first slot, and each element writes
/// its items there; what lands past the capacity is counted dropped, with
/// every element's `beyond`. Given a count past what a line holds, as
/// another executor's pass 1 can give by rounding, the items past the line's
/// end sit at its end with its last nonzero segment's heading.
///
/// Refused, naming it: what `generate` refuses, counts of another length
/// than the elements, a count past `MAX_ITEMS_PER_ELEMENT`, more than one
/// item at a point or a line's middle, and items on a line of no vertices.
pub fn write_items(
    params: &GenerateParams,
    elements: Elements,
    frame: &SetFrame,
    counts: &[ElementCount],
) -> Result<ShapeBuffer, StageError> {
    check(params, elements)?;
    let n = elements.len();
    if counts.len() != n {
        return refuse(format!("{} counts for {n} elements", counts.len()));
    }
    let most = match params.generator {
        Generator::AlongLine { .. } => MAX_ITEMS_PER_ELEMENT as u32,
        Generator::AtPoint | Generator::LineMiddle => 1,
    };
    for (e, c) in counts.iter().enumerate() {
        if c.written > most {
            return refuse(format!(
                "element {e} writes {} items, past the {most} it can",
                c.written
            ));
        }
        if let Elements::Lines { starts, .. } = elements
            && c.written > 0
            && starts[e] == starts[e + 1]
        {
            return refuse(format!(
                "line {e} has no vertices but writes {} items",
                c.written
            ));
        }
    }
    let mut dropped: u64 = counts.iter().map(|c| c.beyond as u64).sum();
    // Pass 2: where each element's items start.
    let written: Vec<u32> = counts.iter().map(|c| c.written).collect();
    let (firsts, total) = exclusive_scan(&written);
    // Pass 3: the items.
    let mut out = ShapeBuffer::new(params.kind, params.capacity).map_err(StageError)?;
    let stride = out.stride as usize;
    for e in 0..n {
        let mut items = [Item::default(); MAX_ITEMS_PER_ELEMENT];
        let written = written[e] as usize;
        write_invocation(params.generator, elements, frame, e, written, &mut items);
        for (k, item) in items[..written].iter().enumerate() {
            let slot = firsts[e] + k as u64;
            if slot >= params.capacity as u64 {
                continue;
            }
            let words: Vec<u32> = match params.kind {
                ShapeKind::Billboard => {
                    Billboard::item(item.anchor, params.set, item.row, item.heading)
                        .to_words()
                        .to_vec()
                }
                ShapeKind::Decal => Decal::item(item.anchor, params.set, item.row, item.heading)
                    .to_words()
                    .to_vec(),
            };
            let at = slot as usize * stride;
            out.records[at..at + words.len()].copy_from_slice(&words);
        }
    }
    out.count = total.min(params.capacity as u64) as u32;
    dropped += total.saturating_sub(params.capacity as u64);
    out.dropped = dropped.min(u32::MAX as u64) as u32;
    Ok(out)
}

/// What `generate` refuses before it runs.
fn check(params: &GenerateParams, elements: Elements) -> Result<(), StageError> {
    elements.check()?;
    match (params.generator, elements) {
        (Generator::AtPoint, Elements::Points { .. }) => {}
        (Generator::AlongLine { .. } | Generator::LineMiddle, Elements::Lines { .. }) => {}
        (g, _) => {
            return refuse(format!(
                "the {g:?} generator doesn't take this set's elements"
            ));
        }
    }
    if let Generator::AlongLine { spacing, start } = params.generator
        && !(spacing.is_finite() && spacing > 0.0 && start.is_finite() && start >= 0.0)
    {
        return refuse(format!(
            "a generator along a line needs a positive, finite spacing and a start of zero or more, not {spacing} and {start}"
        ));
    }
    if let Elements::Lines { starts, .. } = elements {
        for (e, w) in starts.windows(2).enumerate() {
            if (w[1] - w[0]) as usize > MAX_LINE_VERTICES {
                return refuse(format!(
                    "line {e} has {} vertices, more than {MAX_LINE_VERTICES}",
                    w[1] - w[0]
                ));
            }
        }
    }
    Ok(())
}

/// One item before it becomes a record.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Item {
    anchor: [f32; 3],
    row: u32,
    heading: f32,
}

// invocation: begin
/// Element `e`'s items: how many it writes (at most `MAX_ITEMS_PER_ELEMENT`)
/// and how many more it would make.
fn count_invocation(generator: Generator, elements: Elements, e: usize) -> (u32, u32) {
    let total: f64 = match (generator, elements) {
        (Generator::AtPoint, _) => 1.0,
        (
            Generator::LineMiddle,
            Elements::Lines {
                positions, starts, ..
            },
        ) => {
            let len = line_length(positions, starts[e] as usize, starts[e + 1] as usize);
            if len > 0.0 { 1.0 } else { 0.0 }
        }
        (
            Generator::AlongLine { spacing, start },
            Elements::Lines {
                positions, starts, ..
            },
        ) => {
            let len = line_length(positions, starts[e] as usize, starts[e + 1] as usize);
            if len > 0.0 && start <= len {
                ((len - start) / spacing).floor() + 1.0
            } else {
                0.0
            }
        }
        _ => 0.0,
    };
    let total = total.min(u32::MAX as f64) as u32;
    let written = total.min(MAX_ITEMS_PER_ELEMENT as u32);
    (written, total - written)
}

/// Writes element `e`'s `written` items (pass 1's count) into `out`.
fn write_invocation(
    generator: Generator,
    elements: Elements,
    frame: &SetFrame,
    e: usize,
    written: usize,
    out: &mut [Item; MAX_ITEMS_PER_ELEMENT],
) {
    match (generator, elements) {
        (Generator::AtPoint, Elements::Points { positions, rows }) => {
            out[0] = Item {
                anchor: positions[e],
                row: rows[e],
                heading: 0.0,
            };
        }
        (
            Generator::LineMiddle,
            Elements::Lines {
                positions,
                starts,
                rows,
            },
        ) => {
            let (first, end) = (starts[e] as usize, starts[e + 1] as usize);
            let half = line_length(positions, first, end) * 0.5;
            walk(
                positions, first, end, half, 0.0, written, rows[e], frame, out,
            );
        }
        (
            Generator::AlongLine { spacing, start },
            Elements::Lines {
                positions,
                starts,
                rows,
            },
        ) => {
            let (first, end) = (starts[e] as usize, starts[e + 1] as usize);
            walk(
                positions, first, end, start, spacing, written, rows[e], frame, out,
            );
        }
        _ => {}
    }
}

/// The length of the line through `positions[first..end]`, in meters.
fn line_length(positions: &[[f32; 3]], first: usize, end: usize) -> f64 {
    let mut len = 0.0;
    for k in 0..MAX_LINE_VERTICES {
        if first + k + 1 >= end {
            break;
        }
        len += distance(widen(positions[first + k]), widen(positions[first + k + 1]));
    }
    len
}

/// Walks the line through `positions[first..end]` once, writing `written`
/// items at `start`, `start + spacing`, … meters from its first vertex, with
/// the heading of the segment each lies on. Zero-length segments are stepped
/// over. An item exactly on a vertex takes the segment before it (at 0 m,
/// the first segment of nonzero length). An item past the end, which another
/// pass's rounding can leave, takes the last nonzero segment's end and
/// heading. The heading's `atan2` runs once per segment an item lies on.
#[allow(clippy::too_many_arguments)]
fn walk(
    positions: &[[f32; 3]],
    first: usize,
    end: usize,
    start: f64,
    spacing: f64,
    written: usize,
    row: u32,
    frame: &SetFrame,
    out: &mut [Item; MAX_ITEMS_PER_ELEMENT],
) {
    if first >= end {
        return;
    }
    let mut walked = 0.0;
    let mut k = 0usize;
    let mut tail = widen(positions[first]);
    let mut tail_d = [0.0; 3];
    for v in 0..MAX_LINE_VERTICES {
        if first + v + 1 >= end || k >= written {
            break;
        }
        let (a, b) = (widen(positions[first + v]), widen(positions[first + v + 1]));
        let seg = distance(a, b);
        if seg == 0.0 {
            continue;
        }
        let d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        let mut heading = f64::NAN;
        for _ in 0..MAX_ITEMS_PER_ELEMENT {
            let s = start + spacing * k as f64;
            if k >= written || s > walked + seg {
                break;
            }
            if heading.is_nan() {
                heading = heading_of(d, frame);
            }
            let t = ((s - walked) / seg).clamp(0.0, 1.0);
            out[k] = Item {
                anchor: narrow([a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t]),
                row,
                heading: heading as f32,
            };
            k += 1;
        }
        tail = b;
        tail_d = d;
        walked += seg;
    }
    if k < written {
        let heading = heading_of(tail_d, frame) as f32;
        for _ in 0..MAX_ITEMS_PER_ELEMENT {
            if k >= written {
                break;
            }
            out[k] = Item {
                anchor: narrow(tail),
                row,
                heading,
            };
            k += 1;
        }
    }
}

/// The heading of direction `d`, in radians clockwise from north in
/// `frame`, in (−π, π]. The kernel's rule, since WGSL's `atan2` bound gives
/// nothing on the axes: east and north both 0 gives 0 (a vertical direction);
/// east 0 gives 0 for north above 0 and π, never −π, for north below 0; north
/// 0 gives π/2 or −π/2 by the sign of east; otherwise `atan2(east, north)`.
fn heading_of(d: [f64; 3], frame: &SetFrame) -> f64 {
    let (east, north) = (dot(d, frame.east), dot(d, frame.north));
    if east == 0.0 {
        return if north < 0.0 { PI } else { 0.0 };
    }
    if north == 0.0 {
        return if east > 0.0 { FRAC_PI_2 } else { -FRAC_PI_2 };
    }
    atan2(east, north)
}

fn distance(a: [f64; 3], b: [f64; 3]) -> f64 {
    let d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    dot(d, d).sqrt()
}
// invocation: end

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::{FRAC_PI_2, PI};

    fn params(generator: Generator, kind: ShapeKind, capacity: u32) -> GenerateParams {
        GenerateParams {
            generator,
            kind,
            capacity,
            set: 4,
        }
    }

    fn billboards(buf: &ShapeBuffer) -> Vec<Billboard> {
        (0..buf.count as usize)
            .map(|i| Billboard::from_words(buf.record(i)).unwrap())
            .collect()
    }

    #[test]
    fn puts_one_item_at_each_point() {
        let positions = [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]];
        let elements = Elements::Points {
            positions: &positions,
            rows: &[10, 11],
        };
        let buf = generate(
            &params(Generator::AtPoint, ShapeKind::Billboard, 8),
            elements,
            &SetFrame::LOCAL,
        )
        .unwrap();
        assert_eq!((buf.count, buf.dropped), (2, 0));
        let b = billboards(&buf);
        assert_eq!(b[1], Billboard::item([4.0, 5.0, 6.0], 4, 11, 0.0));
    }

    #[test]
    fn spaces_items_along_a_bent_line_with_their_headings() {
        // East 10 m, then north 10 m; a zero-length segment in the middle.
        let positions = [
            [0.0, 0.0, 0.0],
            [10.0, 0.0, 0.0],
            [10.0, 0.0, 0.0],
            [10.0, 10.0, 0.0],
        ];
        let elements = Elements::Lines {
            positions: &positions,
            starts: &[0, 4],
            rows: &[7],
        };
        let g = Generator::AlongLine {
            spacing: 4.0,
            start: 1.0,
        };
        let buf = generate(
            &params(g, ShapeKind::Billboard, 8),
            elements,
            &SetFrame::LOCAL,
        )
        .unwrap();
        let b = billboards(&buf);
        let anchors: Vec<[f32; 3]> = b.iter().map(|x| x.anchor).collect();
        assert_eq!(
            anchors,
            vec![
                [1.0, 0.0, 0.0],
                [5.0, 0.0, 0.0],
                [9.0, 0.0, 0.0],
                [10.0, 3.0, 0.0],
                [10.0, 7.0, 0.0]
            ]
        );
        assert_eq!(b[0].angles[0], FRAC_PI_2 as f32);
        assert_eq!(b[3].angles[0], 0.0);
        assert!(b.iter().all(|x| x.row == 7 && x.set == 4));

        let buf = generate(
            &params(Generator::LineMiddle, ShapeKind::Decal, 8),
            elements,
            &SetFrame::LOCAL,
        )
        .unwrap();
        let d = Decal::from_words(buf.record(0)).unwrap();
        assert_eq!(
            (buf.count, d.center, d.heading),
            (1, [10.0, 0.0, 0.0], FRAC_PI_2 as f32)
        );
    }

    #[test]
    fn an_item_on_a_vertex_takes_the_segment_before_it() {
        // East 10 m, a zero-length segment, then north 10 m; items every 5 m from 0.
        let positions = [
            [0.0, 0.0, 0.0],
            [10.0, 0.0, 0.0],
            [10.0, 0.0, 0.0],
            [10.0, 10.0, 0.0],
        ];
        let elements = Elements::Lines {
            positions: &positions,
            starts: &[0, 4],
            rows: &[7],
        };
        let g = Generator::AlongLine {
            spacing: 5.0,
            start: 0.0,
        };
        let buf = generate(
            &params(g, ShapeKind::Billboard, 8),
            elements,
            &SetFrame::LOCAL,
        )
        .unwrap();
        let b = billboards(&buf);
        let placed: Vec<([f32; 3], f32)> = b.iter().map(|x| (x.anchor, x.angles[0])).collect();
        let (east, north) = (FRAC_PI_2 as f32, 0.0);
        assert_eq!(
            placed,
            vec![
                ([0.0, 0.0, 0.0], east),
                ([5.0, 0.0, 0.0], east),
                ([10.0, 0.0, 0.0], east),
                ([10.0, 5.0, 0.0], north),
                ([10.0, 10.0, 0.0], north),
            ]
        );
        // At 0 m on a line that starts with a zero-length segment: the first nonzero one.
        let positions = [[0.0, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 10.0, 0.0]];
        let elements = Elements::Lines {
            positions: &positions,
            starts: &[0, 3],
            rows: &[7],
        };
        let buf = generate(
            &params(g, ShapeKind::Billboard, 8),
            elements,
            &SetFrame::LOCAL,
        )
        .unwrap();
        assert_eq!(billboards(&buf)[0].angles[0], north);
    }

    #[test]
    fn headings_are_zero_straight_up_and_pi_due_south() {
        // East 10 m, straight up 6 m, then south 8 m.
        let positions = [
            [0.0, 0.0, 0.0],
            [10.0, 0.0, 0.0],
            [10.0, 0.0, 6.0],
            [10.0, -8.0, 6.0],
        ];
        let elements = Elements::Lines {
            positions: &positions,
            starts: &[0, 4],
            rows: &[1],
        };
        let g = Generator::AlongLine {
            spacing: 6.0,
            start: 1.0,
        };
        let b = billboards(
            &generate(
                &params(g, ShapeKind::Billboard, 8),
                elements,
                &SetFrame::LOCAL,
            )
            .unwrap(),
        );
        let headings: Vec<f32> = b.iter().map(|x| x.angles[0]).collect();
        // Items at 1, 7 (east), 13 (up) and 19 (south).
        assert_eq!(
            headings,
            vec![FRAC_PI_2 as f32, FRAC_PI_2 as f32, 0.0, PI as f32]
        );
        // −π from atan2(−0, −1) is written π.
        assert_eq!(heading_of([-0.0, -1.0, 0.0], &SetFrame::LOCAL), PI);
        assert_eq!(heading_of([0.0, 0.0, -3.0], &SetFrame::LOCAL), 0.0);
    }

    #[test]
    fn items_past_a_lines_end_sit_at_its_end() {
        // 10 m east, then a zero-length segment: items at 0, 4 and 8 m fit,
        // and a fourth that another pass counted sits at the end.
        let positions = [[0.0, 0.0, 0.0], [10.0, 0.0, 0.0], [10.0, 0.0, 0.0]];
        let elements = Elements::Lines {
            positions: &positions,
            starts: &[0, 3],
            rows: &[2],
        };
        let g = Generator::AlongLine {
            spacing: 4.0,
            start: 0.0,
        };
        let p = params(g, ShapeKind::Billboard, 8);
        assert_eq!(
            count_items(&p, elements).unwrap(),
            vec![ElementCount {
                written: 3,
                beyond: 0
            }]
        );
        let counts = [ElementCount {
            written: 4,
            beyond: 1,
        }];
        let buf = write_items(&p, elements, &SetFrame::LOCAL, &counts).unwrap();
        assert_eq!((buf.count, buf.dropped), (4, 1));
        let b = billboards(&buf);
        assert_eq!(
            (b[3].anchor, b[3].angles[0]),
            ([10.0, 0.0, 0.0], FRAC_PI_2 as f32)
        );
        let e = write_items(
            &p,
            elements,
            &SetFrame::LOCAL,
            &[ElementCount {
                written: 65,
                beyond: 0,
            }],
        )
        .unwrap_err();
        assert!(e.0.contains("writes 65 items, past the 64"), "{e}");
        let empty = Elements::Lines {
            positions: &positions,
            starts: &[0, 0],
            rows: &[2],
        };
        let e = write_items(
            &p,
            empty,
            &SetFrame::LOCAL,
            &[ElementCount {
                written: 1,
                beyond: 0,
            }],
        )
        .unwrap_err();
        assert!(e.0.contains("line 0 has no vertices"), "{e}");
        // An empty line at the end of the positions makes nothing, and doesn't read past them.
        let lines = Elements::Lines {
            positions: &positions,
            starts: &[0, 3, 3],
            rows: &[2, 3],
        };
        let buf = generate(&p, lines, &SetFrame::LOCAL).unwrap();
        assert_eq!(buf.count, 3);
    }

    #[test]
    fn counts_what_it_drops_in_element_order() {
        // Line 0 would make 101 items (64 written), line 1 three; the buffer holds 66.
        let positions = [
            [0.0, 0.0, 0.0],
            [100.0, 0.0, 0.0],
            [0.0, 0.0, 0.0],
            [2.0, 0.0, 0.0],
            [5.0, 5.0, 5.0],
        ];
        let elements = Elements::Lines {
            positions: &positions,
            starts: &[0, 2, 4, 5],
            rows: &[0, 1, 2],
        };
        let g = Generator::AlongLine {
            spacing: 1.0,
            start: 0.0,
        };
        let buf = generate(
            &params(g, ShapeKind::Billboard, 66),
            elements,
            &SetFrame::LOCAL,
        )
        .unwrap();
        assert_eq!((buf.count, buf.dropped), (66, 37 + 1));
        let b = billboards(&buf);
        assert_eq!((b[63].row, b[63].anchor[0]), (0, 63.0));
        assert_eq!((b[65].row, b[65].anchor[0]), (1, 1.0));
    }

    #[test]
    fn refuses_what_does_not_fit() {
        let positions = [[0.0; 3]];
        let points = Elements::Points {
            positions: &positions,
            rows: &[0],
        };
        let e = generate(
            &params(Generator::LineMiddle, ShapeKind::Decal, 1),
            points,
            &SetFrame::LOCAL,
        )
        .unwrap_err();
        assert!(e.0.contains("LineMiddle generator doesn't take"), "{e}");
        let lines = Elements::Lines {
            positions: &positions,
            starts: &[0, 1],
            rows: &[0],
        };
        let g = Generator::AlongLine {
            spacing: 0.0,
            start: 0.0,
        };
        let e = generate(&params(g, ShapeKind::Decal, 1), lines, &SetFrame::LOCAL).unwrap_err();
        assert!(e.0.contains("positive, finite spacing"), "{e}");
        let long = vec![[0.0f32; 3]; MAX_LINE_VERTICES + 1];
        let lines = Elements::Lines {
            positions: &long,
            starts: &[0, MAX_LINE_VERTICES as u32 + 1],
            rows: &[0],
        };
        let e = generate(
            &params(Generator::LineMiddle, ShapeKind::Decal, 1),
            lines,
            &SetFrame::LOCAL,
        )
        .unwrap_err();
        assert!(e.0.contains("line 0 has 1025 vertices"), "{e}");
        let bad = Elements::Lines {
            positions: &positions,
            starts: &[0, 2],
            rows: &[0],
        };
        let e = generate(
            &params(Generator::LineMiddle, ShapeKind::Decal, 1),
            bad,
            &SetFrame::LOCAL,
        )
        .unwrap_err();
        assert!(e.0.contains("don't increase within its 1 positions"), "{e}");
        let nan = [[0.0, 0.0, 0.0], [1.0, f32::NAN, 0.0]];
        let lines = Elements::Lines {
            positions: &nan,
            starts: &[0, 2],
            rows: &[0],
        };
        let e = generate(
            &params(Generator::LineMiddle, ShapeKind::Decal, 1),
            lines,
            &SetFrame::LOCAL,
        )
        .unwrap_err();
        assert!(e.0.contains("position 1 isn't finite"), "{e}");
    }
}
