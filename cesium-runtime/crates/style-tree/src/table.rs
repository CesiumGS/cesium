//! Feature tables and columns: what the evaluator reads and returns.
//!
//! A column is typed: floats as `f64` lanes (a `float3` column holds three
//! values per feature, interleaved), ints, a bit set for bools, and string
//! ids into the table's one dictionary. A column whose values may be missing
//! carries a validity bit set, one bit per feature, set where the value is
//! present.

/// A bit set, one bit per feature, in 64-bit words.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct BitSet {
    words: Vec<u64>,
    len: usize,
}

impl BitSet {
    /// `len` bits, all clear.
    pub fn new(len: usize) -> BitSet {
        BitSet {
            words: vec![0; len.div_ceil(64)],
            len,
        }
    }
    /// `len` bits, all set.
    pub fn full(len: usize) -> BitSet {
        let mut b = BitSet {
            words: vec![u64::MAX; len.div_ceil(64)],
            len,
        };
        b.trim();
        b
    }
    pub fn from_bools(bits: &[bool]) -> BitSet {
        let mut b = BitSet::new(bits.len());
        for (i, &x) in bits.iter().enumerate() {
            b.set(i, x);
        }
        b
    }
    fn trim(&mut self) {
        let rem = self.len % 64;
        if rem != 0
            && let Some(last) = self.words.last_mut()
        {
            *last &= (1u64 << rem) - 1;
        }
    }
    pub fn len(&self) -> usize {
        self.len
    }
    pub fn is_empty(&self) -> bool {
        self.len == 0
    }
    pub fn get(&self, i: usize) -> bool {
        i < self.len && (self.words[i / 64] >> (i % 64)) & 1 == 1
    }
    pub fn set(&mut self, i: usize, value: bool) {
        assert!(i < self.len, "bit {i} of {}", self.len);
        if value {
            self.words[i / 64] |= 1 << (i % 64);
        } else {
            self.words[i / 64] &= !(1 << (i % 64));
        }
    }
    pub fn words(&self) -> &[u64] {
        &self.words
    }
    /// Word by word: `f` on each pair of words.
    pub fn zip(&self, other: &BitSet, f: impl Fn(u64, u64) -> u64) -> BitSet {
        assert_eq!(self.len, other.len);
        let mut b = BitSet {
            words: self
                .words
                .iter()
                .zip(&other.words)
                .map(|(&a, &c)| f(a, c))
                .collect(),
            len: self.len,
        };
        b.trim();
        b
    }
    pub fn not(&self) -> BitSet {
        let mut b = BitSet {
            words: self.words.iter().map(|w| !w).collect(),
            len: self.len,
        };
        b.trim();
        b
    }
    /// The bits as 32-bit words, low bit first: what a GPU reads.
    pub fn to_u32_words(&self) -> Vec<u32> {
        let mut out = Vec::with_capacity(self.words.len() * 2);
        for w in &self.words {
            out.push(*w as u32);
            out.push((*w >> 32) as u32);
        }
        out.truncate(self.len.div_ceil(32).max(1));
        out
    }
}

/// A column's values.
#[derive(Clone, Debug, PartialEq)]
pub enum ColumnData {
    /// `lanes` values per feature, interleaved.
    Float {
        lanes: u8,
        values: Vec<f64>,
    },
    Int(Vec<i32>),
    Bool(BitSet),
    /// Ids into the table's dictionary.
    Str(Vec<u32>),
}

/// A column: its values and, where they may be missing, which are present.
#[derive(Clone, Debug, PartialEq)]
pub struct Column {
    pub data: ColumnData,
    pub valid: Option<BitSet>,
}

impl Column {
    pub fn floats(values: Vec<f64>) -> Column {
        Column {
            data: ColumnData::Float { lanes: 1, values },
            valid: None,
        }
    }
    pub fn vectors(lanes: u8, values: Vec<f64>) -> Column {
        Column {
            data: ColumnData::Float { lanes, values },
            valid: None,
        }
    }
    pub fn ints(values: Vec<i32>) -> Column {
        Column {
            data: ColumnData::Int(values),
            valid: None,
        }
    }
    pub fn bools(values: &[bool]) -> Column {
        Column {
            data: ColumnData::Bool(BitSet::from_bools(values)),
            valid: None,
        }
    }
    pub fn strings(ids: Vec<u32>) -> Column {
        Column {
            data: ColumnData::Str(ids),
            valid: None,
        }
    }
    /// The same column, with `present` saying which values are there.
    pub fn with_validity(mut self, present: &[bool]) -> Column {
        self.valid = Some(BitSet::from_bools(present));
        self
    }
    /// Features in the column.
    pub fn rows(&self) -> usize {
        match &self.data {
            ColumnData::Float { lanes, values } => values.len() / (*lanes as usize).max(1),
            ColumnData::Int(v) => v.len(),
            ColumnData::Bool(b) => b.len(),
            ColumnData::Str(v) => v.len(),
        }
    }
    /// Whether feature `i`'s value is present.
    pub fn present(&self, i: usize) -> bool {
        self.valid.as_ref().is_none_or(|v| v.get(i))
    }
}

/// A content's feature table: named columns of one length, and the
/// dictionary every string column's ids index.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct FeatureTable {
    pub rows: usize,
    pub columns: Vec<(String, Column)>,
    pub strings: Vec<String>,
}

/// The id a string has in no dictionary: it equals no feature's string.
pub const NO_STRING: u32 = u32::MAX;

impl FeatureTable {
    pub fn new(rows: usize) -> FeatureTable {
        FeatureTable {
            rows,
            ..FeatureTable::default()
        }
    }
    /// Adds a column, refusing one of another length.
    pub fn with(mut self, name: &str, column: Column) -> FeatureTable {
        assert_eq!(
            column.rows(),
            self.rows,
            "column '{name}' has {} rows, not {}",
            column.rows(),
            self.rows
        );
        self.columns.push((name.to_string(), column));
        self
    }
    pub fn column(&self, name: &str) -> Option<&Column> {
        self.columns.iter().find(|(n, _)| n == name).map(|(_, c)| c)
    }
    /// The id of `s` in the dictionary, or `NO_STRING`.
    pub fn string_id(&self, s: &str) -> u32 {
        self.strings
            .iter()
            .position(|x| x == s)
            .map_or(NO_STRING, |i| i as u32)
    }
    /// Interns `s`, giving its id.
    pub fn intern(&mut self, s: &str) -> u32 {
        match self.strings.iter().position(|x| x == s) {
            Some(i) => i as u32,
            None => {
                self.strings.push(s.to_string());
                (self.strings.len() - 1) as u32
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sets_and_reads_bits_past_one_word() {
        let mut b = BitSet::new(70);
        b.set(0, true);
        b.set(69, true);
        assert!(b.get(0) && b.get(69) && !b.get(1) && !b.get(70));
        assert!(!b.not().get(69));
        assert_eq!(b.not().words()[1], (1u64 << 6) - 1 - (1 << 5));
        assert_eq!(BitSet::full(3).words(), &[7]);
        assert_eq!(b.to_u32_words(), vec![1, 0, 1 << 5]);
    }

    #[test]
    fn interns_strings_once() {
        let mut t = FeatureTable::new(0);
        assert_eq!(t.intern("a"), 0);
        assert_eq!(t.intern("b"), 1);
        assert_eq!(t.intern("a"), 0);
        assert_eq!(t.string_id("c"), NO_STRING);
    }
}
