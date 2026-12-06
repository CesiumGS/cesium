//! NAIF's DAF (Double precision Array File) container, little-endian
//! (`LTL-IEEE`) only: the reader, ported from `@cesium/frames`'
//! `packages/frames/src/ephemeris/daf.ts` check for check, and a writer for
//! the excerpts (CS-1940) and the record's hand-built fixtures. The layout is
//! NAIF's DAF Required Reading.
//!
//! Records are 1,024 bytes and numbered from 1. Addresses are 1-based, in
//! doubles. Record 1 is the file record; records 2 up to the first summary
//! record hold the comment area; each summary record is followed by the
//! record of its segments' names.
//!
//! The bytes are untrusted (CS-1792): every read is checked against the
//! file's length, the walk of the summary records visits each record at most
//! once, and [`Limits`] caps the file's size, its segments and its comment
//! area. A file outside them is refused with a [`Refusal`]; nothing here
//! panics on any input.

/// Bytes in a DAF record.
pub const RECORD_BYTES: usize = 1024;
/// Doubles in a DAF record.
pub const RECORD_DOUBLES: usize = RECORD_BYTES / 8;
/// Characters of comment text in a comment record (the rest is unused).
pub const COMMENT_CHARS: usize = 1000;
/// The end of the comment text.
const EOT: u8 = 4;
/// NAIF's check for a file damaged by a text-mode transfer, at byte 699 of
/// the file record.
const FTP_CHECK: &[u8; 28] = b"FTPSTR:\r:\n:\r\n:\r\x00:\x81:\x10\xce:ENDFTP";

/// What a reader accepts. Each bound is stated so a host knows what is
/// refused, and each loop over the file is bounded by one of them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limits {
    /// The largest file read, in bytes. DE440's full SPK is about 114 MB.
    pub max_bytes: usize,
    /// The most segments read from one file.
    pub max_segments: usize,
    /// The most comment-area bytes read.
    pub max_comment_bytes: usize,
}

impl Default for Limits {
    /// 256 MiB, 65,536 segments and 4 MiB of comments.
    fn default() -> Self {
        Limits {
            max_bytes: 256 << 20,
            max_segments: 65_536,
            max_comment_bytes: 4 << 20,
        }
    }
}

/// Why a file was refused. The first group is 2.0's own refusals, by the
/// same checks; the rest are this crate's stated limits and stricter checks,
/// which 2.0 doesn't make.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// Shorter than its file record.
    Short,
    /// The file record's ID word isn't `DAF/SPK`, `DAF/PCK` or `NAIF/DAF`.
    UnknownId,
    /// Not little-endian (`LTL-IEEE`).
    NotLittleEndian,
    /// ND or NI outside NAIF's bounds, or a summary that doesn't fit a record.
    BadSummaryFormat { nd: i32, ni: i32 },
    /// The chain of summary records leaves the file, loops or isn't whole.
    CorruptChain,
    /// A summary record's count of summaries isn't a whole number that fits.
    CorruptSummaryRecord,
    /// A segment's data lies outside the file.
    DataOutsideFile { segment: usize },
    /// An SPK's summaries aren't ND=2, NI=6, or a PCK's ND=2, NI=5.
    WrongSummarySize { nd: i32, ni: i32 },
    /// An SPK was asked for and the file is a PCK.
    NotSpk,
    /// A segment type this reader doesn't read.
    UnsupportedType { segment: usize, kind: i32 },
    /// A type-2 segment shorter than its four-double trailer and one record.
    Type2TooShort { segment: usize },
    /// A type-2 segment whose record length isn't positive and finite.
    Type2Interval { segment: usize },
    /// A type-2 segment whose trailer doesn't match its address range.
    Type2Trailer { segment: usize },
    /// A discrete-state segment with a bad address range.
    StateAddressRange { segment: usize },
    /// A discrete-state segment whose trailer doesn't match its range.
    StateTrailer { segment: usize },
    /// A discrete-state segment's window is larger than SPICE's limit or its
    /// count of states.
    StateWindow { segment: usize },
    /// A types 8 or 12 segment's step isn't positive and finite.
    StateStep { segment: usize },
    /// A types 9 or 13 segment's epochs don't strictly increase.
    StateEpochs { segment: usize },
    /// A discrete-state segment's summary times aren't finite.
    StateTimes { segment: usize },

    /// Larger than [`Limits::max_bytes`]. The runtime's limit.
    TooLarge { bytes: usize, limit: usize },
    /// More segments than [`Limits::max_segments`]. The runtime's limit.
    TooManySegments { limit: usize },
    /// A comment area longer than [`Limits::max_comment_bytes`]. The
    /// runtime's limit.
    CommentsTooLong { limit: usize },
    /// A type-2 segment with more than
    /// [`super::chebyshev::MAX_COEFFICIENTS`] coefficients per axis. The
    /// runtime's limit.
    TooManyCoefficients { segment: usize },
    /// A type-2 segment whose first record's start isn't finite. The runtime
    /// refuses it; 2.0 reads it and answers NaN.
    Type2Start { segment: usize },
    /// Segments that together would copy more data than the file holds
    /// (7/6 of its doubles for discrete states, which expand their epochs):
    /// summaries that point at the same data again and again. The
    /// runtime's limit, so copies stay within a small multiple of the file.
    TooMuchData { segment: usize },
}

