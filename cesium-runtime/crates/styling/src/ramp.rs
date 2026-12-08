//! The ramp table (the stage catalog's section 5, in this crate's README):
//! the one stage function a viewer runs per fragment
//! (`docs/design/styling-pipeline.md`, section 10.4 (a)). `evaluate` writes a
//! per-vertex `ramp` word; the viewer turns it into two values per vertex, a
//! validity and the value times that validity, interpolates both across a
//! triangle, and samples this table at each fragment where the validity is
//! at least a half. Nearest filtering gives bands.
//!
//! No NaN reaches a float operation on the GPU: the vertex stage reads the
//! word as a `u32` and compares it with the "no value" bits before it reads
//! the word as a `float32`.

use crate::formats::{F32_NONE, from_unorm8, unorm8};
use crate::version::Version;

/// The ramp table's version kind.
pub const RAMP_LAYOUT: &str = "cesium-runtime:ramp";
/// The ramp table's version.
pub const RAMP_VERSION: Version = Version { major: 0, minor: 1 };
/// The most entries a ramp table has.
pub const MAX_RAMP_ENTRIES: usize = 256;
/// Words in a ramp table's header at version 0.1. Word 0 holds the header's
/// length, so a reader built for 0.1 finds the entries of a later 0.n,
/// whose header may be longer.
pub const RAMP_HEADER_WORDS: usize = 5;
/// A fragment whose interpolated validity is below this gives the no-data
/// color.
pub const RAMP_VALID_AT: f64 = 0.5;

/// How the table is read between entries.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum RampFilter {
    /// The entry whose band holds the value: bands.
    Nearest,
    /// Linear between the two entries around the value, in linear light.
    Linear,
}

/// What a value outside the domain gives.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum RampOutside {
    /// The nearest end's color.
    Clamp,
    /// The no-data color.
    NoData,
}

/// A ramp table at version 0.1. Words:
///
/// | Word | Field |
/// | --- | --- |
/// | 0 | the header's length H in words: 5 at version 0.1 |
/// | 1 | the domain's low end: `float32` |
/// | 2 | the domain's high end: `float32`, above the low end |
/// | 3 | bits 0–15 entry count N (2 to 256); bit 16 set for linear filtering; bit 17 set when outside the domain is no data; bits 18–31 zero |
/// | 4 | the no-data color: `rgba8unorm` |
/// | H to H + N − 1 | the entries: `rgba8unorm`, linear-light, straight alpha (byte 0 red) |
///
/// A viewer may load the entries into an N × 1 `rgba8unorm` texture.
#[derive(Clone, Debug, PartialEq)]
pub struct RampTable {
    pub domain: [f32; 2],
    pub filter: RampFilter,
    pub outside: RampOutside,
    pub no_data: [u8; 4],
    pub entries: Vec<[u8; 4]>,
}

impl RampTable {
    /// A table from its entries. Refused, naming it: fewer than 2 or more
    /// than `MAX_RAMP_ENTRIES` entries, and a domain whose ends aren't finite
    /// and increasing.
    pub fn new(
        domain: [f32; 2],
        filter: RampFilter,
        outside: RampOutside,
        no_data: [u8; 4],
        entries: Vec<[u8; 4]>,
    ) -> Result<RampTable, String> {
        if !(2..=MAX_RAMP_ENTRIES).contains(&entries.len()) {
            return Err(format!(
                "a ramp table has 2 to {MAX_RAMP_ENTRIES} entries, not {}",
                entries.len()
            ));
        }
        if !(domain[0].is_finite() && domain[1].is_finite() && domain[0] < domain[1]) {
            return Err(format!(
                "a ramp's domain {} to {} isn't finite and increasing",
                domain[0], domain[1]
            ));
        }
        Ok(RampTable {
            domain,
            filter,
            outside,
            no_data,
            entries,
        })
    }

