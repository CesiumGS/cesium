//! Gzip (RFC 1952), bounded, for PMTiles' directories and tiles and for MVT
//! tiles served compressed (CS-1798). The framing (the header, the CRC-32
//! and the size in the trailer) is the runtime's own, a few dozen lines;
//! the DEFLATE stream inside it goes to miniz_oxide, the one third-party
//! crate the source readers take, reviewed in `reviews/source-readers.md`
//! before it was added (CS-1792).
//!
//! One member only: its trailer is the input's last eight bytes. The size
//! the trailer states is checked against the caller's limit and charged to
//! the job's budget before anything is inflated, and inflating stops at that
//! size, so a small input can't grow into a large allocation (a gzip bomb).
//! The output's CRC-32 and size must match the trailer.

use cesium_decoded_tile::{Budget, Refusal};

/// Gzip's first two bytes.
pub const MAGIC: [u8; 2] = [0x1f, 0x8b];

const FTEXT: u8 = 1;
const FHCRC: u8 = 2;
const FEXTRA: u8 = 4;
const FNAME: u8 = 8;
const FCOMMENT: u8 = 16;

const BAD: Refusal = Refusal("gzip data that doesn't hold");

/// Whether `bytes` start as gzip does.
pub fn is_gzip(bytes: &[u8]) -> bool {
    bytes.starts_with(&MAGIC)
}

/// The DEFLATE stream's offset in a member: past its header's fields.
fn deflate_start(bytes: &[u8]) -> Result<usize, Refusal> {
    // ID1, ID2, CM (8, DEFLATE), FLG, MTIME (4), XFL, OS.
    if bytes.len() < 18 || !is_gzip(bytes) || bytes[2] != 8 {
        return Err(Refusal("not gzip data"));
    }
    let flags = bytes[3];
    if flags & !(FTEXT | FHCRC | FEXTRA | FNAME | FCOMMENT) != 0 {
        return Err(Refusal("gzip data with reserved flags set"));
    }
    let mut at = 10usize;
    if flags & FEXTRA != 0 {
        let n = bytes.get(at..at + 2).ok_or(BAD)?;
        at += 2 + usize::from(u16::from_le_bytes([n[0], n[1]]));
    }
    for flag in [FNAME, FCOMMENT] {
        if flags & flag != 0 {
            let rest = bytes.get(at..).ok_or(BAD)?;
            at += rest.iter().position(|&b| b == 0).ok_or(BAD)? + 1;
        }
    }
    if flags & FHCRC != 0 {
        at += 2;
    }
    // The trailer's eight bytes follow the stream.
    if at.checked_add(8).is_none_or(|end| end > bytes.len()) {
        return Err(BAD);
    }
    Ok(at)
}

/// The member in `bytes`, inflated: refused past `limit` bytes, with what
/// it allocates charged to `budget` first.
pub fn decompress(
    bytes: &[u8],
    limit: u64,
    what: &'static str,
    budget: &mut Budget,
) -> Result<Vec<u8>, Refusal> {
    let start = deflate_start(bytes)?;
    let trailer = &bytes[bytes.len() - 8..];
    let crc = u32::from_le_bytes([trailer[0], trailer[1], trailer[2], trailer[3]]);
    let size = u32::from_le_bytes([trailer[4], trailer[5], trailer[6], trailer[7]]);
    if u64::from(size) > limit {
        return Err(Refusal(what));
    }
    // The output, and miniz_oxide's decompressor state (about 11 KiB, on
    // the stack), charged before either is made. The output is allocated
    // once, at exactly the stated size, and inflating writes into it and
    // stops at its end: a stream that would pass it is refused.
    budget.charge(u64::from(size) + (16 << 10))?;
    let stream = &bytes[start..bytes.len() - 8];
    let mut out = Vec::new();
    out.try_reserve_exact(size as usize)
        .map_err(|_| Refusal("out of memory"))?;
    out.resize(size as usize, 0);
    let written = miniz_oxide::inflate::decompress_slice_iter_to_slice(
        &mut out,
        std::iter::once(stream),
        false,
        true,
    )
    .map_err(|_| Refusal("gzip data whose stream doesn't hold or passes its stated size"))?;
    if written != size as usize || crc32(&out) != crc {
        return Err(Refusal("gzip data whose size or CRC-32 doesn't match"));
    }
    Ok(out)
}

/// The CRC-32 of each byte value, reflected (polynomial 0xEDB88320), made
/// at compile time.
const CRC_TABLE: [u32; 256] = {
    let mut table = [0u32; 256];
    let mut i = 0;
    while i < 256 {
        let mut c = i as u32;
        let mut k = 0;
        while k < 8 {
            c = (c >> 1) ^ (0xedb8_8320 & (c & 1).wrapping_neg());
            k += 1;
        }
        table[i] = c;
        i += 1;
    }
    table
};

/// The CRC-32 of `bytes` (ISO-HDLC, as gzip's trailer has it), a byte at a
/// time by table.
pub fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = !0u32;
    for &b in bytes {
        crc = (crc >> 8) ^ CRC_TABLE[((crc ^ u32::from(b)) & 0xff) as usize];
    }
    !crc
}

