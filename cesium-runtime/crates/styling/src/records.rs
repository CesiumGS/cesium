//! The shape records (the stage catalog's section 3, in this crate's
//! README): billboards and decals, in a shape buffer with a count, a
//! `dropped` counter, a capacity and a stride.
//!
//! A record is whole 32-bit little-endian words, so a kernel reads and writes
//! it as `array<u32>`. The stride is in the buffer's header, never assumed: a
//! reader built for `0.1` reads the words it knows of each record of a later
//! `0.n`, whose records may be longer.

use crate::formats::{SizeUnit, unorm8};
use crate::version::Version;

/// The billboard record's version kind.
pub const BILLBOARD_LAYOUT: &str = "cesium-runtime:billboard";
/// The billboard record's version.
pub const BILLBOARD_VERSION: Version = Version { major: 0, minor: 1 };
/// Words in a billboard record at version 0.1.
pub const BILLBOARD_WORDS: usize = 13;

/// The decal record's version kind.
pub const DECAL_LAYOUT: &str = "cesium-runtime:decal";
/// The decal record's version.
pub const DECAL_VERSION: Version = Version { major: 0, minor: 1 };
/// Words in a decal record at version 0.1.
pub const DECAL_WORDS: usize = 11;

/// The largest shape buffer, header included, in bytes: 128 MiB, WebGPU's
/// default `maxStorageBufferBindingSize`, since a stage binds the whole
/// buffer as one storage binding (the default `maxBufferSize`, 256 MiB, is
/// the looser limit). A capacity past it is refused, so its size is never
/// computed in a 32-bit `usize` that overflows (wasm32).
pub const MAX_SHAPE_BUFFER_BYTES: u64 = 1 << 27;

/// Words in a shape buffer's header: count, dropped, capacity, stride.
pub const HEADER_WORDS: usize = 4;

/// How a billboard faces. A reader that meets a mode it doesn't know (a
/// later minor version's) draws it as `Screen` and counts it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Orientation {
    /// Faces the camera; up is the screen's up. Angle 0 is a rotation in the
    /// screen plane, in radians counterclockwise.
    Screen,
    /// Faces the camera, turning only about the local vertical (the set's
    /// `up`). No angles.
    Upright,
    /// Lies on the surface. Angle 0 is a heading, in radians clockwise from
    /// north in the set's tangent frame; angles 1 and 2 are the terrain's
    /// slopes toward east and north (meters per meter), from which the
    /// viewer takes the normal (−slope east, −slope north, 1), normalized.
    Ground,
    /// Heading, pitch and roll, in radians, in the set's tangent frame.
    Fixed,
}

impl Orientation {
    pub fn code(self) -> u8 {
        match self {
            Orientation::Screen => 0,
            Orientation::Upright => 1,
            Orientation::Ground => 2,
            Orientation::Fixed => 3,
        }
    }
    pub fn from_code(code: u8) -> Option<Orientation> {
        match code {
            0 => Some(Orientation::Screen),
            1 => Some(Orientation::Upright),
            2 => Some(Orientation::Ground),
            3 => Some(Orientation::Fixed),
            _ => None,
        }
    }
}

/// What a billboard draws: an image in the viewer's atlas, or a shaped glyph
/// run (CS-1326). Indices are below 2³¹.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Picture {
    Image(u32),
    GlyphRun(u32),
}

impl Picture {
    fn word(self) -> u32 {
        match self {
            Picture::Image(i) => i & 0x7fff_ffff,
            Picture::GlyphRun(i) => 0x8000_0000 | (i & 0x7fff_ffff),
        }
    }
    fn from_word(w: u32) -> Picture {
        if w & 0x8000_0000 != 0 {
            Picture::GlyphRun(w & 0x7fff_ffff)
        } else {
            Picture::Image(w)
        }
    }
}