    /// A table of `n` entries from color stops: `(value, [r, g, b, a])` in
    /// increasing value, colors linear-light with straight alpha, colored
    /// linearly between stops (a MapLibre `interpolate` with `linear`). The
    /// domain runs from the first stop to the last. Linear tables put entry
    /// k at the value k / (n − 1) along the domain; nearest tables put it at
    /// the middle of band k, (k + ½) / n along. Refused, naming it: fewer
    /// than two stops, stops not strictly increasing, and what `new` refuses.
    pub fn from_stops(
        stops: &[(f64, [f64; 4])],
        n: usize,
        filter: RampFilter,
        outside: RampOutside,
        no_data: [u8; 4],
    ) -> Result<RampTable, String> {
        if stops.len() < 2 {
            return Err(format!(
                "a ramp needs two stops or more, not {}",
                stops.len()
            ));
        }
        // The negated test is deliberate: a NaN stop fails `<` and is refused too.
        #[allow(clippy::neg_cmp_op_on_partial_ord)]
        if let Some(w) = stops.windows(2).find(|w| !(w[0].0 < w[1].0)) {
            return Err(format!(
                "a ramp's stops increase strictly: {} is followed by {}",
                w[0].0, w[1].0
            ));
        }
        if !(2..=MAX_RAMP_ENTRIES).contains(&n) {
            return Err(format!(
                "a ramp table has 2 to {MAX_RAMP_ENTRIES} entries, not {n}"
            ));
        }
        let (lo, hi) = (stops[0].0, stops[stops.len() - 1].0);
        let entries = (0..n)
            .map(|k| {
                let t = match filter {
                    RampFilter::Linear => k as f64 / (n - 1) as f64,
                    RampFilter::Nearest => (k as f64 + 0.5) / n as f64,
                };
                let v = lo + (hi - lo) * t;
                let s = stops
                    .windows(2)
                    .find(|w| v <= w[1].0)
                    .unwrap_or(&stops[stops.len() - 2..]);
                let f = ((v - s[0].0) / (s[1].0 - s[0].0)).clamp(0.0, 1.0);
                let mut c = [0u8; 4];
                for (lane, out) in c.iter_mut().enumerate() {
                    *out = unorm8(s[0].1[lane] + (s[1].1[lane] - s[0].1[lane]) * f);
                }
                c
            })
            .collect();
        RampTable::new([lo as f32, hi as f32], filter, outside, no_data, entries)
    }

    /// The table as a viewer reads it: the header, then the entries.
    pub fn to_words(&self) -> Vec<u32> {
        let flags = self.entries.len() as u32
            | ((self.filter == RampFilter::Linear) as u32) << 16
            | ((self.outside == RampOutside::NoData) as u32) << 17;
        let mut out = vec![
            RAMP_HEADER_WORDS as u32,
            self.domain[0].to_bits(),
            self.domain[1].to_bits(),
            flags,
            u32::from_le_bytes(self.no_data),
        ];
        out.extend(self.entries.iter().map(|e| u32::from_le_bytes(*e)));
        out
    }

    /// Reads a table, taking the header's length from word 0 (a later 0.n's
    /// header may be longer). Refused, naming it: a header shorter than
    /// version 0.1's, a short table, and what `new` refuses.
    pub fn from_words(w: &[u32]) -> Result<RampTable, String> {
        if w.len() < RAMP_HEADER_WORDS || (w[0] as usize) < RAMP_HEADER_WORDS {
            return Err(format!(
                "a ramp table's header is {RAMP_HEADER_WORDS} words or more"
            ));
        }
        let h = w[0] as usize;
        let n = (w[3] & 0xffff) as usize;
        if (w.len() as u64) < h as u64 + n as u64 {
            return Err(format!(
                "a ramp table of {n} entries is {} words, not {}",
                h as u64 + n as u64,
                w.len()
            ));
        }
        RampTable::new(
            [f32::from_bits(w[1]), f32::from_bits(w[2])],
            if w[3] & 1 << 16 != 0 {
                RampFilter::Linear
            } else {
                RampFilter::Nearest
            },
            if w[3] & 1 << 17 != 0 {
                RampOutside::NoData
            } else {
                RampOutside::Clamp
            },
            w[4].to_le_bytes(),
            w[h..h + n].iter().map(|e| e.to_le_bytes()).collect(),
        )
    }

