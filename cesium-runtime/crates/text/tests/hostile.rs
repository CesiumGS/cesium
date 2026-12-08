//! Hostile fonts and extreme input: refused by name, with the output and
//! the points read bounded (not the time: see the README's limits).
//! The fonts are built here from the fixture font's tables, with a new
//! `glyf` and `loca`, so nothing is downloaded.

use cesium_text::{Error, Face, Labels, MAX_TABLE_CURVES, Placement, glyph_table, place_labels};

const FONT: &[u8] = include_bytes!("../../../wasm/fonts/NotoSans-Latin-Regular.ttf");

fn u16_at(b: &[u8], at: usize) -> u16 {
    u16::from_be_bytes([b[at], b[at + 1]])
}

fn u32_at(b: &[u8], at: usize) -> u32 {
    u32::from_be_bytes([b[at], b[at + 1], b[at + 2], b[at + 3]])
}

/// The fixture font's tables, by tag, in its own order.
fn tables(font: &[u8]) -> Vec<([u8; 4], Vec<u8>)> {
    (0..usize::from(u16_at(font, 4)))
        .map(|i| {
            let r = 12 + 16 * i;
            let (at, len) = (u32_at(font, r + 8) as usize, u32_at(font, r + 12) as usize);
            (
                font[r..r + 4].try_into().unwrap(),
                font[at..at + len].to_vec(),
            )
        })
        .collect()
}

/// A font file from tables (tags sorted, each 4-byte aligned). Checksums are
/// left zero: the reader doesn't check them.
fn sfnt(mut tables: Vec<([u8; 4], Vec<u8>)>) -> Vec<u8> {
    tables.sort_by_key(|(tag, _)| *tag);
    let n = tables.len();
    let mut out = Vec::new();
    out.extend_from_slice(&0x0001_0000_u32.to_be_bytes());
    let pow = 1_u16 << (15 - (n as u16).leading_zeros());
    out.extend_from_slice(&(n as u16).to_be_bytes());
    out.extend_from_slice(&(pow * 16).to_be_bytes());
    out.extend_from_slice(&(pow.trailing_zeros() as u16).to_be_bytes());
    out.extend_from_slice(&((n as u16) * 16 - pow * 16).to_be_bytes());
    let mut at = (12 + 16 * n).next_multiple_of(4);
    for (tag, data) in &tables {
        out.extend_from_slice(tag);
        out.extend_from_slice(&0_u32.to_be_bytes());
        out.extend_from_slice(&(at as u32).to_be_bytes());
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        at = (at + data.len()).next_multiple_of(4);
    }
    for (_, data) in &tables {
        out.resize(out.len().next_multiple_of(4), 0);
        out.extend_from_slice(data);
    }
    out
}

/// A simple glyph: `contours` contours of `per_contour` on-curve points each,
/// stepping one unit right and back, so every point is a line's end. Each
/// point is a flag and one byte of x; y never moves.
fn simple_glyph(contours: usize, per_contour: usize) -> Vec<u8> {
    let points = contours * per_contour;
    let mut g = Vec::new();
    g.extend_from_slice(&(contours as i16).to_be_bytes());
    g.extend_from_slice(&[0; 8]); // the box: not read for drawing
    for c in 1..=contours {
        g.extend_from_slice(&((c * per_contour - 1) as u16).to_be_bytes());
    }
    g.extend_from_slice(&0_u16.to_be_bytes()); // no instructions
    // On curve (1), x is a byte (2), y is the same as before (0x20); x
    // positive (0x10) on even points, negative on odd ones.
    g.extend((0..points).map(|i| if i % 2 == 0 { 0x33_u8 } else { 0x23 }));
    g.extend(std::iter::repeat_n(1_u8, points));
    g
}

/// A composite glyph of one component: glyph 0, unmoved.
fn composite_of_glyph_zero() -> Vec<u8> {
    let mut g = Vec::new();
    g.extend_from_slice(&(-1_i16).to_be_bytes());
    g.extend_from_slice(&[0; 8]);
    g.extend_from_slice(&0x0002_u16.to_be_bytes()); // x and y offsets, as bytes; no more components
    g.extend_from_slice(&0_u16.to_be_bytes()); // glyph 0
    g.extend_from_slice(&[0, 0]);
    g
}

/// The fixture font with its outlines replaced: glyph 0 is `big`, and every
/// other glyph (379 of them) a composite of glyph 0. Long offsets in `loca`.
fn font_of_composites_over(big: Vec<u8>) -> Vec<u8> {
    let mut tables = tables(FONT);
    let count = usize::from(u16_at(
        &tables.iter().find(|(t, _)| t == b"maxp").unwrap().1,
        4,
    ));
    let mut glyf = Vec::new();
    let mut loca = Vec::new();
    for g in 0..count {
        loca.extend_from_slice(&(glyf.len() as u32).to_be_bytes());
        glyf.extend(if g == 0 {
            big.clone()
        } else {
            composite_of_glyph_zero()
        });
        glyf.resize(glyf.len().next_multiple_of(4), 0);
    }
    loca.extend_from_slice(&(glyf.len() as u32).to_be_bytes());
    for (tag, data) in &mut tables {
        match &*tag {
            b"glyf" => *data = glyf.clone(),
            b"loca" => *data = loca.clone(),
            // indexToLocFormat: long offsets.
            b"head" => data[50..52].copy_from_slice(&1_i16.to_be_bytes()),
            _ => {}
        }
    }
    sfnt(tables)
}

