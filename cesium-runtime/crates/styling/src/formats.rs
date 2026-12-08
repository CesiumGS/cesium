//! The attribute formats (the stage catalog's section 2, in this crate's
//! README): one value per element, in a fixed format per attribute, written
//! by `evaluate` and read by every content type's draws by element index.
//!
//! Every format is little-endian and padded to whole 32-bit words, so a GPU
//! kernel reads and writes it as `array<u32>`. The CPU form here is the
//! reference: it rounds a binary64 value into the format. A GPU executor
//! computes in float32 and rounds the same way; its tolerances are in the
//! README.

use crate::version::Version;

/// The attribute formats' version kind and version (`cr_version_of` with
/// `CR_VERSIONED_LAYOUT` and this name).
pub const ATTRIBUTES_LAYOUT: &str = "cesium-runtime:attributes";
/// The attribute formats' version.
pub const ATTRIBUTES_VERSION: Version = Version { major: 0, minor: 1 };

/// The largest finite binary16 value, 65,504.
pub const F16_MAX: f64 = 65504.0;
/// The binary16 bits that say "no value": the quiet NaN `0x7e00`. A reader
/// compares the bits, never the value (a GPU may assume no NaN).
pub const F16_NONE: u16 = 0x7e00;
/// The binary32 bits that say "no value": the quiet NaN `0x7fc00000`. A
/// reader loads the word as a `u32` and compares the bits before it reads
/// the word as a `float32`, so no NaN reaches a float operation.
pub const F32_NONE: u32 = 0x7fc0_0000;

/// An attribute: one output of a style, one format.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Attribute {
    /// One bit: whether the element is drawn.
    Show,
    /// `rgba8unorm`, linear-light, straight alpha.
    Color,
    /// `unorm8`.
    Opacity,
    /// `float16`, in the column's unit.
    Size,
    /// Three `float16` in meters, and a zero fourth.
    Offset,
    /// `float32`: the value the ramp table maps to a color.
    Ramp,
}

/// Every attribute, in the order of their codes.
pub const ATTRIBUTES: [Attribute; 6] = [
    Attribute::Show,
    Attribute::Color,
    Attribute::Opacity,
    Attribute::Size,
    Attribute::Offset,
    Attribute::Ramp,
];

impl Attribute {
    /// The style output's name, which is the attribute's.
    pub fn name(self) -> &'static str {
        match self {
            Attribute::Show => "show",
            Attribute::Color => "color",
            Attribute::Opacity => "opacity",
            Attribute::Size => "size",
            Attribute::Offset => "offset",
            Attribute::Ramp => "ramp",
        }
    }

    /// The attribute a style output names, if any.
    pub fn from_name(name: &str) -> Option<Attribute> {
        ATTRIBUTES.into_iter().find(|a| a.name() == name)
    }

    /// The attribute's code in a column header.
    pub fn code(self) -> u32 {
        self as u32
    }

    /// Bytes per element, before the column is padded to whole words. `Show`
    /// packs 32 elements in a word, so it has no whole byte count: `None`.
    pub fn bytes_per_element(self) -> Option<usize> {
        match self {
            Attribute::Show => None,
            Attribute::Color => Some(4),
            Attribute::Opacity => Some(1),
            Attribute::Size => Some(2),
            Attribute::Offset => Some(8),
            Attribute::Ramp => Some(4),
        }
    }

    /// The bytes a column of `rows` elements takes, padded to whole words.
    pub fn column_bytes(self, rows: usize) -> usize {
        let bytes = match self.bytes_per_element() {
            None => rows.div_ceil(32) * 4,
            Some(n) => rows * n,
        };
        bytes.div_ceil(4) * 4
    }
}

/// A size's unit (CS-1139). The style tree's unit names are `px`, `mm` and
/// `m`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum SizeUnit {
    /// Screen pixels.
    Pixels,
    /// Millimeters on paper, at the view's scale denominator.
    PaperMillimeters,
    /// Meters on the ground.
    GroundMeters,
}

