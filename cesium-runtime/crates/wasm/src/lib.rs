//! The runtime's WebAssembly module for browsers (CS-1324).
//!
//! Its job types: the trivial `scale` job; the source framework's open,
//! feed, tile and decode (CS-1795, `source.rs`), whose results are decoded
//! tiles a viewer reads in place; the 3D Tiles decoder's tileset decode
//! (CS-1437, `tileset.rs`), whose result is a tile table; the time side
//! channel's evaluate (CS-1804, `time.rs`), whose result is the evaluated
//! columns; and the text jobs (CS-1326), glyph tables and label shaping, as
//! packet jobs (`cesium_runtime_job`).
//!
//! A plain C interface, with no bindings generator: a caller reserves
//! memory in the module (`cesium_runtime_alloc`), copies a column in, runs a
//! job on it, copies the answer out and frees the memory. The same interface
//! serves another engine's C caller later (CS-1129 A). The browser's side is
//! `wasm/cesium_runtime_jobs.js`, which runs these exports as job types on a
//! worker pool, on transferred buffers, with no shared memory.
//!
//! The exports don't panic on a bad argument they can see: a null or
//! misaligned column pointer returns a status, and a zero-byte or failed
//! allocation returns null. They can't see everything. `cesium_runtime_free`
//! trusts its pointer and size, and `cesium_runtime_scale_f32` trusts that
//! `count` values start at its pointer inside one block from
//! `cesium_runtime_alloc`: an in-range pointer with a count that runs past
//! its block is undefined behavior, and the caller (the job types in
//! `wasm/cesium_runtime_jobs.js`) is what keeps it in range.

use std::alloc::{Layout, alloc, dealloc};

mod source;
mod tileset;
mod time;

pub use source::{
    JobResult, STATUS_REFUSED, cesium_runtime_result_bytes, cesium_runtime_result_data,
    cesium_runtime_result_release, cesium_runtime_result_status, cesium_runtime_source_decode,
    cesium_runtime_source_feed, cesium_runtime_source_open, cesium_runtime_source_tile,
};
pub use tileset::cesium_runtime_tileset_decode;
pub use time::cesium_runtime_time_evaluate;

/// The alignment of every block `cesium_runtime_alloc` returns: enough for
/// any column type a job takes (`f64`, `u64`).
const ALIGN: usize = 8;

/// A job's status: it ran.
pub const STATUS_OK: u32 = 0;
/// A job's status: its column's pointer was null, or wasn't aligned for its type.
pub const STATUS_BAD_POINTER: u32 = 1;
// `STATUS_REFUSED` (2), from `source.rs`, is also a packet job's status: the
// job refused its input, and the result block holds the reason as UTF-8 text.
/// A packet job's status: no job has that number.
pub const STATUS_UNKNOWN_JOB: u32 = 3;
/// A packet job's status: there was no memory for the result.
pub const STATUS_NO_MEMORY: u32 = 4;

/// A decimal part of a version string (`"12"` is 12), or `None` when it has
/// no digits, any other character, or a value of 256 or more: the packed
/// version gives each part one byte, and a larger one would spill into its
/// neighbor.
const fn version_part(text: &str) -> Option<u32> {
    let bytes = text.as_bytes();
    if bytes.is_empty() {
        return None;
    }
    let mut value = 0u32;
    let mut i = 0;
    while i < bytes.len() {
        let digit = bytes[i];
        if digit < b'0' || digit > b'9' {
            return None;
        }
        value = value * 10 + (digit - b'0') as u32;
        if value > 255 {
            return None;
        }
        i += 1;
    }
    Some(value)
}

/// `major << 16 | minor << 8 | patch`, or `None` when a part is refused
/// (`version_part`).
const fn pack_version(major: &str, minor: &str, patch: &str) -> Option<u32> {
    match (
        version_part(major),
        version_part(minor),
        version_part(patch),
    ) {
        (Some(major), Some(minor), Some(patch)) => Some((major << 16) | (minor << 8) | patch),
        _ => None,
    }
}

/// The package's version, `major << 16 | minor << 8 | patch`, from the
/// workspace's version (Cargo.toml's `workspace.package.version`). A part of
/// 256 or more stops the build.
pub const VERSION: u32 = match pack_version(
    env!("CARGO_PKG_VERSION_MAJOR"),
    env!("CARGO_PKG_VERSION_MINOR"),
    env!("CARGO_PKG_VERSION_PATCH"),
) {
    Some(version) => version,
    None => panic!("the workspace's version has a part that isn't 0 to 255"),
};

/// The module's version, `major << 16 | minor << 8 | patch`. Its job types
/// refuse a module whose version isn't theirs.
#[unsafe(no_mangle)]
pub extern "C" fn cesium_runtime_version() -> u32 {
    VERSION
}

