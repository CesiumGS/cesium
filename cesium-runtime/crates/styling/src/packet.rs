//! Columns in one byte buffer: how a job's input and result cross a boundary
//! that carries only bytes (the WebAssembly module's memory, a C caller's
//! buffer). A packet is a table of plain columns, each a run of one number
//! type, and nothing else: no names, no nesting, no pointers. Which column is
//! which is the job's contract, by position.
//!
//! Layout, little-endian throughout, every column 8-byte aligned:
//!
//! ```text
//! u32 magic "CRP1"   u32 column count (at most 64)
//! per column, 16 bytes:  u32 kind (1 u8, 2 u32, 3 f32, 4 f64)
//!                        u32 length in elements   u32 byte offset from the start   u32 0
//! the columns' bytes, each starting at a multiple of 8
//! ```

use std::fmt;

/// "CRP1", read as a little-endian `u32`.
const MAGIC: u32 = u32::from_le_bytes(*b"CRP1");
/// The most columns a packet has.
pub const MAX_COLUMNS: usize = 64;
/// The most bytes a packet holds: 256 MiB, far under the 4 GiB its 32-bit
/// offsets can name and a WebAssembly module's memory can hold. A job's
/// result over it is refused, not written; the text jobs' caps keep theirs
/// under it (`text_jobs.rs` asserts it).
pub const MAX_PACKET_BYTES: usize = 1 << 28;

/// A column's number type.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    U8 = 1,
    U32 = 2,
    F32 = 3,
    F64 = 4,
}

impl Kind {
    fn from_code(code: u32) -> Option<Self> {
        match code {
            1 => Some(Self::U8),
            2 => Some(Self::U32),
            3 => Some(Self::F32),
            4 => Some(Self::F64),
            _ => None,
        }
    }

    /// The size of one element, in bytes.
    pub const fn size(self) -> usize {
        match self {
            Self::U8 => 1,
            Self::U32 | Self::F32 => 4,
            Self::F64 => 8,
        }
    }
}

/// Why a packet was refused.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PacketError(pub &'static str);

impl fmt::Display for PacketError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.0)
    }
}

impl std::error::Error for PacketError {}

/// A packet being read: its columns are checked once, when it is parsed.
pub struct Reader<'a> {
    bytes: &'a [u8],
    columns: Vec<(Kind, usize, usize)>,
}

impl<'a> Reader<'a> {
    /// Checks the table: the magic, a count within the limit, a known kind
    /// for each column, and each column's bytes inside the packet.
    pub fn parse(bytes: &'a [u8]) -> Result<Self, PacketError> {
        let word = |at: usize| -> Option<u32> {
            Some(u32::from_le_bytes(
                bytes.get(at..at.checked_add(4)?)?.try_into().ok()?,
            ))
        };
        if word(0) != Some(MAGIC) {
            return Err(PacketError("the packet doesn't start with its magic"));
        }
        let count = word(4).ok_or(PacketError("the packet is shorter than its header"))? as usize;
        if count > MAX_COLUMNS {
            return Err(PacketError("the packet has too many columns"));
        }
        let mut columns = Vec::with_capacity(count);
        for i in 0..count {
            let at = 8 + 16 * i;
            let (kind, len, offset) = match (word(at), word(at + 4), word(at + 8)) {
                (Some(k), Some(l), Some(o)) => (k, l as usize, o as usize),
                _ => return Err(PacketError("the packet is shorter than its column table")),
            };
            let kind = Kind::from_code(kind).ok_or(PacketError("a column has an unknown kind"))?;
            let end = len
                .checked_mul(kind.size())
                .and_then(|n| n.checked_add(offset))
                .ok_or(PacketError("a column's extent overflows"))?;
            if end > bytes.len() {
                return Err(PacketError("a column runs past the packet's end"));
            }
            columns.push((kind, len, offset));
        }
        Ok(Self { bytes, columns })
    }

    /// How many columns there are.
    pub fn len(&self) -> usize {
        self.columns.len()
    }

    /// Whether there are none.
    pub fn is_empty(&self) -> bool {
        self.columns.is_empty()
    }

