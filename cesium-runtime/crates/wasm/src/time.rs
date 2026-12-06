//! The time side channel's job type (CS-1804): a channel and a scene time
//! in, the evaluated columns out (`cesium-time-channel`), through the same
//! plain C interface and result as the source jobs (`source.rs`): inputs
//! borrowed for the call, a result the runtime's until released.

use cesium_time_channel::{ChannelView, evaluate};

use crate::STATUS_OK;
use crate::source::{Data, JobResult, STATUS_REFUSED, bad_pointer, input, result};

/// Evaluates a time side channel (`CRTC`) at `tt`, TT seconds past J2000:
/// on `STATUS_OK` the result holds the evaluated columns (`CRTV`);
/// otherwise the refusal's fixed text, as UTF-8.
///
/// # Safety
///
/// `channel` is null with a length of 0, or points to `channel_len`
/// readable bytes for the call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_runtime_time_evaluate(
    channel: *const u8,
    channel_len: usize,
    tt: f64,
) -> *mut JobResult {
    // SAFETY: the caller's contract above.
    let Some(bytes) = (unsafe { input(channel, channel_len) }) else {
        return bad_pointer();
    };
    let evaluated = ChannelView::new(bytes).and_then(|view| evaluate(&view, tt));
    match evaluated {
        Ok(columns) => result(STATUS_OK, Data::Bytes(columns.into_bytes())),
        Err(refusal) => result(STATUS_REFUSED, Data::Bytes(refusal.0.as_bytes().to_vec())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::source::{
        cesium_runtime_result_bytes, cesium_runtime_result_data, cesium_runtime_result_release,
        cesium_runtime_result_status,
    };
    use cesium_time_channel::{ChannelBuilder, EvaluatedView, Interval};

    fn take(r: *mut JobResult) -> (u32, Vec<u8>) {
        unsafe {
            let status = cesium_runtime_result_status(r);
            let data = cesium_runtime_result_data(r);
            let len = cesium_runtime_result_bytes(r);
            let bytes = std::slice::from_raw_parts(data, len).to_vec();
            cesium_runtime_result_release(r);
            (status, bytes)
        }
    }

    #[test]
    fn evaluates_a_channel_and_refuses_bytes_that_are_not_one() {
        let mut b = ChannelBuilder::new(2);
        b.availability(1, vec![Interval::closed(0.0, 10.0)]);
        let channel = b.build().unwrap();
        let (status, bytes) =
            take(unsafe { cesium_runtime_time_evaluate(channel.as_ptr(), channel.len(), 20.0) });
        assert_eq!(status, STATUS_OK);
        let view = EvaluatedView::new(&bytes).unwrap();
        assert_eq!((view.available(0), view.available(1)), (true, false));

        let (status, message) =
            take(unsafe { cesium_runtime_time_evaluate(b"nope".as_ptr(), 4, 0.0) });
        assert_eq!(status, STATUS_REFUSED);
        assert!(
            String::from_utf8(message)
                .unwrap()
                .contains("shorter than its header")
        );
        let (status, _) = take(unsafe { cesium_runtime_time_evaluate(std::ptr::null(), 8, 0.0) });
        assert_eq!(status, crate::STATUS_BAD_POINTER);
    }
}