impl Refusal {
    /// Whether 2.0's reader refuses the same file. The rest are the
    /// runtime's own limits and stricter checks.
    pub fn shared_with_2_0(&self) -> bool {
        !matches!(
            self,
            Refusal::TooLarge { .. }
                | Refusal::TooManySegments { .. }
                | Refusal::CommentsTooLong { .. }
                | Refusal::TooManyCoefficients { .. }
                | Refusal::Type2Start { .. }
                | Refusal::TooMuchData { .. }
        )
    }

    /// A short, stable name for the refusal, as the vector record writes it.
    pub fn name(&self) -> &'static str {
        match self {
            Refusal::Short => "short",
            Refusal::UnknownId => "unknown_id",
            Refusal::NotLittleEndian => "not_little_endian",
            Refusal::BadSummaryFormat { .. } => "bad_summary_format",
            Refusal::CorruptChain => "corrupt_chain",
            Refusal::CorruptSummaryRecord => "corrupt_summary_record",
            Refusal::DataOutsideFile { .. } => "data_outside_file",
            Refusal::WrongSummarySize { .. } => "wrong_summary_size",
            Refusal::NotSpk => "not_spk",
            Refusal::UnsupportedType { .. } => "unsupported_type",
            Refusal::Type2TooShort { .. } => "type2_too_short",
            Refusal::Type2Interval { .. } => "type2_interval",
            Refusal::Type2Trailer { .. } => "type2_trailer",
            Refusal::StateAddressRange { .. } => "state_address_range",
            Refusal::StateTrailer { .. } => "state_trailer",
            Refusal::StateWindow { .. } => "state_window",
            Refusal::StateStep { .. } => "state_step",
            Refusal::StateEpochs { .. } => "state_epochs",
            Refusal::StateTimes { .. } => "state_times",
            Refusal::TooLarge { .. } => "too_large",
            Refusal::TooManySegments { .. } => "too_many_segments",
            Refusal::CommentsTooLong { .. } => "comments_too_long",
            Refusal::TooManyCoefficients { .. } => "too_many_coefficients",
            Refusal::Type2Start { .. } => "type2_start",
            Refusal::TooMuchData { .. } => "too_much_data",
        }
    }
}

/// One segment descriptor from a summary record.
#[derive(Clone, Debug, PartialEq)]
pub struct Summary {
    /// The ND double-precision components.
    pub doubles: Vec<f64>,
    /// The NI integer components.
    pub ints: Vec<i32>,
    /// The segment's name from the paired name record, trailing blanks
    /// trimmed (each byte read as Latin-1, as 2.0 reads it).
    pub name: String,
}