/// A billboard record at version 0.1. Words:
///
/// | Word | Field |
/// | --- | --- |
/// | 0–2 | anchor x, y, z: `float32`, meters, relative to its set's origin, in the set's axes |
/// | 3 | set: `uint32` |
/// | 4 | feature row: `uint32` |
/// | 5 | bits 0–15 size (`float16`, `F16_NONE` for the viewer's default); bits 16–23 size unit tag; bits 24–31 orientation mode |
/// | 6–8 | angles 0, 1, 2: `float32`, by the mode |
/// | 9 | pivot: bits 0–15 x, bits 16–31 y, each `unorm16` over the picture's box from its left and bottom edges |
/// | 10 | color: `rgba8unorm`, linear-light, straight alpha (byte 0 red) |
/// | 11 | picture: bit 31 set for a glyph run, bits 0–30 its index |
/// | 12 | bits 0–7 opacity (`unorm8`); bit 8 visible; bits 9–15 zero; bits 16–23 collision's chosen candidate; bits 24–31 zero |
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Billboard {
    pub anchor: [f32; 3],
    pub set: u32,
    pub row: u32,
    /// The size's `float16` bits.
    pub size: u16,
    pub unit: SizeUnit,
    /// The mode's code; `Orientation::from_code` reads it.
    pub mode: u8,
    pub angles: [f32; 3],
    pub pivot: [u16; 2],
    pub color: [u8; 4],
    pub picture: Picture,
    pub opacity: u8,
    pub visible: bool,
    pub candidate: u8,
}

impl Billboard {
    /// A billboard with every field zero but these: what `generate` and
    /// `aggregate` write, and `emit` completes.
    pub fn item(anchor: [f32; 3], set: u32, row: u32, heading: f32) -> Billboard {
        Billboard {
            anchor,
            set,
            row,
            size: 0,
            unit: SizeUnit::Pixels,
            mode: 0,
            angles: [heading, 0.0, 0.0],
            pivot: [0, 0],
            color: [0; 4],
            picture: Picture::Image(0),
            opacity: 0,
            visible: false,
            candidate: 0,
        }
    }

    pub fn to_words(&self) -> [u32; BILLBOARD_WORDS] {
        [
            self.anchor[0].to_bits(),
            self.anchor[1].to_bits(),
            self.anchor[2].to_bits(),
            self.set,
            self.row,
            self.size as u32 | (self.unit.tag() as u32) << 16 | (self.mode as u32) << 24,
            self.angles[0].to_bits(),
            self.angles[1].to_bits(),
            self.angles[2].to_bits(),
            self.pivot[0] as u32 | (self.pivot[1] as u32) << 16,
            u32::from_le_bytes(self.color),
            self.picture.word(),
            self.opacity as u32 | (self.visible as u32) << 8 | (self.candidate as u32) << 16,
        ]
    }

    /// Reads the first `BILLBOARD_WORDS` words of a record. Refused, naming
    /// it: too few words, and a size unit tag this version doesn't know.
    pub fn from_words(w: &[u32]) -> Result<Billboard, String> {
        if w.len() < BILLBOARD_WORDS {
            return Err(format!(
                "a billboard record is {BILLBOARD_WORDS} words at version {BILLBOARD_VERSION}, not {}",
                w.len()
            ));
        }
        let tag = (w[5] >> 16) as u8;
        let unit = SizeUnit::from_tag(tag)
            .ok_or_else(|| format!("a billboard's size unit tag {tag} is no unit"))?;
        Ok(Billboard {
            anchor: [
                f32::from_bits(w[0]),
                f32::from_bits(w[1]),
                f32::from_bits(w[2]),
            ],
            set: w[3],
            row: w[4],
            size: w[5] as u16,
            unit,
            mode: (w[5] >> 24) as u8,
            angles: [
                f32::from_bits(w[6]),
                f32::from_bits(w[7]),
                f32::from_bits(w[8]),
            ],
            pivot: [w[9] as u16, (w[9] >> 16) as u16],
            color: w[10].to_le_bytes(),
            picture: Picture::from_word(w[11]),
            opacity: w[12] as u8,
            visible: w[12] & 0x100 != 0,
            candidate: (w[12] >> 16) as u8,
        })
    }
}

/// How a decal is filled.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Fill {
    /// `rgba8unorm`, linear-light, straight alpha.
    Color([u8; 4]),
    /// A pattern in the viewer's atlas.
    Pattern(u32),
}

/// A decal record at version 0.1. The viewer drapes it with its own surface
/// projection (`docs/design/surface-projection.md` in Cesium 2.0). Words:
///
/// | Word | Field |
/// | --- | --- |
/// | 0–2 | center x, y, z: `float32`, meters, relative to its set's origin |
/// | 3 | set: `uint32` |
/// | 4 | feature row: `uint32` |
/// | 5–7 | half extents along the heading, across it and along `up`: `float32`, meters |
/// | 8 | heading: `float32`, radians clockwise from north in the set's tangent frame |
/// | 9 | fill: `rgba8unorm` (byte 0 red), or a pattern index |
/// | 10 | bits 0–7 opacity (`unorm8`); bit 8 visible; bit 9 set when the fill is a pattern; bits 10–15 zero; bits 16–31 order (`uint16`, drawn in ascending order) |
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Decal {
    pub center: [f32; 3],
    pub set: u32,
    pub row: u32,
    pub half_extents: [f32; 3],
    pub heading: f32,
    pub fill: Fill,
    pub opacity: u8,
    pub visible: bool,
    pub order: u16,
}