impl SizeUnit {
    /// The tag in a column header and a billboard record.
    pub fn tag(self) -> u8 {
        match self {
            SizeUnit::Pixels => 0,
            SizeUnit::PaperMillimeters => 1,
            SizeUnit::GroundMeters => 2,
        }
    }
    /// The unit a tag names, if any.
    pub fn from_tag(tag: u8) -> Option<SizeUnit> {
        match tag {
            0 => Some(SizeUnit::Pixels),
            1 => Some(SizeUnit::PaperMillimeters),
            2 => Some(SizeUnit::GroundMeters),
            _ => None,
        }
    }
    /// The unit the style tree names, if it is a size's.
    pub fn from_tree_unit(unit: &str) -> Option<SizeUnit> {
        match unit {
            "px" => Some(SizeUnit::Pixels),
            "mm" => Some(SizeUnit::PaperMillimeters),
            "m" => Some(SizeUnit::GroundMeters),
            _ => None,
        }
    }
    /// The style tree's name for the unit.
    pub fn tree_unit(self) -> &'static str {
        match self {
            SizeUnit::Pixels => "px",
            SizeUnit::PaperMillimeters => "mm",
            SizeUnit::GroundMeters => "m",
        }
    }
}

/// A value of an attribute for one element, before it is rounded into the
/// format. `None` is the missing value (CS-1142), and so is a NaN size,
/// offset or ramp. A NaN lane of a color or an opacity isn't missing: it is
/// written 0 (`unorm8`).
#[derive(Clone, Debug, PartialEq)]
pub enum AttributeValue {
    Show(Option<bool>),
    Color(Option<[f64; 4]>),
    Opacity(Option<f64>),
    Size(Option<f64>),
    Offset(Option<[f64; 3]>),
    Ramp(Option<f64>),
}

/// An attribute column: the header's fields and the column's bytes.
#[derive(Clone, Debug, PartialEq)]
pub struct AttributeColumn {
    pub attribute: Attribute,
    /// The size's unit; `None` for every other attribute.
    pub unit: Option<SizeUnit>,
    pub rows: usize,
    /// `attribute.column_bytes(rows)` bytes, little-endian.
    pub bytes: Vec<u8>,
}

/// Rounds `x` into `unorm8` as WGSL's `pack4x8unorm` does for each lane:
/// ⌊0.5 + 255 × min(1, max(0, x))⌋. A NaN is 0: the catalog's rule for a
/// NaN lane of a color or an opacity. A GPU's float rules leave a NaN there
/// undefined (WGSL may assume none), so no vector holds one.
pub fn unorm8(x: f64) -> u8 {
    if x.is_nan() {
        return 0;
    }
    (0.5 + 255.0 * x.clamp(0.0, 1.0)).floor() as u8
}

/// A `unorm8` value as a number in [0, 1].
pub fn from_unorm8(q: u8) -> f64 {
    q as f64 / 255.0
}

/// Rounds `x` to binary16, to nearest with ties to even, from binary64 in one
/// step (no double rounding through binary32). A finite value past ±65,504,
/// or an infinity, saturates to ±65,504; a NaN is `F16_NONE`.
pub fn f16_bits(x: f64) -> u16 {
    if x.is_nan() {
        return F16_NONE;
    }
    let sign: u16 = if x.is_sign_negative() { 0x8000 } else { 0 };
    let a = x.abs();
    if a >= F16_MAX {
        return sign | 0x7bff;
    }
    // Binary16 has 10 fraction bits; its least normal is 2⁻¹⁴ and its least
    // subnormal 2⁻²⁴. The value in units of the result's last place is
    // a / 2^(e - 10) for a normal (e = ⌊log2 a⌋ ≥ −14) and a / 2⁻²⁴ below.
    let e = if a == 0.0 { -15 } else { exponent(a) };
    let ulp_exp = if e < -14 { -24 } else { e - 10 };
    let scaled = a * pow2(-ulp_exp);
    let q = round_half_even(scaled) as u32;
    // q may carry into the next binade (2048 units at a normal's ulp, 1024 at
    // the subnormal's); the bit pattern does that by itself.
    let bits = if ulp_exp == -24 {
        q
    } else {
        (((e + 15) as u32) << 10) + (q - 1024)
    };
    if bits >= 0x7c00 {
        return sign | 0x7bff;
    }
    sign | bits as u16
}

