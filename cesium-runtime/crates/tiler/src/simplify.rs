//! Simplification by importance, computed once over each whole part.
//!
//! Douglas and Peucker's recursion splits a part at the position farthest
//! from the chord between its ends, and each side again. A position's
//! **importance** is the squared distance at which it was chosen, capped by
//! the importance of the split above it, so importance never grows down the
//! recursion. Keeping the positions whose importance is above `t²` is then
//! exactly Douglas and Peucker's simplification at tolerance `t`: between
//! two kept positions, every dropped one lies within `t` of the chord. Since
//! the importance belongs to the whole part, every tile at a level keeps the
//! same positions of it, whatever part of it the tile holds.
//!
//! A line's ends and a ring's first (and last) position are always kept
//! (importance infinite). So are a ring's first split and the larger split
//! on either side of it, so a ring that is kept has three distinct positions
//! or more.
//!
//! It keeps each dropped position within the tolerance of the simplified
//! part, not the part simple: **a simplified ring can cross itself**, and a
//! hole can cross its outer ring. Nor does anything here normalize winding:
//! rings turn the way the input has them. Clipping adds its own (`clip.rs`):
//! a clipped ring can run along the tile's edge and back with no area. A
//! triangulator of a tile's content (CS-1799's first) must take all of it.
//!
//! The recursion runs on an explicit stack, never the call stack, so a long
//! part can't overflow it. Its work is bounded too: a balanced recursion
//! measures about `n log₂ n` distances, but a part shaped so that every
//! split falls next to an end makes it `n²`. A part that needs more than
//! [`WORK_PER_POSITION`] times `n (log₂ n + 1)` is refused: a source is
//! untrusted input, and one hostile line mustn't hold a worker.

use cesium_decoded_tile::Refusal;

/// The distances measured per position, per level of a balanced recursion,
/// before a part is refused: 32, far past what real lines and rings need.
pub const WORK_PER_POSITION: u64 = 32;

/// Squared distance from `p` to the segment from `a` to `b`, in the plane.
fn segment_distance_squared(p: [f64; 3], a: [f64; 3], b: [f64; 3]) -> f64 {
    let (mut x, mut y) = (a[0], a[1]);
    let dx = b[0] - x;
    let dy = b[1] - y;
    if dx != 0.0 || dy != 0.0 {
        let t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
        if t > 1.0 {
            x = b[0];
            y = b[1];
        } else if t > 0.0 {
            x += dx * t;
            y += dy * t;
        }
    }
    let ex = p[0] - x;
    let ey = p[1] - y;
    ex * ex + ey * ey
}

/// The position strictly between `first` and `last` farthest from their
/// chord, and its squared distance; ties go to the one nearest the middle,
/// then the first. `None` when there is none between them.
fn farthest(points: &[[f64; 3]], first: usize, last: usize) -> Option<(usize, f64)> {
    if last <= first + 1 {
        return None;
    }
    let mid = first + (last - first) / 2;
    let mut best = first + 1;
    let mut best_d = -1.0;
    for i in first + 1..last {
        let d = segment_distance_squared(points[i], points[first], points[last]);
        if d > best_d || (d == best_d && i.abs_diff(mid) < best.abs_diff(mid)) {
            best = i;
            best_d = d;
        }
    }
    Some((best, best_d))
}

/// Writes each position's importance into `out` (one per position), or
/// refuses a part whose simplification is past its work limit.
pub(crate) fn importance(points: &[[f64; 3]], ring: bool, out: &mut [f64]) -> Result<(), Refusal> {
    debug_assert_eq!(points.len(), out.len());
    let n = points.len();
    out.fill(0.0);
    if n == 0 {
        return Ok(());
    }
    let log = u64::from(usize::BITS - n.leading_zeros());
    let limit = WORK_PER_POSITION * n as u64 * (log + 1);
    let mut work = 0u64;
    out[0] = f64::INFINITY;
    out[n - 1] = f64::INFINITY;
    let mut stack: Vec<(usize, usize, f64)> = Vec::new();
    if ring {
        // The first split, and the larger split on either side of it.
        if let Some((m, _)) = farthest(points, 0, n - 1) {
            out[m] = f64::INFINITY;
            let left = farthest(points, 0, m);
            let right = farthest(points, m, n - 1);
            let pick = match (left, right) {
                (Some(l), Some(r)) => Some(if r.1 > l.1 { r } else { l }),
                (l, r) => l.or(r),
            };
            if let Some((k, _)) = pick {
                out[k] = f64::INFINITY;
            }
            for (a, b) in [(0, m), (m, n - 1)] {
                match pick {
                    Some((k, _)) if k > a && k < b => {
                        stack.push((a, k, f64::INFINITY));
                        stack.push((k, b, f64::INFINITY));
                    }
                    _ => stack.push((a, b, f64::INFINITY)),
                }
            }
        }
    } else {
        stack.push((0, n - 1, f64::INFINITY));
    }
    while let Some((first, last, cap)) = stack.pop() {
        work += (last - first) as u64;
        if work > limit {
            return Err(Refusal(
                "a line or ring whose simplification is past its work limit (WORK_PER_POSITION)",
            ));
        }
        if let Some((m, d)) = farthest(points, first, last) {
            let value = d.min(cap);
            out[m] = value;
            stack.push((first, m, value));
            stack.push((m, last, value));
        }
    }
    Ok(())
}

