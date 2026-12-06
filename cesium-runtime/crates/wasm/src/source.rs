//! The source framework's job types (CS-1795): open, feed, tile and decode
//! a source the host reads (`cesium-source`), each a pure function of its
//! input, through the same plain C interface as the rest of the module.
//!
//! **Inputs are borrowed** for the call: the host reserves each in the
//! module (`cesium_runtime_alloc`), copies it in, makes the call, and frees
//! it. The runtime keeps no pointer to an input after the call returns.
//!
//! **A result is the runtime's until the host releases it**
//! (`cesium_runtime_result_release`), once. It holds a status and one
//! payload: on `STATUS_OK`, a source step (open, feed, tile), a decoded
//! tile (decode) or a tile table (`tileset.rs`); otherwise the refusal's
//! message, as UTF-8.
//!
//! **Lifetime of a payload read in place.** The payload's address
//! (`cesium_runtime_result_data`) and its bytes stay valid and unchanged
//! from the call that returns the result until its release: the payload is
//! allocated once, at its final size, and never moves, and it holds no
//! address of its own, only offsets from its first byte. In JavaScript, a
//! typed array over the module's memory is detached when the memory grows,
//! which any later call that allocates may do: make the views again from
//! the same address after each call into the module, and read nothing
//! through them after the release.

use cesium_3d_tiles::TileTable;
use cesium_decoded_tile::{Budget, DecodedTile, Refusal};
use cesium_source::{MAX_NEEDS, TileKey, encode_step, encode_tile_step, reader};

use crate::{STATUS_BAD_POINTER, STATUS_OK};

/// A job's status: the runtime refused its input; the result's data is the
/// refusal's message.
pub const STATUS_REFUSED: u32 = 2;

pub(crate) enum Data {
    Tile(DecodedTile),
    Table(TileTable),
    Bytes(Vec<u8>),
}

/// A job's result: a status and one payload, the runtime's until released.
pub struct JobResult {
    status: u32,
    data: Data,
}

impl JobResult {
    fn bytes(&self) -> &[u8] {
        match &self.data {
            Data::Tile(tile) => tile.as_bytes(),
            Data::Table(table) => table.as_bytes(),
            Data::Bytes(bytes) => bytes,
        }
    }
}

pub(crate) fn result(status: u32, data: Data) -> *mut JobResult {
    Box::into_raw(Box::new(JobResult { status, data }))
}

pub(crate) fn refused(refusal: Refusal) -> *mut JobResult {
    result(STATUS_REFUSED, Data::Bytes(refusal.0.as_bytes().to_vec()))
}

pub(crate) fn bad_pointer() -> *mut JobResult {
    result(
        STATUS_BAD_POINTER,
        Data::Bytes(b"an input's pointer is null or misaligned".to_vec()),
    )
}

/// `len` bytes at `ptr`, borrowed for the call; empty for a length of 0,
/// whatever the pointer.
///
/// # Safety
///
/// Unless `len` is 0, `ptr` points to `len` readable bytes that stay
/// unchanged for the call.
pub(crate) unsafe fn input<'a>(ptr: *const u8, len: usize) -> Option<&'a [u8]> {
    if len == 0 {
        return Some(&[]);
    }
    if ptr.is_null() {
        return None;
    }
    // SAFETY: the caller's contract above.
    Some(unsafe { std::slice::from_raw_parts(ptr, len) })
}

/// The reader for the kind named at (`kind`, `kind_len`), or the result
/// that refuses it.
unsafe fn kind_reader(
    kind: *const u8,
    kind_len: usize,
) -> Result<&'static dyn cesium_source::Reader, *mut JobResult> {
    // SAFETY: the export's contract.
    let Some(name) = (unsafe { input(kind, kind_len) }) else {
        return Err(bad_pointer());
    };
    std::str::from_utf8(name)
        .ok()
        .and_then(reader)
        .ok_or_else(|| refused(Refusal("a source kind the runtime doesn't read")))
}

fn step_result(step: Result<Vec<u8>, Refusal>) -> *mut JobResult {
    match step {
        Ok(bytes) => result(STATUS_OK, Data::Bytes(bytes)),
        Err(refusal) => refused(refusal),
    }
}