/// A DAF read from untrusted bytes, borrowing them.
#[derive(Clone, Debug)]
pub struct Daf<'a> {
    bytes: &'a [u8],
    /// The file record's ID word, trailing blanks trimmed: `DAF/SPK`,
    /// `DAF/PCK` or `NAIF/DAF`.
    pub id: String,
    /// The file's internal name (the file record's 60 characters), trimmed.
    pub internal_name: String,
    pub nd: i32,
    pub ni: i32,
    /// The first summary record (FWARD); the comment area is the records
    /// before it, from record 2.
    pub forward: i32,
    pub summaries: Vec<Summary>,
}

/// `bytes[at..at + N]`, or `None` past the end.
fn array<const N: usize>(bytes: &[u8], at: usize) -> Option<[u8; N]> {
    bytes.get(at..at.checked_add(N)?)?.try_into().ok()
}

pub(crate) fn i32_at(bytes: &[u8], at: usize) -> Option<i32> {
    array::<4>(bytes, at).map(i32::from_le_bytes)
}

pub(crate) fn f64_at(bytes: &[u8], at: usize) -> Option<f64> {
    array::<8>(bytes, at).map(f64::from_le_bytes)
}

/// The bytes as Latin-1 characters, as 2.0's `String.fromCharCode` reads them.
fn latin1(bytes: &[u8]) -> String {
    bytes.iter().map(|&b| char::from(b)).collect()
}

/// JavaScript's `trimEnd()` over Latin-1: tab to carriage return, space and
/// the no-break space (0xA0). Not Rust's `trim_end`, which also trims 0x85.
fn trim_end_js(text: &str) -> &str {
    text.trim_end_matches(|c: char| matches!(c, '\t'..='\r' | ' ' | '\u{a0}'))
}

/// A whole number at least 0, as 2.0's `Number.isInteger(x) && x >= 0`.
fn whole(x: f64) -> bool {
    x.is_finite() && x.fract() == 0.0 && x >= 0.0
}

