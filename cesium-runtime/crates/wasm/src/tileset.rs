//! The 3D Tiles decoder's job type (CS-1437): tileset JSON in, a tile
//! table out (`cesium-3d-tiles`), through the same plain C interface and
//! result as the source framework's jobs (`source.rs`): the input is
//! borrowed for the call, and the result is the runtime's until released.

use cesium_3d_tiles::decode_tileset;
use cesium_decoded_tile::Budget;

use crate::STATUS_OK;
use crate::source::{Data, JobResult, bad_pointer, input, refused, result};

/// Parses `json_len` bytes of tileset JSON at `json` and flattens its tree
/// into a tile table: the result's payload on `STATUS_OK`, aligned to 8;
/// otherwise the refusal's message.
///
/// # Safety
///
/// `json` is null with a length of 0, or points to `json_len` readable
/// bytes for the call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_runtime_tileset_decode(
    json: *const u8,
    json_len: usize,
) -> *mut JobResult {
    // SAFETY: the contract above.
    let Some(json) = (unsafe { input(json, json_len) }) else {
        return bad_pointer();
    };
    // The input is the host's copy into this module's memory: it counts
    // against the job's budget beside everything the decoder keeps.
    let mut budget = Budget::job();
    if let Err(refusal) = budget.charge(json.len() as u64) {
        return refused(refusal);
    }
    match decode_tileset(json, &mut budget) {
        Ok(table) => result(STATUS_OK, Data::Table(table)),
        Err(refusal) => refused(refusal),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::source::{
        STATUS_REFUSED, cesium_runtime_result_bytes, cesium_runtime_result_data,
        cesium_runtime_result_release, cesium_runtime_result_status,
    };
    use crate::STATUS_BAD_POINTER;

    #[test]
    fn decodes_tileset_json_into_an_aligned_table_and_refuses_with_text() {
        let json = br#"{"root": {"boundingVolume": {"sphere": [0, 0, 0, 1]}}}"#;
        unsafe {
            let r = cesium_runtime_tileset_decode(json.as_ptr(), json.len());
            assert_eq!(cesium_runtime_result_status(r), STATUS_OK);
            let data = cesium_runtime_result_data(r);
            assert_eq!(data as usize % 8, 0);
            let bytes = std::slice::from_raw_parts(data, cesium_runtime_result_bytes(r));
            assert!(cesium_3d_tiles::TableView::new(bytes).is_ok());
            cesium_runtime_result_release(r);

            let r = cesium_runtime_tileset_decode(b"[]".as_ptr(), 2);
            assert_eq!(cesium_runtime_result_status(r), STATUS_REFUSED);
            let message = std::slice::from_raw_parts(
                cesium_runtime_result_data(r),
                cesium_runtime_result_bytes(r),
            );
            assert_eq!(message, b"tileset JSON isn't an object");
            cesium_runtime_result_release(r);

            let r = cesium_runtime_tileset_decode(std::ptr::null(), 4);
            assert_eq!(cesium_runtime_result_status(r), STATUS_BAD_POINTER);
            cesium_runtime_result_release(r);
        }
    }
}