/// Opens a source of the named kind with its options: a source step.
///
/// # Safety
///
/// Each (pointer, length) pair is null with a length of 0, or points to that
/// many readable bytes for the call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_runtime_source_open(
    kind: *const u8,
    kind_len: usize,
    options: *const u8,
    options_len: usize,
) -> *mut JobResult {
    // SAFETY: the contract above, for each input.
    let r = match unsafe { kind_reader(kind, kind_len) } {
        Ok(r) => r,
        Err(out) => return out,
    };
    let Some(options) = (unsafe { input(options, options_len) }) else {
        return bad_pointer();
    };
    let mut budget = Budget::job();
    step_result(
        r.open(options, &mut budget)
            .and_then(|step| encode_step(&step, &mut budget)),
    )
}

/// Feeds the bytes of the last step's need number `need`, with its state:
/// a source step.
///
/// # Safety
///
/// As `cesium_runtime_source_open`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_runtime_source_feed(
    kind: *const u8,
    kind_len: usize,
    state: *const u8,
    state_len: usize,
    need: u32,
    bytes: *const u8,
    bytes_len: usize,
) -> *mut JobResult {
    // SAFETY: the contract above, for each input.
    let r = match unsafe { kind_reader(kind, kind_len) } {
        Ok(r) => r,
        Err(out) => return out,
    };
    let (Some(state), Some(bytes)) = (unsafe { input(state, state_len) }, unsafe {
        input(bytes, bytes_len)
    }) else {
        return bad_pointer();
    };
    let mut budget = Budget::job();
    step_result(
        r.feed(state, need, bytes, &mut budget)
            .and_then(|step| encode_step(&step, &mut budget)),
    )
}

/// The needs of tile (`level`, `x`, `y`), from the source's index: a
/// source step of kind "tile", or of kind "needs" with a state when the
/// index has to grow first (a PMTiles leaf directory).
///
/// # Safety
///
/// As `cesium_runtime_source_open`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_runtime_source_tile(
    kind: *const u8,
    kind_len: usize,
    index: *const u8,
    index_len: usize,
    level: u32,
    x: u32,
    y: u32,
) -> *mut JobResult {
    // SAFETY: the contract above, for each input.
    let r = match unsafe { kind_reader(kind, kind_len) } {
        Ok(r) => r,
        Err(out) => return out,
    };
    let Some(index) = (unsafe { input(index, index_len) }) else {
        return bad_pointer();
    };
    let mut budget = Budget::job();
    let key = TileKey { level, x, y };
    step_result(
        r.tile(index, key, &mut budget)
            .and_then(|step| encode_tile_step(&step, &mut budget)),
    )
}

/// Decodes tile (`level`, `x`, `y`) from its needs' bytes: a decoded tile.
/// `parts` holds `part_count` pairs of words, each a part's address and
/// length, in the order the tile's step listed its needs.
///
/// # Safety
///
/// As `cesium_runtime_source_open`; and `parts` is null with a count of 0,
/// or points to `2 * part_count` readable, aligned words.
#[allow(clippy::too_many_arguments)]
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_runtime_source_decode(
    kind: *const u8,
    kind_len: usize,
    index: *const u8,
    index_len: usize,
    level: u32,
    x: u32,
    y: u32,
    parts: *const usize,
    part_count: usize,
) -> *mut JobResult {
    // SAFETY: the contract above, for each input.
    let r = match unsafe { kind_reader(kind, kind_len) } {
        Ok(r) => r,
        Err(out) => return out,
    };
    let Some(index) = (unsafe { input(index, index_len) }) else {
        return bad_pointer();
    };
    if part_count > MAX_NEEDS {
        return refused(Refusal("a step past MAX_NEEDS"));
    }
    if part_count > 0 && (parts.is_null() || !parts.is_aligned()) {
        return bad_pointer();
    }
    let words = if part_count == 0 {
        &[][..]
    } else {
        // SAFETY: the contract above; null and misalignment are refused.
        unsafe { std::slice::from_raw_parts(parts, 2 * part_count) }
    };
    let mut slices: Vec<&[u8]> = Vec::with_capacity(part_count);
    for [address, length] in words.as_chunks::<2>().0 {
        // SAFETY: the contract above, for each part.
        let Some(part) = (unsafe { input(*address as *const u8, *length) }) else {
            return bad_pointer();
        };
        slices.push(part);
    }
    let mut budget = Budget::job();
    match r.decode(index, TileKey { level, x, y }, &slices, &mut budget) {
        Ok(tile) => result(STATUS_OK, Data::Tile(tile)),
        Err(refusal) => refused(refusal),
    }
}