impl<'a> Daf<'a> {
    /// Read the file record and walk every summary record, as 2.0's
    /// `parseDaf` does. Doesn't interpret segment types.
    pub fn read(bytes: &'a [u8], limits: &Limits) -> Result<Daf<'a>, Refusal> {
        if bytes.len() > limits.max_bytes {
            return Err(Refusal::TooLarge {
                bytes: bytes.len(),
                limit: limits.max_bytes,
            });
        }
        if bytes.len() < RECORD_BYTES {
            return Err(Refusal::Short);
        }
        let id = latin1(&bytes[0..8]);
        // "NAIF/DAF" is the pre-1995 ID; SPICE still reads it and tells an
        // SPK from a PCK by the summary's size.
        if id != "DAF/SPK " && id != "DAF/PCK " && id != "NAIF/DAF" {
            return Err(Refusal::UnknownId);
        }
        if trim_end_js(&latin1(&bytes[88..96])) != "LTL-IEEE" {
            return Err(Refusal::NotLittleEndian);
        }
        let nd = i32_at(bytes, 8).unwrap_or(-1);
        let ni = i32_at(bytes, 12).unwrap_or(-1);
        let forward = i32_at(bytes, 76).unwrap_or(-1);
        // NAIF's bounds (DAF Required Reading): ND <= 124, 2 <= NI <= 250,
        // and a summary fits a record. Checked before the walk, which divides
        // by the size.
        if !(0..=124).contains(&nd) || !(2..=250).contains(&ni) {
            return Err(Refusal::BadSummaryFormat { nd, ni });
        }
        let summary_size = (nd + (ni + 1) / 2) as usize; // doubles
        if !(1..=RECORD_DOUBLES - 3).contains(&summary_size) {
            return Err(Refusal::BadSummaryFormat { nd, ni });
        }
        let per_record = (RECORD_DOUBLES - 3) / summary_size;
        let (nd_count, ni_count) = (nd as usize, ni as usize);

        let records = bytes.len() / RECORD_BYTES;
        let mut visited = vec![false; records + 1];
        let mut summaries = Vec::new();
        let mut record = i64::from(forward);
        // Each pass marks a record it hasn't visited, so the walk takes at
        // most `records` passes.
        while record != 0 {
            if record < 1 {
                return Err(Refusal::CorruptChain);
            }
            // The summary record and its name record both lie in the file.
            // Checked before the record's offset is computed, which would
            // overflow a 32-bit usize (wasm32) for a record past 4,194,304.
            let index = match usize::try_from(record) {
                Ok(index) if index < records && !visited[index] => index,
                _ => return Err(Refusal::CorruptChain),
            };
            visited[index] = true;
            // index < records = bytes.len() / RECORD_BYTES, so this fits.
            let base = (index - 1) * RECORD_BYTES;
            let next = f64_at(bytes, base).unwrap_or(f64::NAN);
            if !whole(next) {
                return Err(Refusal::CorruptChain);
            }
            let count = f64_at(bytes, base + 16).unwrap_or(f64::NAN);
            if !whole(count) || count > per_record as f64 {
                return Err(Refusal::CorruptSummaryRecord);
            }
            for i in 0..count as usize {
                if summaries.len() >= limits.max_segments {
                    return Err(Refusal::TooManySegments {
                        limit: limits.max_segments,
                    });
                }
                let at = base + (3 + i * summary_size) * 8;
                let doubles = (0..nd_count)
                    .map(|k| f64_at(bytes, at + k * 8).unwrap_or(f64::NAN))
                    .collect();
                let ints = (0..ni_count)
                    .map(|k| i32_at(bytes, at + nd_count * 8 + k * 4).unwrap_or(0))
                    .collect();
                let name_at = base + RECORD_BYTES + i * summary_size * 8;
                let name_bytes = bytes
                    .get(name_at..name_at + summary_size * 8)
                    .unwrap_or(&[]);
                let name = trim_end_js(&latin1(name_bytes)).to_string();
                summaries.push(Summary {
                    doubles,
                    ints,
                    name,
                });
            }
            // A next record past the file fails on the next pass.
            record = if next > records as f64 {
                -1
            } else {
                next as i64
            };
        }

        Ok(Daf {
            bytes,
            id: trim_end_js(&id).to_string(),
            internal_name: trim_end_js(&latin1(&bytes[16..76])).to_string(),
            nd,
            ni,
            forward,
            summaries,
        })
    }

    /// The file's bytes.
    pub fn bytes(&self) -> &'a [u8] {
        self.bytes
    }

    /// The byte range of `count` doubles from the 1-based double address
    /// `address`, or `None` when it leaves the file (2.0's `doublesAt` check).
    pub fn range(&self, address: i64, count: i64) -> Option<core::ops::Range<usize>> {
        if address < 1 || count < 0 {
            return None;
        }
        let start = usize::try_from(address - 1).ok()?.checked_mul(8)?;
        let end = start.checked_add(usize::try_from(count).ok()?.checked_mul(8)?)?;
        (end <= self.bytes.len()).then_some(start..end)
    }

    /// The double at the 1-based address, if it lies in the file.
    pub fn double(&self, address: i64) -> Option<f64> {
        self.range(address, 1)
            .and_then(|r| f64_at(self.bytes, r.start))
    }

    /// `count` doubles from `address`, copied, or `None` when they leave the
    /// file.
    pub fn doubles(&self, address: i64, count: i64) -> Option<Vec<f64>> {
        let range = self.range(address, count)?;
        Some(
            self.bytes[range]
                .as_chunks::<8>()
                .0
                .iter()
                .map(|c| f64::from_le_bytes(*c))
                .collect(),
        )
    }

