use crate::Error;
use harfrust::font::Font;

/// A font, opened from its bytes, with the measurements the jobs use, all
/// in em units (the font's design units over its units per em).
pub struct Face {
    pub(crate) font: Font,
    units_per_em: u16,
    ascent: f32,
    descent: f32,
}

impl Face {
    /// Opens the first font in `bytes` (a TrueType or OpenType file, or the
    /// first font of a collection).
    ///
    /// # Errors
    ///
    /// When the bytes hold no font this crate can read. The reader checks
    /// every table it uses; a damaged font is refused or shapes as empty,
    /// and never reads outside `bytes`.
    pub fn new(bytes: &[u8]) -> Result<Self, Error> {
        let font = Font::new(bytes.to_vec(), 0).ok_or(Error("the font bytes hold no font"))?;
        let metrics = font.metrics();
        let units_per_em = metrics.units_per_em;
        let line = metrics
            .hhea_line
            .or(metrics.typo_line)
            .ok_or(Error("the font has no line metrics"))?;
        let em = f32::from(units_per_em);
        Ok(Self {
            font,
            units_per_em,
            ascent: line.ascender.to_f32() / em,
            descent: -line.descender.to_f32() / em,
        })
    }

    /// The font's design units per em, 16 to 16,384.
    pub fn units_per_em(&self) -> u16 {
        self.units_per_em
    }

    /// The height of the line above the baseline, in em. Never negative.
    pub fn ascent(&self) -> f32 {
        self.ascent
    }

    /// The depth of the line below the baseline, in em. Never negative.
    pub fn descent(&self) -> f32 {
        self.descent
    }

    /// The number of glyphs in the font.
    pub fn glyph_count(&self) -> u32 {
        self.font.num_glyphs()
    }
}
