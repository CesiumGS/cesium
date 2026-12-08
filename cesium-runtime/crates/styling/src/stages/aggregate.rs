//! `aggregate`: bins a set's points into screen or ground cells, then makes
//! one shape per occupied cell (the catalog's section 1.6): clusters, and
//! the cell counts as a density grid.
//!
//! Two passes, as a kernel runs them. Each element finds its cell and adds
//! one to the cell's count (an atomic add) and offers its index as the
//! cell's representative (an atomic minimum, so the lowest element index
//! wins on every executor). Then an exclusive prefix sum over the occupied
//! cells, in cell order, places one billboard item per occupied cell,
//! anchored at its representative, with the cell's count beside it. A GPU
//! has no atomic on floats, so a cluster is anchored at an element, not at a
//! mean.
//!
//! Per set: a cluster never spans two sets. Clusters across a tile's edge
//! are a later minor version's.

use super::{MAX_ELEMENTS, StageError, check_finite, exclusive_scan, refuse};
use crate::inputs::{SetFrame, View, widen};
use crate::records::{Billboard, ShapeBuffer, ShapeKind};

/// The most cells in a grid.
pub const MAX_CELLS: usize = 65536;
/// A cell with no element: its representative. No element has this index,
/// since a set has at most `MAX_ELEMENTS`.
pub const NO_ELEMENT: u32 = u32::MAX;

/// How elements are binned.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Binning {
    /// Square cells of `cell` pixels over `view`'s viewport, from its top
    /// left corner. An element behind the eye or outside the view's clip
    /// volume is outside.
    Screen { view: View, cell: f64 },
    /// Square cells of `cell` meters in the set's tangent frame: `cols` by
    /// `rows` of them from east and north `origin`, columns eastward and rows
    /// northward. A cell holds its west and south edges; the grid's east and
    /// north edges are outside it, as is an element beyond them.
    Ground {
        origin: [f64; 2],
        cell: f64,
        cols: u32,
        rows: u32,
    },
}

/// What `aggregate` makes.
#[derive(Clone, Debug, PartialEq)]
pub struct Aggregated {
    pub cols: u32,
    pub rows: u32,
    /// Elements per cell, row by row from the first: the density grid.
    pub counts: Vec<u32>,
    /// Each cell's lowest element index, or `NO_ELEMENT`.
    pub representatives: Vec<u32>,
    /// Elements in no cell.
    pub outside: u32,
    /// One billboard item per occupied cell, in cell order.
    pub shapes: ShapeBuffer,
    /// The count of each shape's cell: a `uint32` column by shape slot,
    /// `shapes.capacity` long (zero past `shapes.count`). A cluster's label
    /// reads it by its item's slot (the catalog's section 1.6).
    pub shape_counts: Vec<u32>,
}