    /// The color at one `ramp` word, for a point or at a vertex: its
    /// varying, sampled as a fragment.
    pub fn sample_word(&self, word: u32) -> [f64; 4] {
        self.sample_fragment(RampVarying::of_word(word))
    }

    /// The color of a fragment from its interpolated varying, each lane in
    /// [0, 1]: the stage function every viewer runs per fragment, and its
    /// reference. A validity below a half (`RAMP_VALID_AT`) gives the no-data
    /// color; otherwise the value is the weighted value over the validity,
    /// and `lookup` maps it.
    pub fn sample_fragment(&self, v: RampVarying) -> [f64; 4] {
        // The negated test is deliberate: a NaN validity takes the no-data color.
        #[allow(clippy::neg_cmp_op_on_partial_ord)]
        if !(v.validity >= RAMP_VALID_AT) {
            return self.no_data.map(from_unorm8);
        }
        self.lookup(v.weighted / v.validity)
    }

    /// The color at a value, each lane in [0, 1]. t = (value − low) / (high
    /// − low). Outside [0, 1], `Clamp` clamps t and `NoData` gives the
    /// no-data color. Nearest: entry min(⌊t N⌋, N − 1). Linear: x = t (N −
    /// 1), i = min(⌊x⌋, N − 2), the entries i and i + 1 mixed by x − i. A NaN
    /// gives the no-data color here; no executor passes one.
    pub fn lookup(&self, value: f64) -> [f64; 4] {
        let no_data = self.no_data.map(from_unorm8);
        if value.is_nan() {
            return no_data;
        }
        let (lo, hi) = (self.domain[0] as f64, self.domain[1] as f64);
        let mut t = (value - lo) / (hi - lo);
        if !(0.0..=1.0).contains(&t) {
            match self.outside {
                RampOutside::NoData => return no_data,
                RampOutside::Clamp => t = t.clamp(0.0, 1.0),
            }
        }
        let n = self.entries.len();
        let entry = |i: usize| self.entries[i].map(from_unorm8);
        match self.filter {
            RampFilter::Nearest => entry(((t * n as f64).floor() as usize).min(n - 1)),
            RampFilter::Linear => {
                let x = t * (n - 1) as f64;
                let i = (x.floor() as usize).min(n - 2);
                let f = x - i as f64;
                let (a, b) = (entry(i), entry(i + 1));
                [0, 1, 2, 3].map(|k| a[k] + (b[k] - a[k]) * f)
            }
        }
    }

    /// The texture coordinate of `value` in an N × 1 texture of the entries,
    /// with clamp-to-edge addressing, for a viewer that filters in hardware:
    /// u = t for nearest filtering, and u = (t (N − 1) + ½) / N for linear,
    /// so that t = 0 and t = 1 land on the first and last texels' centers.
    /// `None` where `lookup` gives the no-data color.
    pub fn texture_u(&self, value: f64) -> Option<f64> {
        if value.is_nan() {
            return None;
        }
        let (lo, hi) = (self.domain[0] as f64, self.domain[1] as f64);
        let mut t = (value - lo) / (hi - lo);
        if !(0.0..=1.0).contains(&t) {
            match self.outside {
                RampOutside::NoData => return None,
                RampOutside::Clamp => t = t.clamp(0.0, 1.0),
            }
        }
        let n = self.entries.len() as f64;
        Some(match self.filter {
            RampFilter::Nearest => t,
            RampFilter::Linear => (t * (n - 1.0) + 0.5) / n,
        })
    }
}

/// What a vertex or a point passes to the rasterizer for the ramp: its
/// validity, 1 or 0, and its value times that validity. Both interpolate
/// across a triangle like any varying, and neither is ever a NaN.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RampVarying {
    /// The value times the validity: 0 where the value is missing.
    pub weighted: f64,
    /// 1 where the value is present, 0 where it is missing.
    pub validity: f64,
}