#[test]
fn the_rebuilt_font_reads_like_the_fixture_when_nothing_changes() {
    // The builder itself: the fixture's tables, rewritten, give the same table.
    let same = sfnt(tables(FONT));
    assert_eq!(
        glyph_table(&Face::new(&same).unwrap()),
        glyph_table(&Face::new(FONT).unwrap())
    );
}

#[test]
fn composites_over_one_large_glyph_are_refused_at_the_curve_cap() {
    // Glyph 0 has 65,535 points, about read-fonts' largest outline; 379
    // composites each expand to it: about 24.9 million curves asked for, from
    // a file under 200 KB.
    let font = font_of_composites_over(simple_glyph(1, 65_535));
    assert!(font.len() < 200_000, "{}", font.len());
    let face = Face::new(&font).unwrap();
    assert_eq!(face.glyph_count(), 380);
    const { assert!(379 * 65_535 > MAX_TABLE_CURVES) };
    assert_eq!(
        glyph_table(&face),
        Err(Error("the glyph table passes its limit on curves"))
    );
}

#[test]
fn points_that_make_no_curves_are_still_counted_and_refused() {
    // Glyph 0 is 32,767 contours of one point each (the most contours a
    // glyph has): points to read, and no curve to write. 379 composites of it
    // ask for about 12.4 million points.
    let font = font_of_composites_over(simple_glyph(32_767, 1));
    let face = Face::new(&font).unwrap();
    match glyph_table(&face) {
        Err(e) => assert_eq!(
            e,
            Error("the glyph table's outlines pass their limit on points")
        ),
        Ok(table) => panic!("a table of {} curves", table.curves.len() / 6),
    }
}

/// One line label on `line`, with its anchor `at` along it.
fn line_label(
    face: &Face,
    line: &[f64],
    at: f64,
    units_per_pixel: f64,
    max_size: f32,
) -> Result<(), Error> {
    let text = b"Main Street";
    place_labels(
        face,
        &Labels {
            text,
            text_offsets: &[0, text.len() as u32],
            anchors: &[0.0; 3],
            feature_keys: &[0],
            sizes: &[12.0],
            max_sizes: &[max_size],
            placements: &[Placement::Line as u32],
            line_offsets: &[0, (line.len() / 2) as u32],
            line,
            anchor_distances: &[at],
            units_per_pixel,
            padding: 0.0,
        },
    )
    .map(|_| ())
}

#[test]
fn finite_but_extreme_line_input_is_refused_by_name() {
    let face = Face::new(FONT).unwrap();
    // A line whose length overflows.
    assert_eq!(
        line_label(&face, &[-1e308, 0.0, 1e308, 0.0], 0.0, 1.0, 12.0),
        Err(Error("a line label's line is too long to measure"))
    );
    // A reach that overflows: a huge size times a huge unit.
    assert_eq!(
        line_label(&face, &[0.0, 0.0, 10.0, 0.0], 5.0, 1e300, f32::MAX),
        Err(Error("a line label's reach isn't finite"))
    );
    // Finite in f64, past float32's range in the window.
    assert_eq!(
        line_label(&face, &[0.0, 0.0, 1e100, 0.0], 0.0, 1e90, 12.0),
        Err(Error("a line label's window doesn't fit float32"))
    );
    // And an ordinary one still works.
    assert_eq!(
        line_label(&face, &[0.0, 0.0, 1000.0, 0.0], 500.0, 1.0, 12.0),
        Ok(())
    );
}

#[test]
fn seeded_byte_mutations_of_the_font_are_refused_or_read_never_a_panic() {
    // Not fuzzing (read-fonts and harfrust are fuzzed upstream; see the
    // README): a fixed sample, the same on every run. Each mutant changes 16
    // bytes of the fixture, anywhere past the table directory.
    let mut seed = 0x9e37_79b9_7f4a_7c15_u64;
    let mut next = move || {
        // xorshift64*
        seed ^= seed >> 12;
        seed ^= seed << 25;
        seed ^= seed >> 27;
        seed.wrapping_mul(0x2545_f491_4f6c_dd1d)
    };
    let text = b"Hamburgefonstiv AV fi";
    for _ in 0..300 {
        let mut font = FONT.to_vec();
        for _ in 0..16 {
            let at = 12 + (next() as usize) % (font.len() - 12);
            font[at] = next() as u8;
        }
        if let Ok(face) = Face::new(&font) {
            let _ = glyph_table(&face);
            let _ = place_labels(
                &face,
                &Labels {
                    text,
                    text_offsets: &[0, text.len() as u32],
                    anchors: &[0.0; 3],
                    feature_keys: &[0],
                    sizes: &[10.0],
                    max_sizes: &[10.0],
                    placements: &[Placement::Line as u32],
                    line_offsets: &[0, 2],
                    line: &[0.0, 0.0, 500.0, 0.0],
                    anchor_distances: &[250.0],
                    units_per_pixel: 1.0,
                    padding: 0.0,
                },
            );
        }
    }
}