    /// The comment area as text: records 2 up to the first summary record,
    /// 1,000 characters each, a NUL ending each line and EOT ending the text.
    /// A record past the file ends it. Bytes outside printable ASCII read as
    /// Latin-1. Refused past [`Limits::max_comment_bytes`]. 2.0 doesn't read
    /// comments.
    pub fn comments(&self, limits: &Limits) -> Result<String, Refusal> {
        let mut text = Vec::new();
        let last = i64::from(self.forward).max(1);
        let mut record = 2i64;
        'records: while record < last {
            // Checked, so a forward pointer near i32::MAX can't overflow a
            // 32-bit usize (wasm32): a record past the file ends the text.
            let Some(chars) = usize::try_from(record - 1)
                .ok()
                .and_then(|r| r.checked_mul(RECORD_BYTES))
                .and_then(|base| self.bytes.get(base..base.checked_add(COMMENT_CHARS)?))
            else {
                break;
            };
            for &b in chars {
                if b == EOT {
                    break 'records;
                }
                if text.len() >= limits.max_comment_bytes {
                    return Err(Refusal::CommentsTooLong {
                        limit: limits.max_comment_bytes,
                    });
                }
                text.push(if b == 0 { b'\n' } else { b });
            }
            record += 1;
        }
        Ok(latin1(&text))
    }
}

/// What the writer is asked to write that a DAF can't hold.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WriteError {
    /// The internal name is longer than 60 characters or not printable ASCII.
    InternalName,
    /// Comment text that isn't printable ASCII and newlines, or has a line
    /// longer than 1,000 characters.
    Comments,
    /// A segment's integers don't match the kind's summary (SPK: target,
    /// center, frame, type; PCK: target, frame, type).
    SegmentInts { segment: usize },
    /// A segment name longer than the summary holds, or not printable ASCII.
    SegmentName { segment: usize },
    /// A segment with no data.
    EmptySegment { segment: usize },
    /// An address past what a DAF's 32-bit integers hold.
    TooLarge,
}

/// The kind of DAF the writer writes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DafKind {
    /// `DAF/SPK`: ND=2, NI=6 (target, center, frame, type, initial, final).
    Spk,
    /// `DAF/PCK`: ND=2, NI=5 (target, frame, type, initial, final).
    Pck,
}

/// One segment to write: its two summary doubles (start and end, TDB
/// seconds past J2000), its integers without the addresses (which the
/// writer fills in), its name and its data.
#[derive(Clone, Debug, PartialEq)]
pub struct SegmentToWrite {
    pub start: f64,
    pub end: f64,
    /// SPK: target, center, frame, type. PCK: target, frame, type.
    pub ints: Vec<i32>,
    pub name: String,
    pub data: Vec<f64>,
}

fn printable(text: &str) -> bool {
    text.bytes().all(|b| (32..127).contains(&b))
}