/// Reserves `bytes` bytes, aligned to 8, or returns null for zero bytes or
/// when there's no memory.
#[unsafe(no_mangle)]
pub extern "C" fn cesium_runtime_alloc(bytes: usize) -> *mut u8 {
    match Layout::from_size_align(bytes, ALIGN) {
        // SAFETY: the layout's size isn't zero.
        Ok(layout) if bytes > 0 => unsafe { alloc(layout) },
        _ => std::ptr::null_mut(),
    }
}

/// Frees a block from `cesium_runtime_alloc`, given its size. Null is ignored.
///
/// # Safety
///
/// `ptr` is null or came from `cesium_runtime_alloc(bytes)` and wasn't freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_runtime_free(ptr: *mut u8, bytes: usize) {
    if ptr.is_null() {
        return;
    }
    if let Ok(layout) = Layout::from_size_align(bytes, ALIGN) {
        // SAFETY: the caller's contract above.
        unsafe { dealloc(ptr, layout) }
    }
}

/// The trivial job (`cesium_styling::scale_column`): multiplies `count`
/// single-precision values at `ptr` by `factor`, in place.
///
/// # Safety
///
/// `ptr` points to `count` values the caller owns, inside one block from
/// `cesium_runtime_alloc`. A count that runs past that block is undefined
/// behavior: this function can refuse a null or misaligned pointer, but not
/// a count that is too large. An empty column may pass any pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_runtime_scale_f32(ptr: *mut f32, count: usize, factor: f32) -> u32 {
    if count == 0 {
        return STATUS_OK;
    }
    if ptr.is_null() || !ptr.is_aligned() {
        return STATUS_BAD_POINTER;
    }
    // SAFETY: the caller's contract above; null and misalignment are refused.
    let values = unsafe { std::slice::from_raw_parts_mut(ptr, count) };
    cesium_styling::scale_column(values, factor);
    STATUS_OK
}

