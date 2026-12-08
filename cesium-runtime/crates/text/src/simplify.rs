//! Simplifying a polyline to a handful of vertices: Douglas and Peucker's
//! method, kept as a ranking so a cap on the count drops the least important
//! vertices first.

/// The most vertices the ranking looks at; a longer line is thinned by
/// stride first, so the cost stays bounded for any input.
pub(crate) const MAX_RANKED: usize = 1024;

/// A point in the plane, in the line's own units.
pub(crate) type Pt = (f64, f64);

fn distance_to_chord(p: Pt, a: Pt, b: Pt) -> f64 {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let len2 = dx * dx + dy * dy;
    if len2 == 0.0 {
        return hypot(p.0 - a.0, p.1 - a.1);
    }
    // Perpendicular distance to the segment, not the infinite line: a vertex
    // past an end counts by how far it is from that end.
    let t = (((p.0 - a.0) * dx + (p.1 - a.1) * dy) / len2).clamp(0.0, 1.0);
    let (qx, qy) = (a.0 + t * dx, a.1 + t * dy);
    hypot(p.0 - qx, p.1 - qy)
}

/// The length of (`dx`, `dy`), by `*`, `+` and a square root: each is
/// correctly rounded under IEEE 754, so a native and a WebAssembly build
/// agree to the bit. (`powi` and `f64::hypot` promise no such thing.)
pub(crate) fn hypot(dx: f64, dy: f64) -> f64 {
    (dx * dx + dy * dy).sqrt()
}

/// What `simplify` kept.
pub(crate) struct Simplified {
    /// The kept vertices, in order, at most `cap` of them.
    pub points: Vec<Pt>,
    /// The largest importance among the vertices left out: how far the
    /// simplified line may stray from the original, up to the thinning.
    pub error: f64,
    /// Whether a line longer than `MAX_RANKED` was thinned by stride first.
    pub thinned: bool,
}

/// Keeps the endpoints of `line` and each interior vertex whose importance
/// exceeds `tolerance`, and no more than `cap` vertices in all (`cap` is 2 or
/// more): when more qualify, the most important stay.
pub(crate) fn simplify(line: &[Pt], tolerance: f64, cap: usize) -> Simplified {
    debug_assert!(cap >= 2);
    if line.len() <= 2 {
        return Simplified {
            points: line.to_vec(),
            error: 0.0,
            thinned: false,
        };
    }
    let stride = line.len().div_ceil(MAX_RANKED).max(1);
    let thinned = stride > 1;
    let kept: Vec<usize> = if thinned {
        let mut v: Vec<usize> = (0..line.len()).step_by(stride).collect();
        if *v.last().unwrap() != line.len() - 1 {
            v.push(line.len() - 1);
        }
        v
    } else {
        (0..line.len()).collect()
    };
    let pts: Vec<Pt> = kept.iter().map(|&i| line[i]).collect();
    let n = pts.len();
    // importance[i]: the distance at which vertex i was picked as a split.
    let mut importance = vec![0.0_f64; n];
    importance[0] = f64::INFINITY;
    importance[n - 1] = f64::INFINITY;
    let mut stack = vec![(0_usize, n - 1)];
    while let Some((lo, hi)) = stack.pop() {
        if hi <= lo + 1 {
            continue;
        }
        let (mut far, mut far_d) = (lo + 1, -1.0_f64);
        for i in lo + 1..hi {
            let d = distance_to_chord(pts[i], pts[lo], pts[hi]);
            if d > far_d {
                (far, far_d) = (i, d);
            }
        }
        importance[far] = far_d;
        stack.push((lo, far));
        stack.push((far, hi));
    }
    // Rank the interior vertices; ties keep the earlier one first.
    let mut order: Vec<usize> = (1..n - 1).collect();
    order.sort_by(|&a, &b| importance[b].total_cmp(&importance[a]).then(a.cmp(&b)));
    let mut keep = vec![false; n];
    keep[0] = true;
    keep[n - 1] = true;
    let mut error = 0.0_f64;
    let mut room = cap - 2;
    for &i in &order {
        if importance[i] > tolerance && room > 0 {
            keep[i] = true;
            room -= 1;
        } else {
            error = crate::greater(error, importance[i]);
        }
    }
    let points = (0..n).filter(|&i| keep[i]).map(|i| pts[i]).collect();
    Simplified {
        points,
        error,
        thinned,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_straight_run_keeps_its_ends() {
        let line: Vec<Pt> = (0..20).map(|i| (f64::from(i), 0.0)).collect();
        let s = simplify(&line, 0.5, 16);
        assert_eq!(s.points, vec![(0.0, 0.0), (19.0, 0.0)]);
        assert_eq!(s.error, 0.0);
    }

    #[test]
    fn a_corner_stays() {
        let line = vec![(0.0, 0.0), (5.0, 0.1), (10.0, 0.0), (10.0, 10.0)];
        let s = simplify(&line, 0.5, 16);
        assert_eq!(s.points, vec![(0.0, 0.0), (10.0, 0.0), (10.0, 10.0)]);
        assert!((s.error - 0.1).abs() < 1e-12);
    }

    #[test]
    fn the_cap_drops_the_least_important_first() {
        // A zigzag with growing teeth: the cap of 4 keeps the two biggest.
        let line = vec![
            (0.0, 0.0),
            (1.0, 1.0),
            (2.0, 0.0),
            (3.0, 3.0),
            (4.0, 0.0),
            (5.0, 6.0),
            (6.0, 0.0),
        ];
        let s = simplify(&line, 0.1, 4);
        assert_eq!(s.points.len(), 4);
        assert!(s.points.contains(&(5.0, 6.0)));
        assert!(s.error > 0.1);
    }

    #[test]
    fn a_very_long_line_is_thinned_and_still_capped() {
        let line: Vec<Pt> = (0..100_000)
            .map(|i| (f64::from(i), f64::from(i % 7)))
            .collect();
        let s = simplify(&line, 0.5, 16);
        assert!(s.thinned);
        assert!(s.points.len() <= 16);
        assert_eq!(s.points[0], line[0]);
        assert_eq!(*s.points.last().unwrap(), *line.last().unwrap());
    }
}