/// Write a little-endian DAF: the file record, the comment area, each
/// summary record with its name record, then the segments' data. Comment
/// text is lines of printable ASCII separated by `\n`, each at most 1,000
/// characters (SPICE's line limit).
pub fn write_daf(
    kind: DafKind,
    internal_name: &str,
    comments: &str,
    segments: &[SegmentToWrite],
) -> Result<Vec<u8>, WriteError> {
    if internal_name.len() > 60 || !printable(internal_name) {
        return Err(WriteError::InternalName);
    }
    let lines: Vec<&str> = if comments.is_empty() {
        Vec::new()
    } else {
        comments.split('\n').collect()
    };
    if lines
        .iter()
        .any(|l| l.len() > COMMENT_CHARS || !printable(l))
    {
        return Err(WriteError::Comments);
    }
    let (ni, id): (usize, &[u8; 8]) = match kind {
        DafKind::Spk => (6, b"DAF/SPK "),
        DafKind::Pck => (5, b"DAF/PCK "),
    };
    let nd = 2usize;
    let summary_size = nd + ni.div_ceil(2);
    let per_record = (RECORD_DOUBLES - 3) / summary_size;
    for (i, s) in segments.iter().enumerate() {
        if s.ints.len() != ni - 2 {
            return Err(WriteError::SegmentInts { segment: i });
        }
        if s.name.len() > summary_size * 8 || !printable(&s.name) {
            return Err(WriteError::SegmentName { segment: i });
        }
        if s.data.is_empty() {
            return Err(WriteError::EmptySegment { segment: i });
        }
    }

    // The comment stream: each line, a NUL after each, then EOT.
    let mut stream = Vec::new();
    for line in &lines {
        stream.extend_from_slice(line.as_bytes());
        stream.push(0);
    }
    let comment_records = if lines.is_empty() {
        0
    } else {
        stream.push(EOT);
        stream.len().div_ceil(COMMENT_CHARS)
    };
    let summary_records = segments.len().div_ceil(per_record).max(1);
    let first_summary = 2 + comment_records;
    let data_record = first_summary + 2 * summary_records;
    let data_doubles: usize = segments.iter().map(|s| s.data.len()).sum();
    let total_records = (data_record - 1) + data_doubles.div_ceil(RECORD_DOUBLES);
    let free = (data_record - 1) * RECORD_DOUBLES + data_doubles + 1;
    if free > i32::MAX as usize {
        return Err(WriteError::TooLarge);
    }
    let mut out = vec![0u8; total_records * RECORD_BYTES];

    // The file record.
    out[0..8].copy_from_slice(id);
    out[8..12].copy_from_slice(&(nd as i32).to_le_bytes());
    out[12..16].copy_from_slice(&(ni as i32).to_le_bytes());
    let mut name = [b' '; 60];
    name[..internal_name.len()].copy_from_slice(internal_name.as_bytes());
    out[16..76].copy_from_slice(&name);
    let last_summary = first_summary + 2 * (summary_records - 1);
    out[76..80].copy_from_slice(&(first_summary as i32).to_le_bytes());
    out[80..84].copy_from_slice(&(last_summary as i32).to_le_bytes());
    out[84..88].copy_from_slice(&(free as i32).to_le_bytes());
    out[88..96].copy_from_slice(b"LTL-IEEE");
    out[699..727].copy_from_slice(FTP_CHECK);

    // The comment area.
    for (r, chunk) in stream.chunks(COMMENT_CHARS).enumerate() {
        let base = (1 + r) * RECORD_BYTES;
        out[base..base + chunk.len()].copy_from_slice(chunk);
    }

    // The data, and each segment's addresses.
    let mut address = (data_record - 1) * RECORD_DOUBLES + 1;
    let mut addresses = Vec::with_capacity(segments.len());
    for s in segments {
        let at = (address - 1) * 8;
        for (k, x) in s.data.iter().enumerate() {
            out[at + k * 8..at + k * 8 + 8].copy_from_slice(&x.to_le_bytes());
        }
        addresses.push((address as i32, (address + s.data.len() - 1) as i32));
        address += s.data.len();
    }

    // The summary records and their name records.
    for r in 0..summary_records {
        let record = first_summary + 2 * r;
        let base = (record - 1) * RECORD_BYTES;
        let next = if r + 1 < summary_records {
            record + 2
        } else {
            0
        };
        let previous = if r == 0 { 0 } else { record - 2 };
        let chunk = segments
            .iter()
            .zip(&addresses)
            .skip(r * per_record)
            .take(per_record);
        let count = chunk.len();
        out[base..base + 8].copy_from_slice(&(next as f64).to_le_bytes());
        out[base + 8..base + 16].copy_from_slice(&(previous as f64).to_le_bytes());
        out[base + 16..base + 24].copy_from_slice(&(count as f64).to_le_bytes());
        for (i, (s, (initial, last))) in chunk.enumerate() {
            let at = base + (3 + i * summary_size) * 8;
            out[at..at + 8].copy_from_slice(&s.start.to_le_bytes());
            out[at + 8..at + 16].copy_from_slice(&s.end.to_le_bytes());
            let ints: Vec<i32> = s.ints.iter().copied().chain([*initial, *last]).collect();
            for (k, v) in ints.iter().enumerate() {
                let p = at + nd * 8 + k * 4;
                out[p..p + 4].copy_from_slice(&v.to_le_bytes());
            }
            let name_at = base + RECORD_BYTES + i * summary_size * 8;
            out[name_at..name_at + summary_size * 8].fill(b' ');
            out[name_at..name_at + s.name.len()].copy_from_slice(s.name.as_bytes());
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn segment(ints: Vec<i32>, data: Vec<f64>) -> SegmentToWrite {
        SegmentToWrite {
            start: -1.0,
            end: 1.0,
            ints,
            name: "A SEGMENT".into(),
            data,
        }
    }

    #[test]
    fn writes_what_it_reads() {
        let comments = "First line\n\nThird line after an empty one";
        let segments: Vec<SegmentToWrite> = (0..30)
            .map(|i| segment(vec![i, 0, 1, 2], vec![i as f64; 3 + i as usize]))
            .collect();
        let bytes = write_daf(DafKind::Spk, "TEST FILE", comments, &segments).unwrap();
        let daf = Daf::read(&bytes, &Limits::default()).unwrap();
        assert_eq!(daf.id, "DAF/SPK");
        assert_eq!(daf.internal_name, "TEST FILE");
        assert_eq!((daf.nd, daf.ni), (2, 6));
        assert_eq!(daf.summaries.len(), 30, "two summary records");
        assert_eq!(
            daf.comments(&Limits::default()).unwrap(),
            format!("{comments}\n")
        );
        for (i, s) in daf.summaries.iter().enumerate() {
            assert_eq!(s.name, "A SEGMENT");
            assert_eq!(&s.ints[..4], &[i as i32, 0, 1, 2]);
            let n = i64::from(s.ints[5] - s.ints[4] + 1);
            assert_eq!(n, 3 + i as i64);
            let data = daf.doubles(i64::from(s.ints[4]), n).unwrap();
            assert!(data.iter().all(|&x| x == i as f64));
        }
        assert_eq!(&bytes[699..727], FTP_CHECK);
    }

    #[test]
    fn refuses_what_it_cannot_write() {
        let one = vec![segment(vec![1, 2, 3, 4], vec![0.0])];
        assert_eq!(
            write_daf(DafKind::Spk, &"x".repeat(61), "", &one),
            Err(WriteError::InternalName)
        );
        assert_eq!(
            write_daf(DafKind::Spk, "", "tab\there", &one),
            Err(WriteError::Comments)
        );
        assert_eq!(
            write_daf(DafKind::Pck, "", "", &one),
            Err(WriteError::SegmentInts { segment: 0 })
        );
        assert_eq!(
            write_daf(DafKind::Spk, "", "", &[segment(vec![1, 2, 3, 4], vec![])]),
            Err(WriteError::EmptySegment { segment: 0 })
        );
    }

    #[test]
    fn limits_refuse_before_reading() {
        let bytes = write_daf(
            DafKind::Spk,
            "",
            &"c".repeat(900),
            &[segment(vec![1, 2, 3, 4], vec![0.0])],
        )
        .unwrap();
        let tight = Limits {
            max_bytes: bytes.len() - 1,
            ..Limits::default()
        };
        assert!(matches!(
            Daf::read(&bytes, &tight),
            Err(Refusal::TooLarge { .. })
        ));
        let none = Limits {
            max_segments: 0,
            ..Limits::default()
        };
        assert_eq!(
            Daf::read(&bytes, &none).unwrap_err(),
            Refusal::TooManySegments { limit: 0 }
        );
        let short = Limits {
            max_comment_bytes: 100,
            ..Limits::default()
        };
        let daf = Daf::read(&bytes, &short).unwrap();
        assert_eq!(
            daf.comments(&short),
            Err(Refusal::CommentsTooLong { limit: 100 })
        );
    }
}
