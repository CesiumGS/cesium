//! The two text jobs on fixtures: the default font (Noto Sans, Latin subset,
//! under the SIL Open Font License; `wasm/fonts/`) and small hand-made lines.

use cesium_text::{
    Error, Face, LabelRows, Labels, MAX_CANDIDATES, MAX_LABELS, MAX_WINDOW, Placement, flags,
    glyph_table, place_labels,
};

const FONT: &[u8] = include_bytes!("../../../wasm/fonts/NotoSans-Latin-Regular.ttf");

fn face() -> Face {
    Face::new(FONT).unwrap()
}

/// Everything one test varies about a set of labels, with one row per text.
struct Set {
    texts: Vec<&'static str>,
    placements: Vec<u32>,
    sizes: Vec<f32>,
    max_sizes: Vec<f32>,
    lines: Vec<Vec<(f64, f64)>>,
    distances: Vec<f64>,
    units_per_pixel: f64,
    padding: f32,
}

impl Set {
    fn points(texts: &[&'static str]) -> Self {
        let n = texts.len();
        Self {
            texts: texts.to_vec(),
            placements: vec![0; n],
            sizes: vec![12.0; n],
            max_sizes: vec![12.0; n],
            lines: vec![vec![]; n],
            distances: vec![0.0; n],
            units_per_pixel: 1.0,
            padding: 0.25,
        }
    }

    fn run(&self) -> Result<LabelRows, Error> {
        let face = face();
        let n = self.texts.len();
        let mut text = Vec::new();
        let mut text_offsets = vec![0_u32];
        for t in &self.texts {
            text.extend_from_slice(t.as_bytes());
            text_offsets.push(text.len() as u32);
        }
        let mut line = Vec::new();
        let mut line_offsets = vec![0_u32];
        for l in &self.lines {
            for (x, y) in l {
                line.extend_from_slice(&[*x, *y]);
            }
            line_offsets.push((line.len() / 2) as u32);
        }
        let anchors: Vec<f64> = (0..n)
            .flat_map(|i| [i as f64, 2.0 * i as f64, 3.0])
            .collect();
        let keys: Vec<u32> = (0..n as u32).map(|i| 100 + i).collect();
        place_labels(
            &face,
            &Labels {
                text: &text,
                text_offsets: &text_offsets,
                anchors: &anchors,
                feature_keys: &keys,
                sizes: &self.sizes,
                max_sizes: &self.max_sizes,
                placements: &self.placements,
                line_offsets: &line_offsets,
                line: &line,
                anchor_distances: &self.distances,
                units_per_pixel: self.units_per_pixel,
                padding: self.padding,
            },
        )
    }
}

#[test]
fn the_font_is_the_one_we_ship() {
    let face = face();
    assert_eq!(face.units_per_em(), 1000);
    assert_eq!(face.glyph_count(), 380);
    // Noto Sans' line: 1069 above the baseline, 293 below.
    assert!((face.ascent() - 1.069).abs() < 1e-6, "{}", face.ascent());
    assert!((face.descent() - 0.293).abs() < 1e-6, "{}", face.descent());
}

#[test]
fn shaping_applies_the_fonts_kerning_and_reports_the_run_as_rows() {
    let rows = Set::points(&["AV", "A", "V"]).run().unwrap();
    assert_eq!(rows.glyph_offsets, vec![0, 2, 3, 4]);
    let (a, v) = (rows.extent[3], rows.extent[6]);
    // "AV" is kerned: narrower than "A" and "V" set apart.
    assert!(
        rows.extent[0] < a + v - 0.02,
        "{} vs {}",
        rows.extent[0],
        a + v
    );
    // Its second glyph sits at the first's advance plus the kern; the
    // advances in the rows are what the shaper positioned.
    assert!((rows.extent[0] - (rows.glyph_advance[0] + rows.glyph_advance[1])).abs() < 1e-6);
    assert!((rows.glyph_offset[2] - rows.glyph_advance[0]).abs() < 1e-6);
    // The glyphs of "A" and "V" alone are the same glyphs.
    assert_eq!(rows.glyph_id[0], rows.glyph_id[2]);
    assert_eq!(rows.glyph_id[1], rows.glyph_id[3]);
}

#[test]
fn a_ligature_is_one_glyph() {
    let rows = Set::points(&["fi", "f i"]).run().unwrap();
    assert_eq!(rows.glyph_offsets, vec![0, 1, 4]);
}

#[test]
fn a_label_carries_its_candidates_in_em() {
    let rows = Set {
        padding: 0.25,
        ..Set::points(&["Hello"])
    }
    .run()
    .unwrap();
    let width = rows.extent[0];
    let (asc, desc) = (rows.extent[1], rows.extent[2]);
    assert_eq!(rows.candidate_count, vec![MAX_CANDIDATES as u32]);
    let c = &rows.candidates;
    let mid = -(asc - desc) / 2.0;
    // Right, left, above, below, then the four corners.
    assert_eq!(&c[0..2], &[0.25, mid]);
    assert_eq!(&c[2..4], &[-0.25 - width, mid]);
    assert_eq!(&c[4..6], &[-width / 2.0, 0.25 + desc]);
    assert_eq!(&c[6..8], &[-width / 2.0, -0.25 - asc]);
    assert_eq!(&c[8..10], &[0.25, 0.25 + desc]);
    assert_eq!(&c[14..16], &[-0.25 - width, -0.25 - asc]);
    // A label that isn't along a line has no window.
    assert_eq!(rows.window_count, vec![0]);
    assert_eq!(rows.flags, vec![0]);
}

#[test]
fn a_centered_label_has_one_candidate_that_centers_its_box() {
    let mut set = Set::points(&["Mid"]);
    set.placements = vec![Placement::Center as u32];
    let rows = set.run().unwrap();
    assert_eq!(rows.candidate_count, vec![1]);
    let width = rows.extent[0];
    assert_eq!(rows.candidates[0], -width / 2.0);
    // The box (ascent above, descent below the baseline) is centered on y = 0.
    let (asc, desc) = (rows.extent[1], rows.extent[2]);
    assert!((rows.candidates[1] + asc - (desc - rows.candidates[1])).abs() < 1e-6);
    assert!(
        rows.candidates[2..MAX_CANDIDATES * 2]
            .iter()
            .all(|v| *v == 0.0)
    );
}

#[test]
fn empty_text_shapes_to_no_glyphs_and_says_so() {
    let rows = Set::points(&["", "x"]).run().unwrap();
    assert_eq!(rows.glyph_offsets, vec![0, 0, 1]);
    assert_eq!(rows.flags[0], flags::EMPTY);
    assert_eq!(rows.flags[1], 0);
}

/// A road with a vertex every pixel and a small wobble, 2,000 pixels long.
fn dense_road() -> Vec<(f64, f64)> {
    (0..2000)
        .map(|i| (f64::from(i), if i % 2 == 0 { 0.0 } else { 0.2 }))
        .collect()
}

#[test]
fn a_line_label_gets_a_window_of_at_most_16_simplified_vertices() {
    let mut set = Set::points(&["Main Street"]);
    set.placements = vec![Placement::Line as u32];
    set.sizes = vec![14.0];
    set.max_sizes = vec![28.0];
    set.lines = vec![dense_road()];
    set.distances = vec![1000.0];
    let rows = set.run().unwrap();
    assert_eq!(rows.flags[0] & flags::WINDOW, flags::WINDOW);
    let count = rows.window_count[0] as usize;
    assert!((2..=MAX_WINDOW).contains(&count), "{count}");
    // Its reach: the label's width at the largest size, in line units along
    // the road, about its anchor. The road's wobble makes each unit of x
    // 1.0198 units long, so the window spans that much less in x.
    let reach = f64::from(rows.extent[0]) * 28.0 / 1.04_f64.sqrt();
    let w = &rows.window[..MAX_WINDOW * 2];
    let first = (w[0], w[1]);
    let last = (w[(count - 1) * 2], w[(count - 1) * 2 + 1]);
    assert!(
        (f64::from(last.0 - first.0) - reach).abs() < 1.5,
        "{first:?} {last:?} {reach}"
    );
    // The window is relative to the anchor, which sits in its middle.
    assert!((f64::from(first.0) + reach / 2.0).abs() < 1.5);
    assert!((f64::from(rows.window_anchor_distance[0]) - reach / 2.0).abs() < 1.5);
    // Unused slots repeat the last vertex.
    for k in count..MAX_WINDOW {
        assert_eq!((w[k * 2], w[k * 2 + 1]), last);
    }
    // The wobble is 0.2 units against a tolerance of 0.5: nothing is lost
    // that matters, and the window isn't marked coarse.
    assert!(rows.window_error[0] <= 0.5, "{}", rows.window_error[0]);
    assert_eq!(rows.flags[0] & flags::WINDOW_COARSE, 0);
}

#[test]
fn a_window_the_cap_made_coarse_says_so() {
    // A zigzag of 40 teeth, each 10 units high: more bends than 16 vertices keep.
    let zig: Vec<(f64, f64)> = (0..81)
        .map(|i| (f64::from(i) * 5.0, if i % 2 == 0 { 0.0 } else { 10.0 }))
        .collect();
    let mut set = Set::points(&["A long name along a zigzag road"]);
    set.placements = vec![Placement::Line as u32];
    set.max_sizes = vec![40.0];
    set.lines = vec![zig];
    set.distances = vec![200.0];
    let rows = set.run().unwrap();
    assert_eq!(rows.window_count[0], MAX_WINDOW as u32);
    assert_eq!(rows.flags[0] & flags::WINDOW_COARSE, flags::WINDOW_COARSE);
    assert!(rows.window_error[0] > 0.5);
}

#[test]
fn a_line_shorter_than_its_label_is_all_the_window_and_says_so() {
    let mut set = Set::points(&["A long name"]);
    set.placements = vec![Placement::Line as u32];
    set.max_sizes = vec![20.0];
    set.lines = vec![vec![(0.0, 0.0), (30.0, 0.0), (30.0, 30.0)]];
    set.distances = vec![10.0];
    let rows = set.run().unwrap();
    assert_eq!(rows.flags[0] & flags::LINE_SHORT, flags::LINE_SHORT);
    assert_eq!(rows.window_count[0], 3);
    // Relative to the anchor at (10, 0): the corner is at (20, 0).
    let w = &rows.window;
    assert_eq!((w[0], w[1]), (-10.0, 0.0));
    assert_eq!((w[2], w[3]), (20.0, 0.0));
    assert_eq!((w[4], w[5]), (20.0, 30.0));
    assert!((rows.window_anchor_distance[0] - 10.0).abs() < 1e-6);
}

#[test]
fn a_line_label_without_a_line_has_no_window() {
    let mut set = Set::points(&["Nowhere", "Same spot"]);
    set.placements = vec![Placement::Line as u32; 2];
    set.lines = vec![vec![(1.0, 1.0)], vec![(2.0, 2.0), (2.0, 2.0)]];
    let rows = set.run().unwrap();
    assert_eq!(rows.flags, vec![flags::BAD_LINE, flags::BAD_LINE]);
    assert_eq!(rows.window_count, vec![0, 0]);
}

#[test]
fn the_same_input_gives_the_same_rows() {
    let mut set = Set::points(&["Köln", "Zürich", "Main Street"]);
    set.placements = vec![0, 1, 2];
    set.lines = vec![vec![], vec![], dense_road()];
    set.distances = vec![0.0, 0.0, 500.0];
    assert_eq!(set.run().unwrap(), set.run().unwrap());
}

#[test]
fn the_glyph_table_has_a_row_per_glyph_with_quadratic_outlines() {
    let face = face();
    let table = glyph_table(&face).unwrap();
    let g = face.glyph_count() as usize;
    assert_eq!(table.curve_offsets.len(), g + 1);
    assert_eq!(table.advances.len(), g);
    assert_eq!(table.bounds.len(), g * 4);
    assert_eq!(
        *table.curve_offsets.last().unwrap() as usize * 6,
        table.curves.len()
    );
    assert!(table.curve_offsets.windows(2).all(|w| w[0] <= w[1]));
    assert!(table.curves.iter().all(|v| v.is_finite() && v.abs() < 3.0));

    // 'A', 'o' and the space, by the glyphs the shaper picks for them.
    let rows = Set::points(&["A", "o", " "]).run().unwrap();
    let (a, o, space) = (
        rows.glyph_id[0] as usize,
        rows.glyph_id[1] as usize,
        rows.glyph_id[2] as usize,
    );
    let count =
        |glyph: usize| (table.curve_offsets[glyph + 1] - table.curve_offsets[glyph]) as usize;
    assert!(count(a) >= 6, "{}", count(a));
    assert!(count(o) >= 8);
    assert_eq!(count(space), 0);
    assert_eq!(&table.bounds[space * 4..space * 4 + 4], &[0.0; 4]);
    // The advance in em, as the font states it, and as the shaper used it.
    assert!(
        (table.advances[a] - 0.639).abs() < 1e-3,
        "{}",
        table.advances[a]
    );
    assert!((rows.glyph_advance[0] - table.advances[a]).abs() < 1e-6);
    // No outline leaves its bounds, and each contour closes: every curve
    // starts where the one before it ended, or at a new contour's start.
    let (lo, hi) = (
        table.curve_offsets[o] as usize,
        table.curve_offsets[o + 1] as usize,
    );
    let b = &table.bounds[o * 4..o * 4 + 4];
    for c in lo..hi {
        for p in table.curves[c * 6..c * 6 + 6].chunks(2) {
            assert!(p[0] >= b[0] - 1e-6 && p[0] <= b[2] + 1e-6);
            assert!(p[1] >= b[1] - 1e-6 && p[1] <= b[3] + 1e-6);
        }
    }
}

#[test]
fn bad_input_is_refused_by_name() {
    let mut set = Set::points(&["x"]);
    set.placements = vec![9];
    assert_eq!(
        set.run().unwrap_err(),
        Error("a placement code is not 0, 1 or 2")
    );

    let mut set = Set::points(&["x"]);
    set.units_per_pixel = 0.0;
    assert!(set.run().is_err());
    let mut set = Set::points(&["x"]);
    set.sizes = vec![f32::NAN];
    assert!(set.run().is_err());
    let mut set = Set::points(&["x"]);
    set.padding = -1.0;
    assert!(set.run().is_err());

    // Not UTF-8, offsets that don't fit, a column of the wrong length, a
    // non-finite anchor, and text over the limit.
    let face = face();
    let ok = Labels {
        text: &[0xff, 0xfe],
        text_offsets: &[0, 2],
        anchors: &[0.0; 3],
        feature_keys: &[1],
        sizes: &[10.0],
        max_sizes: &[10.0],
        placements: &[0],
        line_offsets: &[0, 0],
        line: &[],
        anchor_distances: &[0.0],
        units_per_pixel: 1.0,
        padding: 0.0,
    };
    assert_eq!(
        place_labels(&face, &ok).unwrap_err(),
        Error("a label's text isn't UTF-8")
    );
    let fine = Labels { text: b"ab", ..ok };
    assert!(place_labels(&face, &fine).is_ok());
    assert!(
        place_labels(
            &face,
            &Labels {
                text_offsets: &[0, 5],
                ..fine
            }
        )
        .is_err()
    );
    assert!(
        place_labels(
            &face,
            &Labels {
                text_offsets: &[1, 2],
                ..fine
            }
        )
        .is_err()
    );
    assert!(place_labels(&face, &Labels { sizes: &[], ..fine }).is_err());
    assert!(
        place_labels(
            &face,
            &Labels {
                anchors: &[f64::INFINITY, 0.0, 0.0],
                ..fine
            }
        )
        .is_err()
    );
    let long = vec![b'a'; 4097];
    let bad = Labels {
        text: &long,
        text_offsets: &[0, 4097],
        ..fine
    };
    assert_eq!(
        place_labels(&face, &bad).unwrap_err(),
        Error("a label's text is over the byte limit")
    );
}

#[test]
fn a_job_of_more_than_2_16_labels_is_refused_before_any_is_shaped() {
    let face = face();
    let n = MAX_LABELS + 1;
    let (offsets, keys) = (vec![0_u32; n + 1], vec![0_u32; n]);
    let (anchors, distances, sizes) = (vec![0.0; 3 * n], vec![0.0; n], vec![10.0_f32; n]);
    let placements = vec![0_u32; n];
    assert_eq!(MAX_LABELS, 1 << 16);
    assert_eq!(
        place_labels(
            &face,
            &Labels {
                text: &[],
                text_offsets: &offsets,
                anchors: &anchors,
                feature_keys: &keys,
                sizes: &sizes,
                max_sizes: &sizes,
                placements: &placements,
                line_offsets: &offsets,
                line: &[],
                anchor_distances: &distances,
                units_per_pixel: 1.0,
                padding: 0.0,
            }
        )
        .unwrap_err(),
        Error("too many labels")
    );
}

#[test]
fn a_font_that_isnt_one_is_refused_and_a_truncated_one_never_panics() {
    assert!(Face::new(b"not a font").is_err());
    assert!(Face::new(&[]).is_err());
    // Prefixes of the font: refused, or opened and shaped without a panic.
    for cut in (0..FONT.len()).step_by(997) {
        if let Ok(face) = Face::new(&FONT[..cut]) {
            let _ = glyph_table(&face);
            let text = b"Hamburgefonstiv";
            let _ = place_labels(
                &face,
                &Labels {
                    text,
                    text_offsets: &[0, text.len() as u32],
                    anchors: &[0.0; 3],
                    feature_keys: &[0],
                    sizes: &[10.0],
                    max_sizes: &[10.0],
                    placements: &[0],
                    line_offsets: &[0, 0],
                    line: &[],
                    anchor_distances: &[0.0],
                    units_per_pixel: 1.0,
                    padding: 0.0,
                },
            );
        }
    }
}

/// The values 2.0's `test/stylingRuntimeText.test.ts` checks through the
/// WebAssembly package, so a change to either shows in both.
#[test]
fn the_values_the_webassembly_test_in_2_0_expects() {
    let rows = Set::points(&["Hello", "AV"]).run().unwrap();
    assert_eq!(rows.glyph_id, vec![41, 70, 77, 77, 80, 34, 55]);
    assert_eq!(rows.glyph_offsets, vec![0, 5, 7]);
    let close = |a: f32, b: f32| (a - b).abs() < 1e-3;
    assert!(close(rows.extent[0], 2.426), "{}", rows.extent[0]);
    assert!(close(rows.extent[3], 1.199), "{}", rows.extent[3]);
    assert!(close(rows.glyph_advance[5], 0.599));
    assert!(close(rows.candidates[0], 0.25) && close(rows.candidates[1], -0.388));
    let table = glyph_table(&face()).unwrap();
    assert_eq!(table.curves.len() / 6, 9875);
    let h = 41;
    assert_eq!(table.curve_offsets[h + 1] - table.curve_offsets[h], 12);
}