/// A binary16 value's bits as a number. `F16_NONE` and every other NaN give
/// NaN.
pub fn f16_value(bits: u16) -> f64 {
    let sign = if bits & 0x8000 != 0 { -1.0 } else { 1.0 };
    let exp = ((bits >> 10) & 0x1f) as i32;
    let frac = (bits & 0x3ff) as f64;
    match exp {
        0 => sign * frac * pow2(-24),
        31 if frac == 0.0 => sign * f64::INFINITY,
        31 => f64::NAN,
        _ => sign * (1024.0 + frac) * pow2(exp - 25),
    }
}

/// ⌊log2 a⌋ for a positive, finite `a`.
fn exponent(a: f64) -> i32 {
    let bits = a.to_bits();
    let e = ((bits >> 52) & 0x7ff) as i32;
    if e == 0 {
        // Binary64 subnormals are far below binary16's least subnormal.
        -1075
    } else {
        e - 1023
    }
}

/// 2ⁿ, exactly, for |n| < 1023.
fn pow2(n: i32) -> f64 {
    f64::from_bits(((n + 1023) as u64) << 52)
}

fn round_half_even(x: f64) -> f64 {
    let r = x.round();
    if (r - x).abs() == 0.5 && r % 2.0 != 0.0 {
        r - x.signum()
    } else {
        r
    }
}

impl AttributeColumn {
    /// Writes a column of `attribute` from one value per element, rounding
    /// each into the format. A missing value takes the attribute's default:
    /// shown, opaque white, opacity 1, size "no value" (`F16_NONE`, the
    /// viewer's default size), a zero offset, and ramp "no value"
    /// (`F32_NONE`, the ramp table's no-data color). A size, offset or ramp
    /// that is a NaN is missing too, a size below zero is zero, and a ramp
    /// past `float32`'s range saturates to ±3.4028235 × 10³⁸, as a size
    /// saturates to ±65,504.
    ///
    /// Refused, naming it: a value of another attribute, and a size without a
    /// unit (or a unit on any other attribute).
    pub fn write(
        attribute: Attribute,
        unit: Option<SizeUnit>,
        values: &[AttributeValue],
    ) -> Result<AttributeColumn, String> {
        if (attribute == Attribute::Size) != unit.is_some() {
            return Err(format!(
                "the {} column {} a unit",
                attribute.name(),
                if unit.is_some() { "takes no" } else { "needs" }
            ));
        }
        let rows = values.len();
        let mut bytes = vec![0u8; attribute.column_bytes(rows)];
        for (i, value) in values.iter().enumerate() {
            match (attribute, value) {
                (Attribute::Show, AttributeValue::Show(v)) => {
                    if v.unwrap_or(true) {
                        bytes[(i / 32) * 4 + (i % 32) / 8] |= 1 << (i % 8);
                    }
                }
                (Attribute::Color, AttributeValue::Color(v)) => {
                    let c = v.unwrap_or([1.0; 4]);
                    for (lane, x) in c.iter().enumerate() {
                        bytes[i * 4 + lane] = unorm8(*x);
                    }
                }
                (Attribute::Opacity, AttributeValue::Opacity(v)) => {
                    bytes[i] = unorm8(v.unwrap_or(1.0));
                }
                (Attribute::Size, AttributeValue::Size(v)) => {
                    let h = match v {
                        Some(x) if !x.is_nan() => f16_bits(if *x > 0.0 { *x } else { 0.0 }),
                        _ => F16_NONE,
                    };
                    bytes[i * 2..i * 2 + 2].copy_from_slice(&h.to_le_bytes());
                }
                (Attribute::Offset, AttributeValue::Offset(v)) => {
                    let o = match v {
                        Some(o) if o.iter().all(|x| !x.is_nan()) => *o,
                        _ => [0.0; 3],
                    };
                    for (lane, x) in o.iter().enumerate() {
                        let at = i * 8 + lane * 2;
                        bytes[at..at + 2].copy_from_slice(&f16_bits(*x).to_le_bytes());
                    }
                }
                (Attribute::Ramp, AttributeValue::Ramp(v)) => {
                    let bits = match v {
                        Some(x) if !x.is_nan() => {
                            (x.clamp(-f32::MAX as f64, f32::MAX as f64) as f32).to_bits()
                        }
                        _ => F32_NONE,
                    };
                    bytes[i * 4..i * 4 + 4].copy_from_slice(&bits.to_le_bytes());
                }
                (a, v) => {
                    return Err(format!(
                        "element {i} of the {} column holds a value of another attribute: {v:?}",
                        a.name()
                    ));
                }
            }
        }
        Ok(AttributeColumn {
            attribute,
            unit,
            rows,
            bytes,
        })
    }