/// A line's length in the plane.
pub(crate) fn length(points: &[[f64; 3]]) -> f64 {
    points
        .windows(2)
        .map(|w| {
            let dx = w[1][0] - w[0][0];
            let dy = w[1][1] - w[0][1];
            (dx * dx + dy * dy).sqrt()
        })
        .sum()
}

/// A closed ring's signed area in the plane (positive counterclockwise).
pub(crate) fn signed_area(points: &[[f64; 3]]) -> f64 {
    let mut sum = 0.0;
    for w in points.windows(2) {
        sum += (w[0][0] - w[1][0]) * (w[0][1] + w[1][1]);
    }
    sum / 2.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(x: f64, y: f64) -> [f64; 3] {
        [x, y, 0.0]
    }

    #[test]
    fn keeps_the_ends_and_caps_down_the_recursion() {
        let line = [
            p(0.0, 0.0),
            p(1.0, 0.1),
            p(2.0, -0.1),
            p(3.0, 5.0),
            p(4.0, 0.0),
        ];
        let mut out = [0.0; 5];
        importance(&line, false, &mut out).unwrap();
        assert_eq!(out[0], f64::INFINITY);
        assert_eq!(out[4], f64::INFINITY);
        // The peak is the first split; everything below it is capped by it.
        assert!(out[3] > out[1] && out[3] > out[2]);
    }

    #[test]
    fn a_ring_keeps_three_distinct_positions() {
        let ring = [
            p(0.0, 0.0),
            p(1.0, 0.0),
            p(1.0, 1.0),
            p(0.0, 1.0),
            p(0.0, 0.0),
        ];
        let mut out = [0.0; 5];
        importance(&ring, true, &mut out).unwrap();
        let kept = out.iter().filter(|v| v.is_infinite()).count();
        assert!(kept >= 4, "{out:?}");
    }

    #[test]
    fn a_long_line_gets_an_importance_for_every_position() {
        // A zigzag: every split ties, and ties go to the middle, so the
        // stack is balanced and the work stays near n log n.
        let line: Vec<_> = (0..100_000)
            .map(|i| p(f64::from(i), f64::from(i % 2)))
            .collect();
        let mut out = vec![0.0; line.len()];
        importance(&line, false, &mut out).unwrap();
        assert!(out.iter().all(|v| *v >= 0.0));
        // Only the ends are kept at every tolerance.
        assert!(out[1..out.len() - 1].iter().all(|v| v.is_finite()));
    }

    #[test]
    fn a_line_shaped_to_make_the_recursion_quadratic_is_refused() {
        // A zigzag whose swing shrinks by one each step: the position after
        // a chord's first end swings widest and sits farthest from it, so
        // each split peels off one position and the work is n².
        let n = 20_000;
        let line: Vec<_> = (0..n)
            .map(|i| {
                let swing = f64::from(n - i);
                p(f64::from(i), if i % 2 == 0 { swing } else { -swing })
            })
            .collect();
        let mut out = vec![0.0; line.len()];
        let refused = importance(&line, false, &mut out);
        // The same count in a balanced shape is fine.
        let zigzag: Vec<_> = (0..n).map(|i| p(f64::from(i), f64::from(i % 2))).collect();
        assert!(importance(&zigzag, false, &mut out).is_ok());
        assert!(refused.is_err(), "the peeling line was simplified");
    }
}
