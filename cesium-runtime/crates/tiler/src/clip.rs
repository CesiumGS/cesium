//! Clipping to a box, in one pass, with crossings two neighbors compute the
//! same way.
//!
//! **Crossings.** Where a segment crosses a vertical edge `x = e`, the
//! crossing is computed from the segment's end with the smaller x, so the
//! same segment gives the same bits whichever way it runs and whichever tile
//! clips it; the crossing's x is `e` itself. Horizontal edges the same way.
//! A segment is clipped against all four edges at once (Liang and Barsky's
//! parameters choose the edges), and each end of its inside part is computed
//! from the segment itself, never from a part already clipped.
//!
//! **Rings by sweep.** A ring leaves the box at one crossing and comes back
//! at another. What lies between, outside the box, matters to the box only
//! through how far it turns around the box: the angle it sweeps around the
//! box's center. The clipped ring follows the box's edge from the exit to
//! the entry, through the corners, turning the same angle. A stretch the
//! tiler doesn't hold (`Step::Stretch`) needs only that angle.

use crate::scheme::Rect;
use cesium_decoded_tile::{Budget, Refusal};
use cesium_math::elementary;
use std::f64::consts::PI;

pub(crate) type P = [f64; 3];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Edge {
    MinX,
    MaxX,
    MinY,
    MaxY,
}

/// The crossing of the segment `a`–`b` with the vertical line `x = e`.
pub(crate) fn cross_x(a: P, b: P, e: f64) -> P {
    let (lo, hi) = if a[0] <= b[0] { (a, b) } else { (b, a) };
    let s = (e - lo[0]) / (hi[0] - lo[0]);
    [e, lo[1] + (hi[1] - lo[1]) * s, lo[2] + (hi[2] - lo[2]) * s]
}

/// The crossing of the segment `a`–`b` with the horizontal line `y = e`.
pub(crate) fn cross_y(a: P, b: P, e: f64) -> P {
    let (lo, hi) = if a[1] <= b[1] { (a, b) } else { (b, a) };
    let s = (e - lo[1]) / (hi[1] - lo[1]);
    [lo[0] + (hi[0] - lo[0]) * s, e, lo[2] + (hi[2] - lo[2]) * s]
}

fn on_edge(a: P, b: P, edge: Edge, r: Rect) -> P {
    let p = match edge {
        Edge::MinX => cross_x(a, b, r.min_x),
        Edge::MaxX => cross_x(a, b, r.max_x),
        Edge::MinY => cross_y(a, b, r.min_y),
        Edge::MaxY => cross_y(a, b, r.max_y),
    };
    // Rounding can carry the other coordinate a step past a corner.
    [
        p[0].clamp(r.min_x, r.max_x),
        p[1].clamp(r.min_y, r.max_y),
        p[2],
    ]
}

/// The part of the segment `a`–`b` in the closed box `r`, or `None`.
pub(crate) fn clip_segment(a: P, b: P, r: Rect) -> Option<(P, P)> {
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let mut t0 = 0.0;
    let mut t1 = 1.0;
    let mut e0 = None;
    let mut e1 = None;
    for (p, q, edge) in [
        (-dx, a[0] - r.min_x, Edge::MinX),
        (dx, r.max_x - a[0], Edge::MaxX),
        (-dy, a[1] - r.min_y, Edge::MinY),
        (dy, r.max_y - a[1], Edge::MaxY),
    ] {
        if p == 0.0 {
            if q < 0.0 {
                return None;
            }
        } else {
            let t = q / p;
            if p < 0.0 {
                if t > t1 {
                    return None;
                }
                if t > t0 {
                    t0 = t;
                    e0 = Some(edge);
                }
            } else {
                if t < t0 {
                    return None;
                }
                if t < t1 {
                    t1 = t;
                    e1 = Some(edge);
                }
            }
        }
    }
    let start = e0.map_or(a, |edge| on_edge(a, b, edge, r));
    let end = e1.map_or(b, |edge| on_edge(a, b, edge, r));
    Some((start, end))
}

/// The angle the segment `a`–`b` sweeps around `c`, radians, in (−π, π].
/// The segment mustn't pass through `c`.
pub(crate) fn sweep(a: P, b: P, c: [f64; 2]) -> f64 {
    let (ax, ay) = (a[0] - c[0], a[1] - c[1]);
    let (bx, by) = (b[0] - c[0], b[1] - c[1]);
    elementary::atan2(ax * by - ay * bx, ax * bx + ay * by)
}

