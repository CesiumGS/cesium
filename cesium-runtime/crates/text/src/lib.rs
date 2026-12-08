//! Text shaping, label candidates and glyph outlines, as jobs over plain
//! data (CS-1326; `docs/design/vector-drawing.md` in Cesium 2.0's
//! repository, sections 3.2 and 4.4).
//!
//! Two jobs, both pure functions of what they are given, both CPU work
//! (CS-1137): [`glyph_table`] turns a font's outlines into a table the
//! drawing side reads, and [`place_labels`] shapes each label's text and
//! writes its candidates and, for a label along a line, its window of up to
//! [`MAX_WINDOW`] simplified vertices. Their output is columns of numbers, in
//! em units where a length depends on the font: nothing in it is specific to
//! a renderer (CS-1793).
//!
//! The shaper is harfrust (MIT), HarfBuzz's Rust port, over read-fonts'
//! font model (MIT or Apache-2.0); both forbid unsafe code in themselves, and
//! the crates under them that have some are listed in the README's review. A
//! font arrives as bytes with each job, so the crate carries none. The tests'
//! font (Noto Sans, under the SIL Open Font License) sits in `wasm/fonts/`;
//! it doesn't ship, and whether a default font ships is the owner's call
//! (CS-1648).
//!
//! What it doesn't do, on purpose: bidirectional reordering and line
//! breaking (a label is one run in one direction, which harfrust guesses
//! from its text), and vertical text.

mod face;
mod glyphs;
mod labels;
mod simplify;

pub use face::Face;
pub use glyphs::{GlyphTable, glyph_table};
pub use labels::{LabelRows, Labels, MAX_CANDIDATES, MAX_WINDOW, Placement, flags, place_labels};

/// Why a job refused its input. The text is for a person; it names the
/// column or the limit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error(pub &'static str);

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.0)
    }
}

impl std::error::Error for Error {}

/// The smaller of `a` and `b` by comparison: `b` only when it is less than
/// `a`. Unlike `f32::min`, which may return either zero for +0 and −0, it
/// always returns `a` then, so a result doesn't depend on the build. A NaN
/// `b` is never taken.
pub(crate) fn less<T: PartialOrd + Copy>(a: T, b: T) -> T {
    if b < a { b } else { a }
}

/// The larger of `a` and `b` by comparison: `b` only when it is greater than
/// `a` (see [`less`]).
pub(crate) fn greater<T: PartialOrd + Copy>(a: T, b: T) -> T {
    if b > a { b } else { a }
}

/// The most labels one job takes: 2^16, a tile's worth and more.
pub const MAX_LABELS: usize = 1 << 16;
/// The most UTF-8 bytes of text in one label.
pub const MAX_LABEL_BYTES: usize = 4096;
/// The most glyphs one label job writes: 2^20, sixteen per label at the
/// label cap.
pub const MAX_GLYPHS: usize = 1 << 20;
/// The most curves one glyph table holds: 2^22, so its curves take at most
/// 96 MiB (six `f32`s each), and its whole result about 98 MiB with a row
/// for each of a font's at most 65,536 glyphs.
pub const MAX_TABLE_CURVES: usize = 1 << 22;
/// The most outline points one glyph-table job reads, whether they make
/// curves or not: 2^23, so 128 glyphs of read-fonts' largest outline
/// (65,536 points, composites expanded) and no more.
pub const MAX_TABLE_POINTS: usize = 1 << 23;