/// A result's status: `STATUS_OK`, `STATUS_BAD_POINTER` or `STATUS_REFUSED`.
///
/// # Safety
///
/// `r` came from one of this module's jobs and wasn't released.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_runtime_result_status(r: *const JobResult) -> u32 {
    // SAFETY: the contract above.
    unsafe { &*r }.status
}

/// The address of a result's payload, aligned to 8 for a decoded tile or a
/// tile table. It and the payload's bytes stay valid and unchanged until
/// the release.
///
/// # Safety
///
/// As `cesium_runtime_result_status`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_runtime_result_data(r: *const JobResult) -> *const u8 {
    // SAFETY: the contract above.
    unsafe { &*r }.bytes().as_ptr()
}

/// The length of a result's payload in bytes.
///
/// # Safety
///
/// As `cesium_runtime_result_status`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_runtime_result_bytes(r: *const JobResult) -> usize {
    // SAFETY: the contract above.
    unsafe { &*r }.bytes().len()
}

/// Releases a result and its payload. Null is ignored. Nothing may read the
/// payload after this.
///
/// # Safety
///
/// `r` is null, or came from one of this module's jobs and wasn't released.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_runtime_result_release(r: *mut JobResult) {
    if !r.is_null() {
        // SAFETY: the contract above: the box this module made, released once.
        drop(unsafe { Box::from_raw(r) });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KIND: &[u8] = b"cesium-runtime:test-archive";

    fn take(r: *mut JobResult) -> (u32, Vec<u8>) {
        // SAFETY: each result below comes from one of the exports, released once.
        unsafe {
            let status = cesium_runtime_result_status(r);
            let data = cesium_runtime_result_data(r);
            let bytes = cesium_runtime_result_bytes(r);
            let out = std::slice::from_raw_parts(data, bytes).to_vec();
            cesium_runtime_result_release(r);
            (status, out)
        }
    }

    #[test]
    fn opens_the_test_archive_and_answers_its_first_need_as_a_step() {
        let (status, step) = take(unsafe {
            cesium_runtime_source_open(KIND.as_ptr(), KIND.len(), std::ptr::null(), 0)
        });
        assert_eq!(status, STATUS_OK);
        assert_eq!(&step[0..4], b"CRSS");
        let word = |at: usize| u32::from_le_bytes(step[at..at + 4].try_into().unwrap());
        assert_eq!((word(16), word(20)), (0, 1)); // needs, one of them
        assert_eq!(word(32), 2); // a range
        assert_eq!(u64::from_le_bytes(step[48..56].try_into().unwrap()), 32); // the header's 32 bytes
    }

    #[test]
    fn refuses_an_unknown_kind_a_null_input_and_too_many_parts_with_a_message() {
        let mvt = b"mvt";
        let (status, message) = take(unsafe {
            cesium_runtime_source_open(mvt.as_ptr(), mvt.len(), std::ptr::null(), 0)
        });
        assert_eq!(status, STATUS_REFUSED);
        assert_eq!(message, b"a source kind the runtime doesn't read");

        let (status, _) = take(unsafe {
            cesium_runtime_source_open(KIND.as_ptr(), KIND.len(), std::ptr::null(), 4)
        });
        assert_eq!(status, STATUS_BAD_POINTER);
        let (status, _) = take(unsafe {
            cesium_runtime_source_feed(
                KIND.as_ptr(),
                KIND.len(),
                std::ptr::null(),
                0,
                0,
                std::ptr::null(),
                32,
            )
        });
        assert_eq!(status, STATUS_BAD_POINTER);

        let (status, message) = take(unsafe {
            cesium_runtime_source_decode(
                KIND.as_ptr(),
                KIND.len(),
                std::ptr::null(),
                0,
                0,
                0,
                0,
                std::ptr::null(),
                MAX_NEEDS + 1,
            )
        });
        assert_eq!(status, STATUS_REFUSED);
        assert_eq!(message, b"a step past MAX_NEEDS");
        let (status, _) = take(unsafe {
            cesium_runtime_source_decode(
                KIND.as_ptr(),
                KIND.len(),
                std::ptr::null(),
                0,
                0,
                0,
                0,
                std::ptr::null(),
                1,
            )
        });
        assert_eq!(status, STATUS_BAD_POINTER);

        // Releasing null is ignored.
        unsafe { cesium_runtime_result_release(std::ptr::null_mut()) };
    }
}