/// `bytes` as one gzip member, for tests and fixtures: no name, no extra
/// fields, the best compression.
pub fn compress(bytes: &[u8]) -> Vec<u8> {
    let mut out = vec![0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 2, 255];
    out.extend_from_slice(&miniz_oxide::deflate::compress_to_vec(bytes, 9));
    out.extend_from_slice(&crc32(bytes).to_le_bytes());
    out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_its_crc_against_the_standard_check_value() {
        assert_eq!(crc32(b"123456789"), 0xcbf4_3926);
        assert_eq!(crc32(b""), 0);
        // The table agrees with the CRC computed bit by bit.
        let bitwise = |bytes: &[u8]| {
            let mut crc = !0u32;
            for &b in bytes {
                crc ^= u32::from(b);
                for _ in 0..8 {
                    crc = (crc >> 1) ^ (0xedb8_8320 & (crc & 1).wrapping_neg());
                }
            }
            !crc
        };
        let bytes: Vec<u8> = (0..4096u32)
            .map(|i| (i.wrapping_mul(2_654_435_761) >> 13) as u8)
            .collect();
        for len in [0, 1, 7, 255, 4096] {
            assert_eq!(crc32(&bytes[..len]), bitwise(&bytes[..len]));
        }
    }

    #[test]
    fn round_trips_and_reads_a_header_with_every_optional_field() {
        let text = b"a vector tile's bytes, repeated: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        let z = compress(text);
        let out = decompress(&z, 1 << 20, "too big", &mut Budget::job()).unwrap();
        assert_eq!(out, text);
        // Allocated once, at exactly the trailer's size.
        assert_eq!(out.capacity(), text.len());

        // FEXTRA, FNAME, FCOMMENT and FHCRC, before the same stream.
        let mut full = vec![
            0x1f,
            0x8b,
            8,
            FEXTRA | FNAME | FCOMMENT | FHCRC,
            0,
            0,
            0,
            0,
            0,
            3,
        ];
        full.extend_from_slice(&[3, 0, 1, 2, 3]);
        full.extend_from_slice(b"name\0comment\0");
        full.extend_from_slice(&[0, 0]);
        full.extend_from_slice(&z[10..]);
        assert_eq!(
            decompress(&full, 1 << 20, "too big", &mut Budget::job()).unwrap(),
            text
        );
        // Empty content.
        let empty = compress(b"");
        assert!(
            decompress(&empty, 0, "too big", &mut Budget::job())
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn refuses_a_bomb_a_lying_trailer_and_damaged_framing_without_panicking() {
        // A megabyte of zeros states its size; a limit under it refuses
        // before anything is inflated.
        let zeros = vec![0u8; 1 << 20];
        let z = compress(&zeros);
        assert!(z.len() < 2048);
        assert_eq!(
            decompress(&z, (1 << 20) - 1, "past the limit", &mut Budget::job()),
            Err(Refusal("past the limit"))
        );
        // The same bomb with a trailer that understates its size stops at the
        // stated size.
        let mut lying = z.clone();
        let n = lying.len();
        lying[n - 4..].copy_from_slice(&1024u32.to_le_bytes());
        assert!(decompress(&lying, 1 << 30, "x", &mut Budget::job()).is_err());
        // A wrong CRC.
        let mut crc = z.clone();
        crc[n - 8] ^= 1;
        assert!(decompress(&crc, 1 << 30, "x", &mut Budget::job()).is_err());
        // A budget too small for the stated size.
        assert_eq!(
            decompress(&z, 1 << 30, "x", &mut Budget::new(1 << 19)),
            Err(Refusal("past the job's byte budget (JOB_BYTES)"))
        );
        // Damaged framing: every truncation, every reserved flag, an
        // unterminated name, and a flipped byte anywhere.
        // (On 64 KiB of text, not the megabyte: each try allocates its
        // stated size first, and a debug build fills it slowly.)
        let text: Vec<u8> = (0..1u32 << 16)
            .map(|i| b"tile "[(i % 5) as usize])
            .collect();
        let z = compress(&text);
        let n = z.len();
        for len in 0..n {
            let _ = decompress(&z[..len], 1 << 17, "x", &mut Budget::job());
        }
        let mut reserved = z.clone();
        reserved[3] = 0x20;
        assert!(decompress(&reserved, 1 << 30, "x", &mut Budget::job()).is_err());
        let unterminated = [
            0x1f, 0x8b, 8, FNAME, 0, 0, 0, 0, 0, 3, b'a', b'b', b'c', b'd', 1, 2, 3, 4, 5, 6,
        ];
        assert!(decompress(&unterminated, 1 << 30, "x", &mut Budget::job()).is_err());
        for i in 0..z.len() {
            let mut flipped = z.clone();
            flipped[i] ^= 0x5a;
            let _ = decompress(&flipped, 1 << 17, "x", &mut Budget::job());
        }
    }
}