impl RampVarying {
    /// The varying of one `ramp` word, as the vertex stage makes it: it reads
    /// the word as a `u32`, and a word that is the "no value" bits
    /// (`F32_NONE`) has validity 0 and weighted value 0. Only then is the
    /// word read as a `float32`. (A GPU executor never writes another NaN, since the attribute
    /// write (`AttributeColumn`'s, in `formats.rs`) turns a missing or NaN
    /// `ramp` value into `F32_NONE`; the CPU form takes any NaN as missing.)
    pub fn of_word(word: u32) -> RampVarying {
        let value = f32::from_bits(word);
        if word == F32_NONE || value.is_nan() {
            RampVarying {
                weighted: 0.0,
                validity: 0.0,
            }
        } else {
            RampVarying {
                weighted: value as f64,
                validity: 1.0,
            }
        }
    }

    /// The varying at barycentric weights `b` (summing to 1) across a
    /// triangle whose vertices' varyings are `v`.
    pub fn interpolate(v: [RampVarying; 3], b: [f64; 3]) -> RampVarying {
        RampVarying {
            weighted: v[0].weighted * b[0] + v[1].weighted * b[1] + v[2].weighted * b[2],
            validity: v[0].validity * b[0] + v[1].validity * b[1] + v[2].validity * b[2],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const BLACK_TO_WHITE: [(f64, [f64; 4]); 2] = [(0.0, [0.0, 0.0, 0.0, 1.0]), (100.0, [1.0; 4])];

    #[test]
    fn a_linear_ramp_from_stops_runs_end_to_end() {
        let r = RampTable::from_stops(
            &BLACK_TO_WHITE,
            3,
            RampFilter::Linear,
            RampOutside::Clamp,
            [0; 4],
        )
        .unwrap();
        assert_eq!(
            r.entries,
            vec![[0, 0, 0, 255], [128, 128, 128, 255], [255; 4]]
        );
        assert_eq!(r.lookup(0.0), [0.0, 0.0, 0.0, 1.0]);
        assert_eq!(r.lookup(100.0), [1.0; 4]);
        assert_eq!(r.lookup(-5.0), [0.0, 0.0, 0.0, 1.0]);
        let mid = r.lookup(25.0)[0];
        assert!((mid - 64.0 / 255.0).abs() < 1e-12, "{mid}");
    }

    #[test]
    fn a_nearest_ramp_gives_bands_and_no_data() {
        let r = RampTable::from_stops(
            &BLACK_TO_WHITE,
            4,
            RampFilter::Nearest,
            RampOutside::NoData,
            [255, 0, 255, 255],
        )
        .unwrap();
        // Band centers at 12.5, 37.5, 62.5 and 87.5.
        assert_eq!(r.entries[0], [32, 32, 32, 255]);
        assert_eq!(r.lookup(24.0), r.lookup(1.0));
        assert_ne!(r.lookup(26.0), r.lookup(24.0));
        assert_eq!(r.lookup(100.0)[0], 223.0 / 255.0);
        assert_eq!(r.lookup(100.5), [1.0, 0.0, 1.0, 1.0]);
        assert_eq!(r.sample_word(F32_NONE), [1.0, 0.0, 1.0, 1.0]);
        assert_eq!(r.sample_word(30.0f32.to_bits()), r.lookup(30.0));
    }

    #[test]
    fn a_missing_vertex_gives_no_data_where_its_weight_passes_a_half() {
        let r = RampTable::from_stops(
            &BLACK_TO_WHITE,
            3,
            RampFilter::Linear,
            RampOutside::Clamp,
            [9, 9, 9, 9],
        )
        .unwrap();
        let v = [
            RampVarying::of_word(20.0f32.to_bits()),
            RampVarying::of_word(60.0f32.to_bits()),
            RampVarying::of_word(F32_NONE),
        ];
        assert_eq!(
            v[2],
            RampVarying {
                weighted: 0.0,
                validity: 0.0
            }
        );
        // Away from the missing vertex: the present ones' values, weighted.
        let f = RampVarying::interpolate(v, [0.5, 0.25, 0.25]);
        assert_eq!((f.weighted, f.validity), (25.0, 0.75));
        assert_eq!(r.sample_fragment(f), r.lookup(25.0 / 0.75));
        // Near it: no data.
        let f = RampVarying::interpolate(v, [0.25, 0.125, 0.625]);
        assert_eq!(r.sample_fragment(f), [9.0 / 255.0; 4]);
        // A whole triangle of present values interpolates as usual.
        let all = [v[0], v[1], RampVarying::of_word(100.0f32.to_bits())];
        let f = RampVarying::interpolate(all, [0.25, 0.25, 0.5]);
        assert_eq!(r.sample_fragment(f), r.lookup(70.0));
    }

    #[test]
    fn hardware_texture_coordinates_land_on_texel_centers() {
        let lin = RampTable::from_stops(
            &BLACK_TO_WHITE,
            4,
            RampFilter::Linear,
            RampOutside::NoData,
            [0; 4],
        )
        .unwrap();
        assert_eq!(lin.texture_u(0.0), Some(0.125));
        assert_eq!(lin.texture_u(100.0), Some(0.875));
        assert_eq!(lin.texture_u(101.0), None);
        let near = RampTable::from_stops(
            &BLACK_TO_WHITE,
            4,
            RampFilter::Nearest,
            RampOutside::Clamp,
            [0; 4],
        )
        .unwrap();
        assert_eq!(near.texture_u(150.0), Some(1.0));
    }

    #[test]
    fn a_table_round_trips_and_bad_ones_are_refused() {
        let r = RampTable::from_stops(
            &BLACK_TO_WHITE,
            5,
            RampFilter::Linear,
            RampOutside::NoData,
            [1, 2, 3, 4],
        )
        .unwrap();
        let w = r.to_words();
        assert_eq!((w[0], w[3]), (5, 5 | 1 << 16 | 1 << 17));
        assert_eq!(RampTable::from_words(&w).unwrap(), r);
        let e = RampTable::from_words(&w[..9]).unwrap_err();
        assert!(e.contains("is 10 words, not 9"), "{e}");
        // A later 0.n's longer header: the entries start where word 0 says.
        let mut longer = w.clone();
        longer[0] = 7;
        longer.splice(5..5, [0xdead, 0xbeef]);
        assert_eq!(RampTable::from_words(&longer).unwrap(), r);
        let mut short = w.clone();
        short[0] = 4;
        let e = RampTable::from_words(&short).unwrap_err();
        assert!(e.contains("header is 5 words or more"), "{e}");
        let e = RampTable::from_stops(
            &BLACK_TO_WHITE[..1],
            4,
            RampFilter::Linear,
            RampOutside::Clamp,
            [0; 4],
        )
        .unwrap_err();
        assert!(e.contains("two stops"), "{e}");
        let e = RampTable::from_stops(
            &[(1.0, [0.0; 4]), (1.0, [1.0; 4])],
            4,
            RampFilter::Linear,
            RampOutside::Clamp,
            [0; 4],
        )
        .unwrap_err();
        assert!(e.contains("increase strictly"), "{e}");
        let e = RampTable::new(
            [0.0, 1.0],
            RampFilter::Linear,
            RampOutside::Clamp,
            [0; 4],
            vec![[0; 4]; 257],
        )
        .unwrap_err();
        assert!(e.contains("not 257"), "{e}");
        let e = RampTable::new(
            [1.0, 1.0],
            RampFilter::Linear,
            RampOutside::Clamp,
            [0; 4],
            vec![[0; 4]; 2],
        )
        .unwrap_err();
        assert!(e.contains("finite and increasing"), "{e}");
    }
}