/// A swept angle from `u` to `v` measured around `from`, measured around
/// `to` instead. Both centers lie in a convex region that the path from `u`
/// to `v` avoids, as do the segment between them, and `u` and `v`.
pub(crate) fn recenter(angle: f64, u: P, v: P, from: [f64; 2], to: [f64; 2]) -> f64 {
    if from == to {
        return angle;
    }
    // As the center moves from `from` to `to`, the direction to v turns by
    // the angle the segment from..to sweeps seen from v, and the same for u.
    let turn = |p: P| {
        let a = [from[0] - p[0], from[1] - p[1], 0.0];
        let b = [to[0] - p[0], to[1] - p[1], 0.0];
        sweep(a, b, [0.0, 0.0])
    };
    angle + turn(v) - turn(u)
}

/// One step of a ring: a segment the tiler holds, or a stretch it doesn't,
/// known to stay outside the box, with the angle it sweeps around the box's
/// center.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Step {
    Segment(P, P),
    /// Its start, and the angle it sweeps.
    Stretch(P, f64),
}

impl Step {
    fn start(&self) -> P {
        match *self {
            Step::Segment(a, _) | Step::Stretch(a, _) => a,
        }
    }
}

fn angle_of(p: [f64; 2], c: [f64; 2]) -> f64 {
    elementary::atan2(p[1] - c[1], p[0] - c[0])
}

fn corners(r: Rect) -> [[f64; 2]; 4] {
    [
        [r.max_x, r.max_y],
        [r.min_x, r.max_y],
        [r.min_x, r.min_y],
        [r.max_x, r.min_y],
    ]
}

/// Appends the walk along the box's edge from `x` to `y` (both on it) that
/// turns `turned` around its center, rounded to the nearest walk that ends
/// at `y`: the corners passed, then `y`.
fn walk(
    out: &mut Vec<P>,
    x: P,
    y: P,
    turned: f64,
    r: Rect,
    budget: &mut Budget,
) -> Result<(), Refusal> {
    let c = r.center();
    let ax = angle_of([x[0], x[1]], c);
    let ay = angle_of([y[0], y[1]], c);
    let mut d = ay - ax;
    while d > PI {
        d -= 2.0 * PI;
    }
    while d <= -PI {
        d += 2.0 * PI;
    }
    let loops = ((turned - d) / (2.0 * PI)).round();
    let total = d + 2.0 * PI * loops;
    // Four corners a turn, charged before they are made: a slice's angles
    // are untrusted input.
    if !total.is_finite() {
        return Err(Refusal("a ring's turn around a tile that isn't finite"));
    }
    budget.charge(((loops.abs() + 2.0) * 4.0 * 24.0) as u64)?;
    let height = (x[2] + y[2]) / 2.0;
    let mut passed: Vec<(f64, [f64; 2])> = Vec::new();
    for corner in corners(r) {
        let theta = angle_of(corner, c);
        // Every turn of the corner's angle strictly between the two ends.
        let (lo, hi) = if total >= 0.0 {
            (ax, ax + total)
        } else {
            (ax + total, ax)
        };
        let mut k = ((lo - theta) / (2.0 * PI)).floor();
        loop {
            let a = theta + 2.0 * PI * k;
            if a >= hi {
                break;
            }
            if a > lo {
                passed.push((a, corner));
            }
            k += 1.0;
        }
    }
    if total >= 0.0 {
        passed.sort_by(|a, b| a.0.total_cmp(&b.0));
    } else {
        passed.sort_by(|a, b| b.0.total_cmp(&a.0));
    }
    for (_, corner) in passed {
        push(out, [corner[0], corner[1], height]);
    }
    push(out, y);
    Ok(())
}

fn push(out: &mut Vec<P>, p: P) {
    if out.last() != Some(&p) {
        out.push(p);
    }
}