    fn column(&self, index: usize, kind: Kind) -> Result<&'a [u8], PacketError> {
        let &(have, len, offset) = self
            .columns
            .get(index)
            .ok_or(PacketError("the packet has too few columns"))?;
        if have != kind {
            return Err(PacketError("a column has the wrong number type"));
        }
        Ok(&self.bytes[offset..offset + len * kind.size()])
    }

    /// Column `index`, which must be bytes.
    pub fn bytes(&self, index: usize) -> Result<&'a [u8], PacketError> {
        self.column(index, Kind::U8)
    }

    /// Column `index`, which must be `u32`s.
    pub fn u32s(&self, index: usize) -> Result<Vec<u32>, PacketError> {
        Ok(self
            .column(index, Kind::U32)?
            .as_chunks::<4>()
            .0
            .iter()
            .map(|c| u32::from_le_bytes(*c))
            .collect())
    }

    /// Column `index`, which must be `f32`s.
    pub fn f32s(&self, index: usize) -> Result<Vec<f32>, PacketError> {
        Ok(self
            .column(index, Kind::F32)?
            .as_chunks::<4>()
            .0
            .iter()
            .map(|c| f32::from_le_bytes(*c))
            .collect())
    }

    /// Column `index`, which must be `f64`s.
    pub fn f64s(&self, index: usize) -> Result<Vec<f64>, PacketError> {
        Ok(self
            .column(index, Kind::F64)?
            .as_chunks::<8>()
            .0
            .iter()
            .map(|c| f64::from_le_bytes(*c))
            .collect())
    }
}

/// A packet being written.
#[derive(Default)]
pub struct Writer {
    columns: Vec<(Kind, usize, Vec<u8>)>,
}

impl Writer {
    pub fn new() -> Self {
        Self::default()
    }

    /// Adds a column of bytes.
    pub fn bytes(&mut self, values: &[u8]) -> &mut Self {
        self.columns.push((Kind::U8, values.len(), values.to_vec()));
        self
    }

    /// Adds a column of `u32`s.
    pub fn u32s(&mut self, values: &[u32]) -> &mut Self {
        let data = values.iter().flat_map(|v| v.to_le_bytes()).collect();
        self.columns.push((Kind::U32, values.len(), data));
        self
    }

    /// Adds a column of `f32`s.
    pub fn f32s(&mut self, values: &[f32]) -> &mut Self {
        let data = values.iter().flat_map(|v| v.to_le_bytes()).collect();
        self.columns.push((Kind::F32, values.len(), data));
        self
    }

    /// Adds a column of `f64`s.
    pub fn f64s(&mut self, values: &[f64]) -> &mut Self {
        let data = values.iter().flat_map(|v| v.to_le_bytes()).collect();
        self.columns.push((Kind::F64, values.len(), data));
        self
    }