/// Bins `positions` (relative to the set's origin), whose feature rows are
/// `rows`, and makes up to `capacity` cluster items for set `set`. Refused,
/// naming it: a cell size that isn't positive and finite, a viewport that
/// isn't, more than `MAX_CELLS` cells, more than `MAX_ELEMENTS` positions, a
/// position that isn't finite, and positions and rows of other lengths.
pub fn aggregate(
    binning: &Binning,
    positions: &[[f32; 3]],
    rows: &[u32],
    frame: &SetFrame,
    set: u32,
    capacity: u32,
) -> Result<Aggregated, StageError> {
    if positions.len() != rows.len() {
        return refuse(format!(
            "a point set has {} positions and {} rows",
            positions.len(),
            rows.len()
        ));
    }
    if positions.len() > MAX_ELEMENTS {
        return refuse(format!(
            "a set of {} elements is past the {MAX_ELEMENTS} a stage takes",
            positions.len()
        ));
    }
    check_finite(positions)?;
    let (cols, grid_rows) = match binning {
        Binning::Screen { view, cell } => {
            if !(cell.is_finite() && *cell > 0.0) {
                return refuse(format!(
                    "a screen cell of {cell} pixels isn't positive and finite"
                ));
            }
            if !view.viewport.iter().all(|v| v.is_finite() && *v > 0.0) {
                return refuse(format!(
                    "a viewport of {:?} pixels isn't positive and finite",
                    view.viewport
                ));
            }
            let along = |px: f64| (px / cell).ceil().min(MAX_CELLS as f64 + 1.0) as u64;
            (along(view.viewport[0]), along(view.viewport[1]))
        }
        Binning::Ground {
            cell, cols, rows, ..
        } => {
            if !(cell.is_finite() && *cell > 0.0) {
                return refuse(format!(
                    "a ground cell of {cell} meters isn't positive and finite"
                ));
            }
            (*cols as u64, *rows as u64)
        }
    };
    // In 64 bits: the product of two sides overflows a 32-bit usize (wasm32).
    if cols * grid_rows > MAX_CELLS as u64 || cols == 0 || grid_rows == 0 {
        return refuse(format!(
            "a grid of {cols} by {grid_rows} cells isn't 1 to {MAX_CELLS} cells"
        ));
    }
    let (cols, grid_rows) = (cols as usize, grid_rows as usize);
    let cells = cols * grid_rows;

    // Pass 1: bin.
    let mut counts = vec![0u32; cells];
    let mut representatives = vec![NO_ELEMENT; cells];
    let mut outside = 0u32;
    for (e, p) in positions.iter().enumerate() {
        match cell_invocation(binning, frame, cols, grid_rows, *p) {
            Some(c) => {
                counts[c] += 1;
                representatives[c] = representatives[c].min(e as u32);
            }
            None => outside += 1,
        }
    }
    // Pass 2: one item per occupied cell, in cell order.
    let occupied: Vec<u32> = counts.iter().map(|c| (*c > 0) as u32).collect();
    let (slots, total) = exclusive_scan(&occupied);
    let mut shapes = ShapeBuffer::new(ShapeKind::Billboard, capacity).map_err(StageError)?;
    let mut shape_counts = vec![0u32; capacity as usize];
    let stride = shapes.stride as usize;
    for c in 0..cells {
        if counts[c] == 0 || slots[c] >= capacity as u64 {
            continue;
        }
        let e = representatives[c] as usize;
        let words = Billboard::item(positions[e], set, rows[e], 0.0).to_words();
        let at = slots[c] as usize * stride;
        shapes.records[at..at + words.len()].copy_from_slice(&words);
        shape_counts[slots[c] as usize] = counts[c];
    }
    shapes.count = total.min(capacity as u64) as u32;
    shapes.dropped = total.saturating_sub(capacity as u64) as u32;
    Ok(Aggregated {
        cols: cols as u32,
        rows: grid_rows as u32,
        counts,
        representatives,
        outside,
        shapes,
        shape_counts,
    })
}