    /// Element `i`'s value as the format holds it, decoded: what a viewer
    /// reads. A missing size or ramp reads as `None`.
    pub fn read(&self, i: usize) -> AttributeValue {
        let b = &self.bytes;
        let u16_at = |at: usize| u16::from_le_bytes([b[at], b[at + 1]]);
        match self.attribute {
            Attribute::Show => {
                AttributeValue::Show(Some(b[(i / 32) * 4 + (i % 32) / 8] & (1 << (i % 8)) != 0))
            }
            Attribute::Color => AttributeValue::Color(Some([
                from_unorm8(b[i * 4]),
                from_unorm8(b[i * 4 + 1]),
                from_unorm8(b[i * 4 + 2]),
                from_unorm8(b[i * 4 + 3]),
            ])),
            Attribute::Opacity => AttributeValue::Opacity(Some(from_unorm8(b[i]))),
            Attribute::Size => {
                let h = u16_at(i * 2);
                AttributeValue::Size((h != F16_NONE).then(|| f16_value(h)))
            }
            Attribute::Offset => AttributeValue::Offset(Some([
                f16_value(u16_at(i * 8)),
                f16_value(u16_at(i * 8 + 2)),
                f16_value(u16_at(i * 8 + 4)),
            ])),
            Attribute::Ramp => {
                let bits = u32::from_le_bytes([b[i * 4], b[i * 4 + 1], b[i * 4 + 2], b[i * 4 + 3]]);
                AttributeValue::Ramp((bits != F32_NONE).then(|| f32::from_bits(bits) as f64))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_unorm8_as_wgsl_packs_it() {
        assert_eq!(unorm8(0.0), 0);
        assert_eq!(unorm8(1.0), 255);
        assert_eq!(unorm8(-3.0), 0);
        assert_eq!(unorm8(7.0), 255);
        assert_eq!(unorm8(0.5), 128); // 127.5 + 0.5, floored
        assert_eq!(unorm8(0.5 / 255.0), 1); // a tie rounds up
        assert_eq!(unorm8(0.4999 / 255.0), 0);
        assert_eq!(unorm8(f64::NAN), 0);
    }

    #[test]
    fn rounds_binary16_to_nearest_even_in_one_step() {
        assert_eq!(f16_bits(0.0), 0x0000);
        assert_eq!(f16_bits(-0.0), 0x8000);
        assert_eq!(f16_bits(1.0), 0x3c00);
        assert_eq!(f16_bits(-2.0), 0xc000);
        assert_eq!(f16_bits(65504.0), 0x7bff);
        assert_eq!(f16_bits(1e9), 0x7bff);
        assert_eq!(f16_bits(f64::NEG_INFINITY), 0xfbff);
        assert_eq!(f16_bits(f64::NAN), F16_NONE);
        // 1 + 2⁻¹¹ is a tie between 1 and 1 + 2⁻¹⁰: to even, 1.
        assert_eq!(f16_bits(1.0 + 2f64.powi(-11)), 0x3c00);
        // 1 + 3 × 2⁻¹¹ is a tie between 1 + 2⁻¹⁰ and 1 + 2⁻⁹: to even, the second.
        assert_eq!(f16_bits(1.0 + 3.0 * 2f64.powi(-11)), 0x3c02);
        // Just above the tie rounds up: binary64 sees what binary32 would lose.
        assert_eq!(f16_bits(1.0 + 2f64.powi(-11) + 2f64.powi(-40)), 0x3c01);
        // The least subnormal, a half of it (a tie, to even: zero) and the least normal.
        assert_eq!(f16_bits(2f64.powi(-24)), 0x0001);
        assert_eq!(f16_bits(2f64.powi(-25)), 0x0000);
        assert_eq!(f16_bits(2f64.powi(-14)), 0x0400);
        // The largest subnormal rounds up into the least normal.
        assert_eq!(f16_bits(2f64.powi(-14) - 2f64.powi(-26)), 0x0400);
        // 2047.5 is a tie between 2047 and 2048 (in a binade whose ulp is 1).
        assert_eq!(f16_bits(2047.5), f16_bits(2048.0));
        for bits in [0x0001u16, 0x03ff, 0x0400, 0x3555, 0x7bff, 0x8001, 0xfbff] {
            assert_eq!(f16_bits(f16_value(bits)), bits, "{bits:#06x}");
        }
    }

    #[test]
    fn every_binary16_round_trips() {
        for bits in 0..=0xffffu16 {
            let x = f16_value(bits);
            if x.is_finite() {
                assert_eq!(f16_bits(x), bits, "{bits:#06x}");
            }
        }
    }

    #[test]
    fn writes_each_format_and_its_defaults() {
        let show = AttributeColumn::write(
            Attribute::Show,
            None,
            &(0..33)
                .map(|i| AttributeValue::Show(if i == 1 { None } else { Some(i % 2 == 0) }))
                .collect::<Vec<_>>(),
        )
        .unwrap();
        assert_eq!(show.bytes.len(), 8);
        assert_eq!(&show.bytes[..4], &0x5555_5557u32.to_le_bytes());
        assert_eq!(&show.bytes[4..], &1u32.to_le_bytes());

        let opacity = AttributeColumn::write(
            Attribute::Opacity,
            None,
            &[
                AttributeValue::Opacity(Some(0.0)),
                AttributeValue::Opacity(None),
            ],
        )
        .unwrap();
        assert_eq!(opacity.bytes, vec![0, 255, 0, 0]);

        let size = AttributeColumn::write(
            Attribute::Size,
            Some(SizeUnit::Pixels),
            &[
                AttributeValue::Size(Some(-1.0)),
                AttributeValue::Size(None),
                AttributeValue::Size(Some(f64::NAN)),
            ],
        )
        .unwrap();
        assert_eq!(size.read(0), AttributeValue::Size(Some(0.0)));
        assert_eq!(size.read(1), AttributeValue::Size(None));
        assert_eq!(size.read(2), AttributeValue::Size(None));
        assert_eq!(size.bytes.len(), 8);

        let ramp = AttributeColumn::write(
            Attribute::Ramp,
            None,
            &[
                AttributeValue::Ramp(Some(0.1)),
                AttributeValue::Ramp(None),
                AttributeValue::Ramp(Some(f64::NEG_INFINITY)),
                AttributeValue::Ramp(Some(f64::NAN)),
            ],
        )
        .unwrap();
        assert_eq!(ramp.read(0), AttributeValue::Ramp(Some(0.1f32 as f64)));
        assert_eq!(&ramp.bytes[4..8], &F32_NONE.to_le_bytes());
        assert_eq!(ramp.read(2), AttributeValue::Ramp(Some(-f32::MAX as f64)));
        assert_eq!(&ramp.bytes[12..], &F32_NONE.to_le_bytes());
    }

    #[test]
    fn refuses_a_unit_where_it_does_not_belong_and_a_wrong_value() {
        let e = AttributeColumn::write(Attribute::Size, None, &[]).unwrap_err();
        assert!(e.contains("size column needs a unit"), "{e}");
        let e = AttributeColumn::write(Attribute::Ramp, Some(SizeUnit::Pixels), &[]).unwrap_err();
        assert!(e.contains("takes no"), "{e}");
        let e = AttributeColumn::write(Attribute::Opacity, None, &[AttributeValue::Show(None)])
            .unwrap_err();
        assert!(e.contains("element 0 of the opacity column"), "{e}");
    }
}