/// Runs a packet job (`cesium_styling::text_jobs`: glyph tables and label
/// shaping): `input_len` bytes at `input` hold the job's packet
/// (`cesium_styling::packet`), and the result's packet is written to a new
/// block from `cesium_runtime_alloc`, its address at `*out_ptr` and its
/// length at `*out_len`. The caller frees it with `cesium_runtime_free`.
///
/// On `STATUS_REFUSED` the block holds the reason as UTF-8 text instead, and
/// on any other status no block was made and the outputs are zero.
///
/// # Safety
///
/// `input` points to `input_len` bytes inside one block from
/// `cesium_runtime_alloc`, as for `cesium_runtime_scale_f32`; `out_ptr` and
/// `out_len` point to room for a pointer and a `usize`. Null and misaligned
/// pointers are refused, a length that runs past the block is undefined
/// behavior.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_runtime_job(
    job: u32,
    input: *const u8,
    input_len: usize,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> u32 {
    if out_ptr.is_null() || !out_ptr.is_aligned() || out_len.is_null() || !out_len.is_aligned() {
        return STATUS_BAD_POINTER;
    }
    // SAFETY: both are non-null and aligned, and the caller owns the room.
    unsafe {
        out_ptr.write(std::ptr::null_mut());
        out_len.write(0);
    }
    if input.is_null() {
        return STATUS_BAD_POINTER;
    }
    // SAFETY: the caller's contract above; null is refused.
    let bytes = unsafe { std::slice::from_raw_parts(input, input_len) };
    let (status, result) = match cesium_styling::text_jobs::run_job(job, bytes) {
        Ok(packet) => (STATUS_OK, packet),
        Err(cesium_styling::text_jobs::JobError::UnknownJob) => {
            return STATUS_UNKNOWN_JOB;
        }
        Err(cesium_styling::text_jobs::JobError::Refused(reason)) => {
            (STATUS_REFUSED, reason.into_bytes())
        }
    };
    let block = cesium_runtime_alloc(result.len());
    if block.is_null() {
        return STATUS_NO_MEMORY;
    }
    // SAFETY: the block holds `result.len()` bytes, and out_ptr and out_len are valid.
    unsafe {
        std::ptr::copy_nonoverlapping(result.as_ptr(), block, result.len());
        out_ptr.write(block);
        out_len.write(result.len());
    }
    status
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packs_the_workspace_version() {
        let major: u32 = env!("CARGO_PKG_VERSION_MAJOR").parse().unwrap();
        let minor: u32 = env!("CARGO_PKG_VERSION_MINOR").parse().unwrap();
        let patch: u32 = env!("CARGO_PKG_VERSION_PATCH").parse().unwrap();
        assert_eq!(
            cesium_runtime_version(),
            (major << 16) | (minor << 8) | patch
        );
    }

    #[test]
    fn packs_each_part_in_its_own_byte_and_refuses_a_part_of_256_or_more() {
        assert_eq!(pack_version("0", "1", "0"), Some(0x00_01_00));
        assert_eq!(pack_version("1", "2", "3"), Some(0x01_02_03));
        assert_eq!(pack_version("255", "255", "255"), Some(0xFF_FF_FF));
        for refused in [
            pack_version("0", "256", "0"),
            pack_version("256", "0", "0"),
            pack_version("0", "0", "256"),
            pack_version("0", "0", "99999999999"),
            pack_version("", "0", "0"),
            pack_version("0", "1a", "0"),
            pack_version("0", "-1", "0"),
        ] {
            assert_eq!(refused, None);
        }
    }

    #[test]
    fn runs_the_trivial_job_through_the_c_interface() {
        let bytes = 4 * size_of::<f32>();
        let ptr = cesium_runtime_alloc(bytes) as *mut f32;
        assert!(!ptr.is_null());
        assert_eq!(ptr as usize % ALIGN, 0);
        unsafe {
            std::slice::from_raw_parts_mut(ptr, 4).copy_from_slice(&[1.0, 2.0, -4.5, 0.25]);
            assert_eq!(cesium_runtime_scale_f32(ptr, 4, 2.0), STATUS_OK);
            assert_eq!(std::slice::from_raw_parts(ptr, 4), &[2.0, 4.0, -9.0, 0.5]);
            cesium_runtime_free(ptr as *mut u8, bytes);
        }
    }

    #[test]
    fn refuses_a_null_or_misaligned_column_and_allows_an_empty_one() {
        assert!(cesium_runtime_alloc(0).is_null());
        unsafe {
            assert_eq!(
                cesium_runtime_scale_f32(std::ptr::null_mut(), 0, 2.0),
                STATUS_OK
            );
            assert_eq!(
                cesium_runtime_scale_f32(std::ptr::null_mut(), 3, 2.0),
                STATUS_BAD_POINTER
            );
            let block = cesium_runtime_alloc(16);
            let misaligned = block.add(1) as *mut f32;
            assert_eq!(
                cesium_runtime_scale_f32(misaligned, 2, 2.0),
                STATUS_BAD_POINTER
            );
            cesium_runtime_free(block, 16);
            cesium_runtime_free(std::ptr::null_mut(), 16);
        }
    }

    #[test]
    fn runs_a_packet_job_and_frees_its_block() {
        use cesium_styling::packet::{Reader, Writer};
        let font = include_bytes!("../../../wasm/fonts/NotoSans-Latin-Regular.ttf");
        let mut w = Writer::new();
        w.bytes(font);
        let packet = w.finish().unwrap();
        let input = cesium_runtime_alloc(packet.len());
        let (mut out, mut len) = (std::ptr::null_mut(), 0usize);
        unsafe {
            std::ptr::copy_nonoverlapping(packet.as_ptr(), input, packet.len());
            let status = cesium_runtime_job(1, input, packet.len(), &mut out, &mut len);
            assert_eq!(status, STATUS_OK);
            assert!(!out.is_null());
            assert_eq!(out as usize % ALIGN, 0);
            let result = std::slice::from_raw_parts(out, len);
            assert_eq!(Reader::parse(result).unwrap().u32s(0).unwrap().len(), 381);
            cesium_runtime_free(out, len);
            cesium_runtime_free(input, packet.len());
        }
    }

    #[test]
    fn a_packet_job_reports_a_refusal_an_unknown_job_and_a_bad_pointer() {
        let bytes = cesium_runtime_alloc(8);
        let (mut out, mut len) = (std::ptr::null_mut(), 0usize);
        unsafe {
            std::ptr::copy_nonoverlapping(b"not pack".as_ptr(), bytes, 8);
            assert_eq!(
                cesium_runtime_job(7, bytes, 8, &mut out, &mut len),
                STATUS_UNKNOWN_JOB
            );
            assert!(out.is_null() && len == 0);
            assert_eq!(
                cesium_runtime_job(1, bytes, 8, &mut out, &mut len),
                STATUS_REFUSED
            );
            let reason = std::str::from_utf8(std::slice::from_raw_parts(out, len)).unwrap();
            assert_eq!(reason, "the packet doesn't start with its magic");
            cesium_runtime_free(out, len);
            assert_eq!(
                cesium_runtime_job(1, std::ptr::null(), 8, &mut out, &mut len),
                STATUS_BAD_POINTER
            );
            assert_eq!(
                cesium_runtime_job(1, bytes, 8, std::ptr::null_mut(), &mut len),
                STATUS_BAD_POINTER
            );
            cesium_runtime_free(bytes, 8);
        }
    }
}