/// The ring of `steps` clipped to `r`: a closed ring (first position
/// repeated last), or `None` when nothing of it is in the box.
pub(crate) fn clip_ring(
    steps: &[Step],
    r: Rect,
    budget: &mut Budget,
) -> Result<Option<Vec<P>>, Refusal> {
    let c = r.center();
    let inside: Vec<Option<(P, P)>> = steps
        .iter()
        .map(|s| match *s {
            Step::Segment(a, b) => clip_segment(a, b, r),
            Step::Stretch(..) => None,
        })
        .collect();
    let step_sweep = |s: &Step| match *s {
        Step::Segment(a, b) => sweep(a, b, c),
        Step::Stretch(_, angle) => angle,
    };
    let Some(first) = inside.iter().position(Option::is_some) else {
        // Wholly outside: the box is in the ring if the ring turns around it.
        let turns = (steps.iter().map(step_sweep).sum::<f64>() / (2.0 * PI)).round();
        if turns == 0.0 {
            return Ok(None);
        }
        let h = steps.first().map_or(0.0, |s| s.start()[2]);
        let mut ring: Vec<P> = corners(r).iter().map(|k| [k[0], k[1], h]).collect();
        if turns < 0.0 {
            ring.reverse();
        }
        ring.push(ring[0]);
        return Ok(Some(ring));
    };
    let mut out: Vec<P> = Vec::new();
    // Outside since this crossing, having turned this far.
    let mut outside: Option<(P, f64)> = None;
    let n = steps.len();
    for i in 0..n {
        let index = (first + i) % n;
        let step = &steps[index];
        match inside[index] {
            Some((p, q)) => {
                let Step::Segment(a, b) = *step else {
                    unreachable!("a stretch has no inside part")
                };
                if i == 0 {
                    push(&mut out, p);
                } else if let Some((x, turned)) = outside.take() {
                    let turned = if p == a {
                        turned
                    } else {
                        turned + sweep(a, p, c)
                    };
                    walk(&mut out, x, p, turned, r, budget)?;
                } else {
                    push(&mut out, p);
                }
                push(&mut out, q);
                if q != b {
                    outside = Some((q, sweep(q, b, c)));
                }
            }
            None => {
                let s = step_sweep(step);
                outside = Some(match outside {
                    Some((x, turned)) => (x, turned + s),
                    None => (step.start(), s),
                });
            }
        }
    }
    // Back to where the ring first came in.
    let (p0, a0) = match (inside[first], steps[first]) {
        (Some((p, _)), Step::Segment(a, _)) => (p, a),
        _ => unreachable!("the first step has an inside part"),
    };
    if let Some((x, turned)) = outside {
        let turned = if p0 == a0 {
            turned
        } else {
            turned + sweep(a0, p0, c)
        };
        walk(&mut out, x, p0, turned, r, budget)?;
    } else {
        push(&mut out, p0);
    }
    if out.first() != out.last() {
        let p = out[0];
        out.push(p);
    }
    if out.len() < 4 || degenerate(&out, r) {
        return Ok(None);
    }
    Ok(Some(out))
}

/// A clipped ring that only runs along the box's edge and encloses nothing:
/// what a ring that touches the box from outside leaves.
fn degenerate(ring: &[P], r: Rect) -> bool {
    let on_edge = |p: &P| p[0] == r.min_x || p[0] == r.max_x || p[1] == r.min_y || p[1] == r.max_y;
    if !ring.iter().all(on_edge) {
        return false;
    }
    let area = crate::simplify::signed_area(ring).abs();
    let box_area = (r.max_x - r.min_x) * (r.max_y - r.min_y);
    area <= box_area * 1e-12
}

#[cfg(test)]
mod tests {
    use super::*;

    const R: Rect = Rect {
        min_x: 0.0,
        min_y: 0.0,
        max_x: 1.0,
        max_y: 1.0,
    };

    fn p(x: f64, y: f64) -> P {
        [x, y, 0.0]
    }

    fn segments(points: &[P]) -> Vec<Step> {
        points
            .windows(2)
            .map(|w| Step::Segment(w[0], w[1]))
            .collect()
    }

    #[test]
    fn a_crossing_is_the_same_both_ways() {
        let a = p(-0.3, 0.123_456_789);
        let b = p(1.7, 0.987_654_321);
        assert_eq!(cross_x(a, b, 0.5), cross_x(b, a, 0.5));
        assert_eq!(cross_y(a, b, 0.5), cross_y(b, a, 0.5));
        let (s, e) = clip_segment(a, b, R).unwrap();
        let (e2, s2) = clip_segment(b, a, R).unwrap();
        assert_eq!((s, e), (s2, e2));
        assert_eq!(s[0], 0.0);
        assert_eq!(e[0], 1.0);
    }