impl Decal {
    /// A decal with every field zero but these: what `generate` writes, and
    /// `emit` completes.
    pub fn item(center: [f32; 3], set: u32, row: u32, heading: f32) -> Decal {
        Decal {
            center,
            set,
            row,
            half_extents: [0.0; 3],
            heading,
            fill: Fill::Color([0; 4]),
            opacity: 0,
            visible: false,
            order: 0,
        }
    }

    pub fn to_words(&self) -> [u32; DECAL_WORDS] {
        let (fill, pattern) = match self.fill {
            Fill::Color(c) => (u32::from_le_bytes(c), 0),
            Fill::Pattern(i) => (i, 1),
        };
        [
            self.center[0].to_bits(),
            self.center[1].to_bits(),
            self.center[2].to_bits(),
            self.set,
            self.row,
            self.half_extents[0].to_bits(),
            self.half_extents[1].to_bits(),
            self.half_extents[2].to_bits(),
            self.heading.to_bits(),
            fill,
            self.opacity as u32
                | (self.visible as u32) << 8
                | pattern << 9
                | (self.order as u32) << 16,
        ]
    }

    /// Reads the first `DECAL_WORDS` words of a record.
    pub fn from_words(w: &[u32]) -> Result<Decal, String> {
        if w.len() < DECAL_WORDS {
            return Err(format!(
                "a decal record is {DECAL_WORDS} words at version {DECAL_VERSION}, not {}",
                w.len()
            ));
        }
        Ok(Decal {
            center: [
                f32::from_bits(w[0]),
                f32::from_bits(w[1]),
                f32::from_bits(w[2]),
            ],
            set: w[3],
            row: w[4],
            half_extents: [
                f32::from_bits(w[5]),
                f32::from_bits(w[6]),
                f32::from_bits(w[7]),
            ],
            heading: f32::from_bits(w[8]),
            fill: if w[10] & 0x200 != 0 {
                Fill::Pattern(w[9])
            } else {
                Fill::Color(w[9].to_le_bytes())
            },
            opacity: w[10] as u8,
            visible: w[10] & 0x100 != 0,
            order: (w[10] >> 16) as u16,
        })
    }
}

/// Which record a shape buffer holds.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum ShapeKind {
    Billboard,
    Decal,
}

impl ShapeKind {
    pub fn name(self) -> &'static str {
        match self {
            ShapeKind::Billboard => "billboard",
            ShapeKind::Decal => "decal",
        }
    }
    /// Words in a record of this kind at this crate's version.
    pub fn words(self) -> usize {
        match self {
            ShapeKind::Billboard => BILLBOARD_WORDS,
            ShapeKind::Decal => DECAL_WORDS,
        }
    }
}

/// A shape buffer: a header of four words (`count`, `dropped`, `capacity`,
/// `stride` in words), then `capacity` records of `stride` words. `count` ≤
/// `capacity` records are written, in order; `dropped` counts the shapes
/// that didn't fit (CS-1138). A GPU kernel that appends with an atomic
/// clamps `count` to `capacity` before the viewer reads it.
#[derive(Clone, Debug, PartialEq)]
pub struct ShapeBuffer {
    pub kind: ShapeKind,
    pub count: u32,
    pub dropped: u32,
    pub capacity: u32,
    pub stride: u32,
    /// `capacity × stride` words of records; those past `count` are zero.
    pub records: Vec<u32>,
}

impl ShapeBuffer {
    /// An empty buffer for `capacity` records of `kind`. Refused, naming it,
    /// when the buffer would be larger than [`MAX_SHAPE_BUFFER_BYTES`].
    pub fn new(kind: ShapeKind, capacity: u32) -> Result<ShapeBuffer, String> {
        let stride = kind.words() as u32;
        let words = capacity as u64 * stride as u64;
        let bytes = (HEADER_WORDS as u64 + words) * 4;
        if bytes > MAX_SHAPE_BUFFER_BYTES {
            return Err(format!(
                "a {} buffer of capacity {capacity} takes {bytes} bytes, past the {MAX_SHAPE_BUFFER_BYTES}-byte limit",
                kind.name()
            ));
        }
        Ok(ShapeBuffer {
            kind,
            count: 0,
            dropped: 0,
            capacity,
            stride,
            records: vec![0; words as usize],
        })
    }