// invocation: begin
/// The cell an element at `p` falls in, or `None` when it is outside.
fn cell_invocation(
    binning: &Binning,
    frame: &SetFrame,
    cols: usize,
    rows: usize,
    p: [f32; 3],
) -> Option<usize> {
    let (x, y) = match binning {
        Binning::Screen { view, cell } => {
            let px = view.to_pixels(widen(p))?;
            (px[0] / cell, px[1] / cell)
        }
        Binning::Ground { origin, cell, .. } => {
            let enu = frame.enu(widen(p));
            ((enu[0] - origin[0]) / cell, (enu[1] - origin[1]) / cell)
        }
    };
    if !(x >= 0.0 && y >= 0.0) {
        return None;
    }
    // A screen element on the viewport's far edge belongs to the last cell.
    let (mut c, mut r) = (x.floor() as usize, y.floor() as usize);
    if let Binning::Screen { .. } = binning {
        c = c.min(cols - 1);
        r = r.min(rows - 1);
    }
    if c >= cols || r >= rows {
        return None;
    }
    Some(r * cols + c)
}
// invocation: end

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bins_ground_cells_and_anchors_each_at_its_lowest_element() {
        let positions = [
            [1.0, 1.0, 0.0],
            [15.0, 1.0, 0.0],
            [2.0, 3.0, 9.0],
            [25.0, 15.0, 0.0],
            [-1.0, 0.0, 0.0],
            [12.0, 2.0, 0.0],
        ];
        let rows = [100, 101, 102, 103, 104, 105];
        let binning = Binning::Ground {
            origin: [0.0, 0.0],
            cell: 10.0,
            cols: 3,
            rows: 2,
        };
        let a = aggregate(&binning, &positions, &rows, &SetFrame::LOCAL, 5, 2).unwrap();
        assert_eq!(a.counts, vec![2, 2, 0, 0, 0, 1]);
        // The grid's east and north edges are outside it; a cell's west and south edges are its own.
        let edges = [[30.0, 5.0, 0.0], [5.0, 20.0, 0.0], [10.0, 10.0, 0.0]];
        let b = aggregate(&binning, &edges, &[0, 1, 2], &SetFrame::LOCAL, 5, 2).unwrap();
        assert_eq!((b.counts.clone(), b.outside), (vec![0, 0, 0, 0, 1, 0], 2));
        assert_eq!(
            a.representatives,
            vec![0, 1, NO_ELEMENT, NO_ELEMENT, NO_ELEMENT, 3]
        );
        assert_eq!(a.outside, 1);
        assert_eq!((a.shapes.count, a.shapes.dropped), (2, 1));
        assert_eq!(a.shape_counts, vec![2, 2]);
        let b = Billboard::from_words(a.shapes.record(1)).unwrap();
        assert_eq!(b, Billboard::item([15.0, 1.0, 0.0], 5, 101, 0.0));
    }

    #[test]
    fn bins_screen_cells_through_the_view() {
        let s = 0.01;
        let view = View {
            view_projection: [
                s, 0.0, 0.0, 0.0, 0.0, s, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0,
            ],
            set_offset: [0.0, 0.0, 0.0],
            viewport: [200.0, 100.0],
        };
        // Pixels: (150, 50), (0, 0), (200, 100), and one past the clip volume.
        let positions = [
            [50.0, 0.0, 0.5],
            [-100.0, 100.0, 0.0],
            [100.0, -100.0, 0.0],
            [0.0, 0.0, 2.0],
        ];
        let binning = Binning::Screen { view, cell: 64.0 };
        let a = aggregate(&binning, &positions, &[0, 1, 2, 3], &SetFrame::LOCAL, 0, 8).unwrap();
        assert_eq!((a.cols, a.rows), (4, 2));
        assert_eq!(a.counts, vec![1, 0, 1, 0, 0, 0, 0, 1]);
        assert_eq!(a.outside, 1);
        assert_eq!(a.shapes.count, 3);
    }

    #[test]
    fn refuses_a_grid_it_cannot_hold() {
        let binning = Binning::Ground {
            origin: [0.0, 0.0],
            cell: 1.0,
            cols: 300,
            rows: 300,
        };
        let e = aggregate(&binning, &[], &[], &SetFrame::LOCAL, 0, 1).unwrap_err();
        assert!(e.0.contains("300 by 300 cells"), "{e}");
        let binning = Binning::Ground {
            origin: [0.0, 0.0],
            cell: 1.0,
            cols: u32::MAX,
            rows: u32::MAX,
        };
        let e = aggregate(&binning, &[], &[], &SetFrame::LOCAL, 0, 1).unwrap_err();
        assert!(e.0.contains("4294967295 by 4294967295 cells"), "{e}");
        let binning = Binning::Ground {
            origin: [0.0, 0.0],
            cell: 0.0,
            cols: 1,
            rows: 1,
        };
        let e = aggregate(&binning, &[], &[], &SetFrame::LOCAL, 0, 1).unwrap_err();
        assert!(e.0.contains("ground cell of 0 meters"), "{e}");
        let e = aggregate(&binning, &[[0.0; 3]], &[], &SetFrame::LOCAL, 0, 1).unwrap_err();
        assert!(e.0.contains("1 positions and 0 rows"), "{e}");
        let ok = Binning::Ground {
            origin: [0.0, 0.0],
            cell: 1.0,
            cols: 1,
            rows: 1,
        };
        let e = aggregate(
            &ok,
            &[[0.0, f32::INFINITY, 0.0]],
            &[0],
            &SetFrame::LOCAL,
            0,
            1,
        )
        .unwrap_err();
        assert!(e.0.contains("position 0 isn't finite"), "{e}");
    }
}