    #[test]
    fn a_segment_outside_or_touching() {
        assert_eq!(clip_segment(p(-1.0, 2.0), p(2.0, 2.0), R), None);
        assert_eq!(
            clip_segment(p(-1.0, 1.0), p(2.0, 1.0), R),
            Some((p(0.0, 1.0), p(1.0, 1.0)))
        );
    }

    #[test]
    fn a_ring_around_the_box_is_the_box() {
        let ring = [
            p(-1.0, -1.0),
            p(2.0, -1.0),
            p(2.0, 2.0),
            p(-1.0, 2.0),
            p(-1.0, -1.0),
        ];
        let out = clip_ring(&segments(&ring), R, &mut Budget::job())
            .unwrap()
            .unwrap();
        assert_eq!(out.len(), 5);
        assert!((crate::simplify::signed_area(&out) - 1.0).abs() < 1e-15);
        // A ring beside the box, not around it, leaves nothing.
        let beside = [
            p(2.0, 0.0),
            p(3.0, 0.0),
            p(3.0, 1.0),
            p(2.0, 1.0),
            p(2.0, 0.0),
        ];
        assert_eq!(
            clip_ring(&segments(&beside), R, &mut Budget::job()),
            Ok(None)
        );
    }

    #[test]
    fn a_ring_that_wraps_around_a_corner_keeps_the_corner() {
        // An L-shaped ring covering the box's lower-left half, reaching
        // outside on three sides: its clipped ring passes the box's corner.
        let ring = [
            p(-1.0, -1.0),
            p(2.0, -1.0),
            p(2.0, 0.5),
            p(0.5, 0.5),
            p(0.5, 2.0),
            p(-1.0, 2.0),
            p(-1.0, -1.0),
        ];
        let out = clip_ring(&segments(&ring), R, &mut Budget::job())
            .unwrap()
            .unwrap();
        let area = crate::simplify::signed_area(&out);
        assert!((area - 0.75).abs() < 1e-15, "{area} {out:?}");
        assert!(out.contains(&p(0.0, 0.0)));
    }

    #[test]
    fn a_stretch_is_walked_by_its_angle() {
        // The same L-shaped ring, with the part outside the box given only as
        // a stretch and its angle.
        let c = R.center();
        let outside = [
            p(0.5, 2.0),
            p(-1.0, 2.0),
            p(-1.0, -1.0),
            p(2.0, -1.0),
            p(2.0, 0.5),
        ];
        let angle: f64 = outside.windows(2).map(|w| sweep(w[0], w[1], c)).sum();
        let steps = [
            Step::Stretch(p(0.5, 2.0), angle),
            Step::Segment(p(2.0, 0.5), p(0.5, 0.5)),
            Step::Segment(p(0.5, 0.5), p(0.5, 2.0)),
        ];
        let out = clip_ring(&steps, R, &mut Budget::job()).unwrap().unwrap();
        let area = crate::simplify::signed_area(&out);
        assert!((area - 0.75).abs() < 1e-15, "{area} {out:?}");
        // The other way around the box is the complement: the short way
        // from (2, 0.5) back to (0.5, 2) leaves the upper-right quarter.
        let short = sweep(p(0.5, 2.0), p(2.0, 0.5), c);
        let steps = [Step::Stretch(p(0.5, 2.0), short), steps[1], steps[2]];
        let out = clip_ring(&steps, R, &mut Budget::job()).unwrap().unwrap();
        let area = crate::simplify::signed_area(&out);
        assert!((area + 0.25).abs() < 1e-15, "{area} {out:?}");
    }

    #[test]
    fn a_turn_past_the_budget_is_refused() {
        // A stretch that claims to wind around the box 10¹⁵ times, or
        // forever: refused before its corners are made.
        for angle in [1e16, f64::INFINITY] {
            let steps = [
                Step::Stretch(p(0.5, 2.0), angle),
                Step::Segment(p(2.0, 0.5), p(0.5, 0.5)),
                Step::Segment(p(0.5, 0.5), p(0.5, 2.0)),
            ];
            assert!(clip_ring(&steps, R, &mut Budget::job()).is_err(), "{angle}");
        }
    }
}