    /// Appends a record, or counts it dropped when the buffer is full.
    pub fn push(&mut self, words: &[u32]) {
        debug_assert_eq!(words.len(), self.kind.words());
        if self.count >= self.capacity {
            self.dropped += 1;
            return;
        }
        let at = self.count as usize * self.stride as usize;
        self.records[at..at + words.len()].copy_from_slice(words);
        self.count += 1;
    }

    /// Record `i`'s words, `stride` of them.
    pub fn record(&self, i: usize) -> &[u32] {
        let s = self.stride as usize;
        &self.records[i * s..(i + 1) * s]
    }

    /// The buffer as the viewer reads it: the header, then the records.
    pub fn to_words(&self) -> Vec<u32> {
        let mut out = vec![self.count, self.dropped, self.capacity, self.stride];
        out.extend_from_slice(&self.records);
        out
    }

    /// Reads a buffer of `kind`. Refused, naming it: a header too short, a
    /// stride shorter than this version's record, a count past the capacity,
    /// or records missing.
    pub fn from_words(kind: ShapeKind, w: &[u32]) -> Result<ShapeBuffer, String> {
        if w.len() < HEADER_WORDS {
            return Err(format!("a {} buffer's header is 4 words", kind.name()));
        }
        let (count, dropped, capacity, stride) = (w[0], w[1], w[2], w[3]);
        if (stride as usize) < kind.words() {
            return Err(format!(
                "a {} buffer's stride is {stride} words, shorter than a record's {}",
                kind.name(),
                kind.words()
            ));
        }
        if count > capacity {
            return Err(format!(
                "a {} buffer's count {count} is past its capacity {capacity}",
                kind.name()
            ));
        }
        // In u64, so a 32-bit `usize` (wasm32) never overflows; `need` then
        // fits in `usize`, since it's no more than the words in hand.
        let need = capacity as u64 * stride as u64;
        if ((w.len() - HEADER_WORDS) as u64) < need {
            return Err(format!(
                "a {} buffer holds {} words of records, not {need}",
                kind.name(),
                w.len() - HEADER_WORDS
            ));
        }
        let need = need as usize;
        Ok(ShapeBuffer {
            kind,
            count,
            dropped,
            capacity,
            stride,
            records: w[HEADER_WORDS..HEADER_WORDS + need].to_vec(),
        })
    }
}

/// `x` in [0, 1] as `unorm16`: ⌊0.5 + 65535 × min(1, max(0, x))⌋.
pub fn unorm16(x: f64) -> u16 {
    if x.is_nan() {
        return 0;
    }
    (0.5 + 65535.0 * x.clamp(0.0, 1.0)).floor() as u16
}

