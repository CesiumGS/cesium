//! The shader module's WebAssembly exports (CS-57, `docs/design/wgsl-input.md`,
//! section 4.3): a plain C interface with no bindings generator, as the
//! runtime's own module has (`crates/wasm`). A caller reserves memory in the
//! module (`cesium_shader_alloc`), copies a UTF-8 WGSL source in, calls a job,
//! reads the answer from the module's result buffer and frees what it
//! reserved. `wasm/cesium_shader.js` is the browser's and Node's side.
//!
//! One result at a time, kept until the next call: a module instance is one
//! thread's, and a worker pool runs one instance per worker. A job's status
//! says what the result is:
//!
//! - `STATUS_OK`: for `cesium_shader_validate`, an empty result; for
//!   `cesium_shader_glsl`, a JSON object `{"code", "uniformBlocks",
//!   "textures"}` (the fields of `Glsl`).
//!   for `cesium_shader_names`, a JSON array of the module's scope names.
//! - `STATUS_REFUSED`: naga's error text.
//! - `STATUS_BAD_ARGUMENT`: a pointer, text or stage the module can't read.
//!
//! The exports trust that each pointer and length name bytes inside one block
//! from `cesium_shader_alloc`; the caller (`wasm/cesium_shader.js`) keeps them
//! in range.

use std::alloc::{Layout, alloc, dealloc};
use std::cell::RefCell;

use crate::{Stage, module_scope_names, validate_wgsl, write_glsl};

/// A job's status: it ran.
pub const STATUS_OK: u32 = 0;
/// A job's status: naga refused the source; the result is its message.
pub const STATUS_REFUSED: u32 = 1;
/// A job's status: a null pointer, text that isn't UTF-8, or an unknown stage.
pub const STATUS_BAD_ARGUMENT: u32 = 2;

/// Stage numbers the module takes.
pub const STAGE_VERTEX: u32 = 0;
pub const STAGE_FRAGMENT: u32 = 1;

const ALIGN: usize = 8;

thread_local! {
    static RESULT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn set_result(bytes: Vec<u8>) {
    RESULT.with(|r| *r.borrow_mut() = bytes);
}

/// Reserves `len` bytes. Null for zero bytes or when memory is out.
#[unsafe(no_mangle)]
pub extern "C" fn cesium_shader_alloc(len: usize) -> *mut u8 {
    match Layout::from_size_align(len, ALIGN) {
        Ok(layout) if len > 0 => unsafe { alloc(layout) },
        _ => std::ptr::null_mut(),
    }
}

/// Frees a block from `cesium_shader_alloc`, with the length it was given.
///
/// # Safety
/// `ptr` and `len` must be a block `cesium_shader_alloc` returned.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_shader_free(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    if let Ok(layout) = Layout::from_size_align(len, ALIGN) {
        unsafe { dealloc(ptr, layout) };
    }
}

/// Where the last job's result starts.
#[unsafe(no_mangle)]
pub extern "C" fn cesium_shader_result_ptr() -> *const u8 {
    RESULT.with(|r| r.borrow().as_ptr())
}

/// How many bytes the last job's result holds.
#[unsafe(no_mangle)]
pub extern "C" fn cesium_shader_result_len() -> usize {
    RESULT.with(|r| r.borrow().len())
}

/// # Safety
/// `ptr` must point at `len` readable bytes.
unsafe fn text<'a>(ptr: *const u8, len: usize) -> Option<&'a str> {
    if ptr.is_null() {
        return None;
    }
    std::str::from_utf8(unsafe { std::slice::from_raw_parts(ptr, len) }).ok()
}

/// Parses and validates WGSL: every flag on, no optional capability.
///
/// # Safety
/// `src` and `src_len` must name readable bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_shader_validate(src: *const u8, src_len: usize) -> u32 {
    let Some(source) = (unsafe { text(src, src_len) }) else {
        set_result(Vec::new());
        return STATUS_BAD_ARGUMENT;
    };
    match validate_wgsl(source) {
        Ok(()) => {
            set_result(Vec::new());
            STATUS_OK
        }
        Err(message) => {
            set_result(message.into_bytes());
            STATUS_REFUSED
        }
    }
}

/// Writes one entry point as GLSL ES 3.00 for WebGL 2 (`write_glsl`).
///
/// # Safety
/// `src` and `entry` must name readable bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_shader_glsl(
    src: *const u8,
    src_len: usize,
    stage: u32,
    entry: *const u8,
    entry_len: usize,
) -> u32 {
    let (Some(source), Some(entry)) =
        (unsafe { text(src, src_len) }, unsafe { text(entry, entry_len) })
    else {
        set_result(Vec::new());
        return STATUS_BAD_ARGUMENT;
    };
    let stage = match stage {
        STAGE_VERTEX => Stage::Vertex,
        STAGE_FRAGMENT => Stage::Fragment,
        _ => {
            set_result(Vec::new());
            return STATUS_BAD_ARGUMENT;
        }
    };
    match write_glsl(source, stage, entry) {
        Ok(glsl) => {
            set_result(glsl.to_json().into_bytes());
            STATUS_OK
        }
        Err(message) => {
            set_result(message.into_bytes());
            STATUS_REFUSED
        }
    }
}

/// Lists the module-scope names of valid WGSL (`module_scope_names`).
///
/// # Safety
/// `src` and `src_len` must name readable bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cesium_shader_names(src: *const u8, src_len: usize) -> u32 {
    let Some(source) = (unsafe { text(src, src_len) }) else {
        set_result(Vec::new());
        return STATUS_BAD_ARGUMENT;
    };
    match module_scope_names(source) {
        Ok(names) => {
            set_result(crate::names_json(&names).into_bytes());
            STATUS_OK
        }
        Err(message) => {
            set_result(message.into_bytes());
            STATUS_REFUSED
        }
    }
}