    /// The packet's bytes.
    ///
    /// # Errors
    ///
    /// When there are more than [`MAX_COLUMNS`] columns, or the whole would
    /// pass [`MAX_PACKET_BYTES`]. Nothing is written then.
    pub fn finish(&self) -> Result<Vec<u8>, PacketError> {
        if self.columns.len() > MAX_COLUMNS {
            return Err(PacketError("the packet has too many columns"));
        }
        let table_end = 8 + 16 * self.columns.len();
        // Where each column starts, checked against the limit before any is
        // written. Each step adds at most one column under the limit, so
        // nothing overflows.
        let mut offset = table_end.next_multiple_of(8);
        let mut at = Vec::with_capacity(self.columns.len());
        for (_, _, data) in &self.columns {
            if data.len() > MAX_PACKET_BYTES {
                return Err(PacketError("the packet is over its byte limit"));
            }
            at.push(offset);
            offset = (offset + data.len()).next_multiple_of(8);
            if offset > MAX_PACKET_BYTES {
                return Err(PacketError("the packet is over its byte limit"));
            }
        }
        let mut out = Vec::with_capacity(offset);
        out.extend_from_slice(&MAGIC.to_le_bytes());
        out.extend_from_slice(&(self.columns.len() as u32).to_le_bytes());
        // Under the limit, so every length and offset fits a u32.
        for ((kind, len, _), start) in self.columns.iter().zip(&at) {
            out.extend_from_slice(&(*kind as u32).to_le_bytes());
            out.extend_from_slice(&(*len as u32).to_le_bytes());
            out.extend_from_slice(&(*start as u32).to_le_bytes());
            out.extend_from_slice(&0_u32.to_le_bytes());
        }
        for ((_, _, data), start) in self.columns.iter().zip(at) {
            out.resize(start, 0);
            out.extend_from_slice(data);
        }
        out.resize(offset, 0);
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn columns_round_trip_and_start_aligned() {
        let mut w = Writer::new();
        w.bytes(b"abc")
            .u32s(&[1, 2, 3])
            .f32s(&[0.5, f32::NAN])
            .f64s(&[-0.0, 1e300]);
        let bytes = w.finish().unwrap();
        assert_eq!(bytes.len() % 8, 0);
        let r = Reader::parse(&bytes).unwrap();
        assert_eq!(r.len(), 4);
        assert_eq!(r.bytes(0).unwrap(), b"abc");
        assert_eq!(r.u32s(1).unwrap(), vec![1, 2, 3]);
        let f = r.f32s(2).unwrap();
        assert_eq!(f[0], 0.5);
        assert!(f[1].is_nan());
        assert_eq!(r.f64s(3).unwrap()[0].to_bits(), (-0.0_f64).to_bits());
        for (_, _, offset) in &r.columns {
            assert_eq!(offset % 8, 0);
        }
    }

    #[test]
    fn an_empty_packet_and_empty_columns_are_fine() {
        assert!(
            Reader::parse(&Writer::new().finish().unwrap())
                .unwrap()
                .is_empty()
        );
        let mut w = Writer::new();
        w.u32s(&[]).bytes(&[]);
        let bytes = w.finish().unwrap();
        let r = Reader::parse(&bytes).unwrap();
        assert!(r.u32s(0).unwrap().is_empty());
        assert!(r.bytes(1).unwrap().is_empty());
    }

    #[test]
    fn a_writer_with_too_many_columns_is_refused_not_a_panic() {
        let mut w = Writer::new();
        for _ in 0..=MAX_COLUMNS {
            w.u32s(&[1]);
        }
        assert_eq!(
            w.finish(),
            Err(PacketError("the packet has too many columns"))
        );
    }

    #[test]
    fn a_wrong_kind_or_a_missing_column_is_refused() {
        let mut w = Writer::new();
        w.u32s(&[1]);
        let bytes = w.finish().unwrap();
        let r = Reader::parse(&bytes).unwrap();
        assert!(r.f32s(0).is_err());
        assert!(r.u32s(1).is_err());
    }

    #[test]
    fn a_damaged_packet_is_refused_never_read_out_of_range() {
        let mut w = Writer::new();
        w.bytes(b"hello world").u32s(&[7; 5]);
        let good = w.finish().unwrap();
        // Every truncation fails or reads only inside what is left.
        for cut in 0..good.len() {
            if let Ok(r) = Reader::parse(&good[..cut]) {
                let _ = (r.bytes(0), r.u32s(1));
            }
        }
        // A bad magic, too many columns, an unknown kind, an offset that
        // overflows and a length that runs past the end.
        let mut bad = good.clone();
        bad[0] ^= 1;
        assert!(Reader::parse(&bad).is_err());
        let mut bad = good.clone();
        bad[4..8].copy_from_slice(&65_u32.to_le_bytes());
        assert!(Reader::parse(&bad).is_err());
        let mut bad = good.clone();
        bad[8..12].copy_from_slice(&9_u32.to_le_bytes());
        assert!(Reader::parse(&bad).is_err());
        let mut bad = good.clone();
        bad[16..20].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(Reader::parse(&bad).is_err());
        let mut bad = good.clone();
        bad[12..16].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(Reader::parse(&bad).is_err());
    }
}