/// The four bytes of an `rgba8unorm` color from lanes in [0, 1].
pub fn rgba8(c: [f64; 4]) -> [u8; 4] {
    [unorm8(c[0]), unorm8(c[1]), unorm8(c[2]), unorm8(c[3])]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn billboard() -> Billboard {
        Billboard {
            anchor: [1.5, -2.25, 1.0e6],
            set: 7,
            row: 41,
            size: 0x4a00,
            unit: SizeUnit::GroundMeters,
            mode: Orientation::Fixed.code(),
            angles: [0.5, -0.25, 3.0],
            pivot: [unorm16(0.5), unorm16(0.0)],
            color: [255, 128, 0, 200],
            picture: Picture::GlyphRun(12),
            opacity: 90,
            visible: true,
            candidate: 3,
        }
    }

    #[test]
    fn a_billboard_round_trips_through_its_words() {
        let b = billboard();
        let w = b.to_words();
        assert_eq!(w[5], 0x4a00 | 2 << 16 | 3 << 24);
        assert_eq!(w[9], 0x0000_8000);
        assert_eq!(w[10], 0xc8_00_80_ff);
        assert_eq!(w[11], 0x8000_000c);
        assert_eq!(w[12], 90 | 1 << 8 | 3 << 16);
        assert_eq!(Billboard::from_words(&w).unwrap(), b);
        // A later minor version's longer record: the first 13 words read the same.
        let mut longer = w.to_vec();
        longer.extend([0xdead_beef, 1]);
        assert_eq!(Billboard::from_words(&longer).unwrap(), b);
    }

    #[test]
    fn a_decal_round_trips_through_its_words() {
        let d = Decal {
            center: [0.0, 10.0, -3.5],
            set: 2,
            row: 9,
            half_extents: [20.0, 5.0, 100.0],
            heading: 1.25,
            fill: Fill::Pattern(17),
            opacity: 255,
            visible: false,
            order: 513,
        };
        let w = d.to_words();
        assert_eq!(w[9], 17);
        assert_eq!(w[10], 255 | 1 << 9 | 513 << 16);
        assert_eq!(Decal::from_words(&w).unwrap(), d);
        let c = Decal {
            fill: Fill::Color([1, 2, 3, 4]),
            ..d
        };
        assert_eq!(Decal::from_words(&c.to_words()).unwrap(), c);
    }

    #[test]
    fn an_unknown_mode_is_kept_and_an_unknown_unit_refused() {
        let mut w = billboard().to_words();
        w[5] = (w[5] & 0x00ff_ffff) | 9 << 24;
        let b = Billboard::from_words(&w).unwrap();
        assert_eq!(Orientation::from_code(b.mode), None);
        w[5] = (w[5] & 0xff00_ffff) | 7 << 16;
        let e = Billboard::from_words(&w).unwrap_err();
        assert!(e.contains("size unit tag 7"), "{e}");
        let e = Billboard::from_words(&w[..12]).unwrap_err();
        assert!(e.contains("13 words at version 0.1, not 12"), "{e}");
    }

    #[test]
    fn a_full_buffer_counts_what_it_drops_and_reads_a_longer_stride() {
        let mut buf = ShapeBuffer::new(ShapeKind::Billboard, 1).unwrap();
        buf.push(&billboard().to_words());
        buf.push(&billboard().to_words());
        assert_eq!((buf.count, buf.dropped), (1, 1));
        let words = buf.to_words();
        assert_eq!(&words[..4], &[1, 1, 1, 13]);
        assert_eq!(
            ShapeBuffer::from_words(ShapeKind::Billboard, &words).unwrap(),
            buf
        );

        // A later minor version's stride of 16: a 0.1 reader reads its first 13 words.
        let mut wide = vec![1, 0, 1, 16];
        wide.extend(billboard().to_words());
        wide.extend([0, 0, 0]);
        let read = ShapeBuffer::from_words(ShapeKind::Billboard, &wide).unwrap();
        assert_eq!(Billboard::from_words(read.record(0)).unwrap(), billboard());

        let e = ShapeBuffer::from_words(ShapeKind::Decal, &[2, 0, 1, 11]).unwrap_err();
        assert!(e.contains("count 2 is past its capacity 1"), "{e}");
        let e = ShapeBuffer::from_words(ShapeKind::Decal, &[0, 0, 1, 10]).unwrap_err();
        assert!(e.contains("stride is 10 words"), "{e}");
        let e = ShapeBuffer::from_words(ShapeKind::Decal, &[0, 0, 1, 11, 0]).unwrap_err();
        assert!(e.contains("holds 1 words of records, not 11"), "{e}");
        // A capacity whose words overflow a 32-bit usize: refused by length, not wrapped.
        let e = ShapeBuffer::from_words(ShapeKind::Decal, &[0, 0, u32::MAX, u32::MAX]).unwrap_err();
        assert!(e.contains("not 18446744065119617025"), "{e}");
    }

    #[test]
    fn a_buffer_past_the_size_limit_is_refused() {
        // 13 words × 4 bytes × 2,581,109 records + the header is 134,217,684 bytes; one more is past 134,217,728.
        let most =
            ((MAX_SHAPE_BUFFER_BYTES / 4 - HEADER_WORDS as u64) / BILLBOARD_WORDS as u64) as u32;
        assert!(ShapeBuffer::new(ShapeKind::Billboard, most).is_ok());
        let e = ShapeBuffer::new(ShapeKind::Billboard, most + 1).unwrap_err();
        assert!(e.contains("past the 134217728-byte limit"), "{e}");
        let e = ShapeBuffer::new(ShapeKind::Decal, u32::MAX).unwrap_err();
        assert!(e.contains("capacity 4294967295"), "{e}");
    }
}
