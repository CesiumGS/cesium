//! The runtime's C interface for native hosts (CS-1781; CS-1457's note,
//! `docs/design/cesium-runtime-and-cesium-native.md` in Cesium 2.0's
//! repository, section 5).
//!
//! It runs the same job types on the same plain-data payloads as the
//! WebAssembly module (`crates/wasm`), behind functions a C, C++, C# or
//! Python host can call. Its header, `c/cesium_runtime.h`, is generated from
//! this file by cbindgen and committed.
//!
//! The rules every function keeps:
//!
//! - **Inputs are borrowed** for the call only. The runtime keeps no pointer
//!   to a payload's columns after it returns.
//! - **Results are the runtime's** until the host releases them, with one
//!   call (`cr_result_release`). A result is immutable, so any thread may
//!   read it, and any thread may release it, once. A release must come
//!   after every read of the result and of its column views: the release
//!   frees them, and nothing waits for a reader.
//! - **Errors are values:** a status, and a message written into room the
//!   host provides (`cr_message`).
//! - **No panic crosses the interface.** Every exported function runs its
//!   body inside `guard`, which catches an unwind and returns
//!   `CR_STATUS_PANIC` with the panic's message. A test reads this file and
//!   fails on an export that doesn't. Catching needs unwinding, so the
//!   library is built with the workspace's `native` profile
//!   (`panic = "unwind"`), and a build that aborts on a panic stops here, at
//!   compile time. Rust's default panic hook still prints the message to the
//!   process's standard error; the runtime leaves the hook to the host.
//! - **Out of memory:** only the reservation for a result's column is
//!   fallible: it returns `CR_STATUS_NO_MEMORY`. Any other allocation (the
//!   result's box and its column list, a message's text) aborts the process
//!   when it fails, as Rust's allocator does everywhere; that can't be
//!   caught, and no panic crosses.
//! - **Alignment:** every pointer the host builds and the runtime reads or
//!   writes through (`error`, `out`, `payload`, `values`) must be aligned for
//!   its type. The runtime checks each before it dereferences it: a
//!   misaligned `out`, `payload` or `values` is `CR_STATUS_BAD_ARGUMENT`,
//!   and for a misaligned `error` it writes no message. (A `result` comes
//!   from this library, so it isn't checked.)
//! - **Versions are separate** (CS-1779): the C interface, each payload
//!   format, each styling language and each layout the styling stages write
//!   (the attribute formats, the billboard and decal records, the ramp table
//!   and the terrain sample: cesium-styling's README) carry their own
//!   `major.minor`. What a
//!   minor version may add: new functions, new constants, new job types and
//!   new status or column-type values; and new fields at the end of a payload
//!   struct the host passes in. A host built against an older minor version
//!   passes a shorter struct, so the runtime never forms a reference to the
//!   whole `cr_scale_payload` (a reference asserts that its full size is
//!   readable, which is undefined behavior for a shorter struct even if the
//!   new field is never read). It reads `version` first, through the raw
//!   pointer, and then each field through the raw pointer
//!   (`ptr::addr_of!((*payload).field).read()`), a field added after 0.1
//!   only when the host's `version.minor` has it. What it never changes within a
//!   major version: any existing function's signature, and the layout of
//!   `cr_version`, `cr_column` and `cr_message` (a host holds these by value
//!   or by pointer in room it sized itself). A change to those, or to an
//!   existing field, is a major version. The runtime refuses, by name, another major version,
//!   or a newer minor version than it has. Until 1.0, hosts also pin one
//!   exact runtime release (`cr_runtime_version`).

#![allow(non_camel_case_types)]

#[cfg(not(panic = "unwind"))]
compile_error!(
    "cesium-runtime-c catches panics at its exports, which needs unwinding: build it with `--profile native` (panic = \"unwind\"), not the release profile, which aborts"
);

use std::ffi::{CStr, c_char, c_void};
use std::panic::{AssertUnwindSafe, catch_unwind};

/// What a call returned: `CR_STATUS_OK`, or why it didn't run.
pub type cr_status = u32;
/// The call ran.
pub const CR_STATUS_OK: cr_status = 0;
/// An argument was null where it can't be, misaligned, too large, or a name
/// that isn't UTF-8 or has no NUL within `CR_NAME_MAX` bytes.
pub const CR_STATUS_BAD_ARGUMENT: cr_status = 1;
/// A version was refused: another major version, a newer minor version, or
/// a name the runtime doesn't know. The message names it.
pub const CR_STATUS_REFUSED_VERSION: cr_status = 2;
/// The runtime couldn't reserve the memory for a result's column. Other
/// allocation failures abort the process.
pub const CR_STATUS_NO_MEMORY: cr_status = 3;
/// The runtime panicked. It caught the panic at the interface; the message
/// holds the panic's own. The call's outputs are as if it failed.
pub const CR_STATUS_PANIC: cr_status = 4;

/// A version: `major.minor`. A minor version only adds to its major
/// version (the rule is under "Versions are separate" in this file's
/// module docs and in cesium-runtime's README), so a runtime reads every
/// minor version up to its own. This struct never changes within a major
/// version: it is returned by value.
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct cr_version {
    pub major: u32,
    pub minor: u32,
}

/// Room the host provides for an error's message, as UTF-8.
///
/// On an error the runtime writes as much of the message as fits in
/// `capacity - 1` bytes, ending on a whole character, then a NUL, and sets
/// `length` to the whole message's length in bytes, without the NUL: a
/// `length` of `capacity` or more means it was cut short. On success it sets
/// `length` to 0 and writes an empty string. A null `cr_message`, or a null
/// `text` or zero `capacity`, gets no text.
#[repr(C)]
pub struct cr_message {
    pub text: *mut c_char,
    pub capacity: usize,
    pub length: usize,
}

/// Which kind of thing a version belongs to (`cr_version_of`, `cr_require`).
pub type cr_versioned = u32;
/// The C interface itself: its functions and their ownership rules. It has
/// no name; pass null.
pub const CR_VERSIONED_INTERFACE: cr_versioned = 0;
/// A payload format, named by its job type (`CR_SCALE_JOB`).
pub const CR_VERSIONED_PAYLOAD: cr_versioned = 1;
/// A styling language, named by its front end's language name. The runtime
/// has no front end yet, so it knows no language name and refuses each.
pub const CR_VERSIONED_LANGUAGE: cr_versioned = 2;
/// A layout the styling stages write or read, named by its version kind
/// (`CR_ATTRIBUTES_LAYOUT`, `CR_BILLBOARD_LAYOUT`, `CR_DECAL_LAYOUT`,
/// `CR_RAMP_LAYOUT`, `CR_TERRAIN_SAMPLE_LAYOUT`). A viewer built for `x.m` of
/// a layout reads every `x.n`: shape buffers and terrain sample columns give
/// their stride in their header and a ramp table its header's length, so a
/// field a minor version adds after the last is skipped; attribute columns
/// have no header, so a minor version adds an attribute, never a field, and
/// an attribute's format is fixed for its major version. A minor version may
/// also add a flag bit, an orientation mode or a generator. Since interface
/// version 0.2.
pub const CR_VERSIONED_LAYOUT: cr_versioned = 3;

/// The C interface's major version, which this header declares.
pub const CR_INTERFACE_VERSION_MAJOR: u32 = 0;
/// The C interface's minor version, which this header declares. 0.2 added
/// `CR_VERSIONED_LAYOUT` and the layouts' constants.
pub const CR_INTERFACE_VERSION_MINOR: u32 = 2;

/// The attribute formats `evaluate` writes: one value per element, per
/// attribute. `cbindgen.toml` declares the name in the header, and a test
/// checks it against cesium-styling's.
pub const CR_ATTRIBUTES_LAYOUT: &str = "cesium-runtime:attributes";
/// The attribute formats' major version.
pub const CR_ATTRIBUTES_LAYOUT_VERSION_MAJOR: u32 = 0;
/// The attribute formats' minor version.
pub const CR_ATTRIBUTES_LAYOUT_VERSION_MINOR: u32 = 1;
/// The billboard record and its shape buffer.
pub const CR_BILLBOARD_LAYOUT: &str = "cesium-runtime:billboard";
/// The billboard record's major version.
pub const CR_BILLBOARD_LAYOUT_VERSION_MAJOR: u32 = 0;
/// The billboard record's minor version.
pub const CR_BILLBOARD_LAYOUT_VERSION_MINOR: u32 = 1;
/// The decal record and its shape buffer.
pub const CR_DECAL_LAYOUT: &str = "cesium-runtime:decal";
/// The decal record's major version.
pub const CR_DECAL_LAYOUT_VERSION_MAJOR: u32 = 0;
/// The decal record's minor version.
pub const CR_DECAL_LAYOUT_VERSION_MINOR: u32 = 1;
/// The ramp table a viewer samples per fragment.
pub const CR_RAMP_LAYOUT: &str = "cesium-runtime:ramp";
/// The ramp table's major version.
pub const CR_RAMP_LAYOUT_VERSION_MAJOR: u32 = 0;
/// The ramp table's minor version.
pub const CR_RAMP_LAYOUT_VERSION_MINOR: u32 = 1;
/// The per-item terrain sample `emit` reads.
pub const CR_TERRAIN_SAMPLE_LAYOUT: &str = "cesium-runtime:terrain-sample";
/// The terrain sample's major version.
pub const CR_TERRAIN_SAMPLE_LAYOUT_VERSION_MAJOR: u32 = 0;
/// The terrain sample's minor version.
pub const CR_TERRAIN_SAMPLE_LAYOUT_VERSION_MINOR: u32 = 1;

/// The trivial job's type, the WebAssembly module's job type of the same
/// name: a single-precision column times a factor. cbindgen writes no
/// string constants, so `cbindgen.toml` declares it in the header, and a
/// test checks the two agree.
pub const CR_SCALE_JOB: &str = "cesium-runtime:scale";
/// The scale job's payload format's major version.
pub const CR_SCALE_PAYLOAD_VERSION_MAJOR: u32 = 0;
/// The scale job's payload format's minor version.
pub const CR_SCALE_PAYLOAD_VERSION_MINOR: u32 = 1;
/// The scale job's one output column: its values, scaled.
pub const CR_SCALE_OUTPUT_VALUES: u32 = 0;

/// The scale job's payload: the same plain data as the WebAssembly job
/// type's (`values` and `factor`), with the payload format's version.
#[repr(C)]
pub struct cr_scale_payload {
    /// The payload format's version the host wrote: set it to
    /// `CR_SCALE_PAYLOAD_VERSION_MAJOR` and `_MINOR`.
    pub version: cr_version,
    /// `count` single-precision values, borrowed for the call only. May be
    /// null when `count` is 0.
    pub values: *const f32,
    pub count: usize,
    pub factor: f32,
}

/// The element type of a result's column.
pub type cr_column_type = u32;
/// No column: the result has none at that index.
pub const CR_COLUMN_NONE: cr_column_type = 0;
/// IEEE 754 single-precision values (`float`).
pub const CR_COLUMN_F32: cr_column_type = 1;

/// A view of one column of a result: valid until the result is released.
/// `data` is null when `count` is 0.
#[repr(C)]
pub struct cr_column {
    pub data: *const c_void,
    pub count: usize,
    pub kind: cr_column_type,
}

/// A job's output: owned by the runtime until `cr_result_release`.
/// Immutable, so any thread may read it.
pub struct cr_result {
    columns: Vec<Column>,
}

enum Column {
    F32(Vec<f32>),
}

/// The payload formats the runtime reads, by job type.
const PAYLOADS: &[(&str, cr_version)] = &[(
    CR_SCALE_JOB,
    cr_version {
        major: CR_SCALE_PAYLOAD_VERSION_MAJOR,
        minor: CR_SCALE_PAYLOAD_VERSION_MINOR,
    },
)];

/// The styling languages the runtime reads, by name. None yet: the front
/// ends' crates are empty, and a language joins this table with its first.
const LANGUAGES: &[(&str, cr_version)] = &[];

/// The styling stages' layouts, by version kind. A test checks this table
/// against cesium-styling's own (`cesium_styling::version::LAYOUTS`).
const LAYOUTS: &[(&str, cr_version)] = &[
    (
        CR_ATTRIBUTES_LAYOUT,
        cr_version {
            major: CR_ATTRIBUTES_LAYOUT_VERSION_MAJOR,
            minor: CR_ATTRIBUTES_LAYOUT_VERSION_MINOR,
        },
    ),
    (
        CR_BILLBOARD_LAYOUT,
        cr_version {
            major: CR_BILLBOARD_LAYOUT_VERSION_MAJOR,
            minor: CR_BILLBOARD_LAYOUT_VERSION_MINOR,
        },
    ),
    (
        CR_DECAL_LAYOUT,
        cr_version {
            major: CR_DECAL_LAYOUT_VERSION_MAJOR,
            minor: CR_DECAL_LAYOUT_VERSION_MINOR,
        },
    ),
    (
        CR_RAMP_LAYOUT,
        cr_version {
            major: CR_RAMP_LAYOUT_VERSION_MAJOR,
            minor: CR_RAMP_LAYOUT_VERSION_MINOR,
        },
    ),
    (
        CR_TERRAIN_SAMPLE_LAYOUT,
        cr_version {
            major: CR_TERRAIN_SAMPLE_LAYOUT_VERSION_MAJOR,
            minor: CR_TERRAIN_SAMPLE_LAYOUT_VERSION_MINOR,
        },
    ),
];

const INTERFACE: cr_version = cr_version {
    major: CR_INTERFACE_VERSION_MAJOR,
    minor: CR_INTERFACE_VERSION_MINOR,
};

/// The workspace's version, which the runtime's release is: `"0.1.0"`.
const RUNTIME_VERSION: &CStr =
    match CStr::from_bytes_with_nul(concat!(env!("CARGO_PKG_VERSION"), "\0").as_bytes()) {
        Ok(version) => version,
        Err(_) => panic!("the workspace's version holds a NUL"),
    };

/// Why a call didn't run: its status and message.
struct Refusal {
    status: cr_status,
    message: String,
}

fn refuse(status: cr_status, message: String) -> Refusal {
    Refusal { status, message }
}

fn bad(message: String) -> Refusal {
    refuse(CR_STATUS_BAD_ARGUMENT, format!("cesium-runtime: {message}"))
}

/// Writes `message` into the host's room (see `cr_message`). Never panics.
///
/// # Safety
///
/// `error` is null, or points to a `cr_message` whose `text` is null or
/// points to `capacity` writable bytes.
unsafe fn write_message(error: *mut cr_message, message: &str) {
    // SAFETY: the caller's contract above.
    if !error.is_aligned() {
        return;
    }
    // SAFETY: as above, and `error` is aligned.
    let Some(error) = (unsafe { error.as_mut() }) else {
        return;
    };
    error.length = message.len();
    if error.text.is_null() || error.capacity == 0 {
        return;
    }
    let mut fits = message.len().min(error.capacity - 1);
    while !message.is_char_boundary(fits) {
        fits -= 1;
    }
    // SAFETY: `text` has `capacity` bytes, and `fits + 1 <= capacity`.
    unsafe {
        std::ptr::copy_nonoverlapping(message.as_ptr(), error.text.cast::<u8>(), fits);
        *error.text.add(fits) = 0;
    }
}

/// The text of a caught panic's payload.
fn panic_text(payload: &(dyn std::any::Any + Send)) -> &str {
    if let Some(text) = payload.downcast_ref::<&str>() {
        text
    } else if let Some(text) = payload.downcast_ref::<String>() {
        text
    } else {
        "a panic with no message"
    }
}

/// Runs an export's body, catching an unwind: every export that returns a
/// status starts with this. On success it clears the host's message.
///
/// # Safety
///
/// As `write_message`, for `error`.
unsafe fn guard(error: *mut cr_message, body: impl FnOnce() -> Result<(), Refusal>) -> cr_status {
    let (status, message) = match catch_unwind(AssertUnwindSafe(body)) {
        Ok(Ok(())) => (CR_STATUS_OK, String::new()),
        Ok(Err(refusal)) => (refusal.status, refusal.message),
        Err(payload) => {
            let message = format!(
                "cesium-runtime: the runtime panicked: {}",
                panic_text(&*payload)
            );
            // Dropping a payload can panic in turn; that second payload is
            // leaked rather than dropped.
            if let Err(again) = catch_unwind(AssertUnwindSafe(move || drop(payload))) {
                std::mem::forget(again);
            }
            (CR_STATUS_PANIC, message)
        }
    };
    // SAFETY: the caller's contract above.
    unsafe { write_message(error, &message) };
    status
}

/// Runs an export's body that returns a value, not a status, catching an
/// unwind: such an export starts with this and returns `fallback` on a
/// panic.
fn guard_value<T>(fallback: T, body: impl FnOnce() -> T) -> T {
    match catch_unwind(AssertUnwindSafe(body)) {
        Ok(value) => value,
        Err(payload) => {
            if let Err(again) = catch_unwind(AssertUnwindSafe(move || drop(payload))) {
                std::mem::forget(again);
            }
            fallback
        }
    }
}

/// The longest name the runtime reads, NUL not counted. Every name it knows
/// is far shorter; a longer one, or one with no NUL within this many bytes,
/// is refused rather than scanned without end.
pub const CR_NAME_MAX: usize = 256;

/// Reads a name the host passed, scanning at most `CR_NAME_MAX + 1` bytes.
///
/// # Safety
///
/// `name` is null or a NUL-terminated string, or readable for `CR_NAME_MAX +
/// 1` bytes.
unsafe fn read_name<'a>(name: *const c_char, what: &str) -> Result<&'a str, Refusal> {
    if name.is_null() {
        return Err(bad(format!("{what}'s name is null")));
    }
    let mut length = 0;
    // SAFETY: the caller's contract above: each byte read is at or before
    // the NUL, or within the first `CR_NAME_MAX + 1`.
    while length <= CR_NAME_MAX && unsafe { *name.add(length) } != 0 {
        length += 1;
    }
    if length > CR_NAME_MAX {
        return Err(bad(format!(
            "{what}'s name has no end within {CR_NAME_MAX} bytes"
        )));
    }
    // SAFETY: `length` bytes were read and the next is the NUL.
    unsafe { CStr::from_ptr(name) }
        .to_str()
        .map_err(|_| bad(format!("{what}'s name isn't UTF-8")))
}

/// The version of the thing `kind` and `name` say, or its refusal, by name.
///
/// # Safety
///
/// `name` is null or a NUL-terminated string.
unsafe fn version_of(
    kind: cr_versioned,
    name: *const c_char,
) -> Result<(String, cr_version), Refusal> {
    let (what, table) = match kind {
        CR_VERSIONED_INTERFACE => return Ok(("the C interface".to_owned(), INTERFACE)),
        CR_VERSIONED_PAYLOAD => ("payload format", PAYLOADS),
        CR_VERSIONED_LANGUAGE => ("styling language", LANGUAGES),
        CR_VERSIONED_LAYOUT => ("layout", LAYOUTS),
        other => return Err(bad(format!("no kind of version {other}"))),
    };
    // SAFETY: the caller's contract above.
    let name = unsafe { read_name(name, &format!("a {what}")) }?;
    match table.iter().find(|(known, _)| *known == name) {
        Some((_, version)) => Ok((format!("the {what} `{name}`"), *version)),
        None => Err(refuse(
            CR_STATUS_REFUSED_VERSION,
            format!("cesium-runtime: this runtime has no {what} named `{name}`"),
        )),
    }
}

/// Whether a runtime that has `have` of `what` reads `wanted`: the same major
/// version, and a minor version no newer than its own.
fn check(what: &str, have: cr_version, wanted: cr_version) -> Result<(), Refusal> {
    let why = if wanted.major != have.major {
        "another major version"
    } else if wanted.minor > have.minor {
        "a newer minor version than it has"
    } else {
        return Ok(());
    };
    Err(refuse(
        CR_STATUS_REFUSED_VERSION,
        format!(
            "cesium-runtime: {what} is version {}.{} in this runtime, and the host asks for {}.{}, {why}, which it refuses",
            have.major, have.minor, wanted.major, wanted.minor
        ),
    ))
}

/// The C interface's version in this library. A host built against
/// `CR_INTERFACE_VERSION_MAJOR` and `_MINOR` checks it with `cr_require`.
#[unsafe(no_mangle)]
pub extern "C" fn cr_interface_version() -> cr_version {
    guard_value(INTERFACE, || INTERFACE)
}

/// The runtime's release, as text (`"0.1.0"`): what a host pins exactly
/// until 1.0. The string is static.
#[unsafe(no_mangle)]
pub extern "C" fn cr_runtime_version() -> *const c_char {
    guard_value(RUNTIME_VERSION.as_ptr(), || RUNTIME_VERSION.as_ptr())
}

/// Writes to `out` the version this runtime has of the thing `kind` and
/// `name` say. A name it doesn't know is refused, by name
/// (`CR_STATUS_REFUSED_VERSION`).
///
/// # Safety
///
/// `name` is null or a NUL-terminated string; `out` is null or writable;
/// `error` is as `cr_message` says.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cr_version_of(
    kind: cr_versioned,
    name: *const c_char,
    out: *mut cr_version,
    error: *mut cr_message,
) -> cr_status {
    // SAFETY: the caller's contract above.
    unsafe {
        guard(error, || {
            if out.is_null() || !out.is_aligned() {
                return Err(bad("cr_version_of: `out` is null or not aligned".to_owned()));
            }
            let (_, version) = version_of(kind, name)?;
            *out = version;
            Ok(())
        })
    }
}

/// Checks that this runtime reads version `wanted` of the thing `kind` and
/// `name` say: the same major version, and a minor version no newer than
/// its own. Otherwise it refuses, naming the thing and both versions.
///
/// # Safety
///
/// As `cr_version_of`, for `name` and `error`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cr_require(
    kind: cr_versioned,
    name: *const c_char,
    wanted: cr_version,
    error: *mut cr_message,
) -> cr_status {
    // SAFETY: the caller's contract above.
    unsafe {
        guard(error, || {
            let (what, have) = version_of(kind, name)?;
            check(&what, have, wanted)
        })
    }
}

/// The scale job (`CR_SCALE_JOB`): a copy of the payload's values, each
/// times `factor`, as the result's column `CR_SCALE_OUTPUT_VALUES`. The
/// payload is borrowed for the call; on success `*out` is a result the host
/// releases, and on any failure it is null.
///
/// # Safety
///
/// `payload` is null or points to a `cr_scale_payload` whose `values` holds
/// `count` readable values (or is anything when `count` is 0); `out` is null
/// or writable; `error` is as `cr_message` says.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cr_scale(
    payload: *const cr_scale_payload,
    out: *mut *mut cr_result,
    error: *mut cr_message,
) -> cr_status {
    // SAFETY: the caller's contract above.
    unsafe {
        guard(error, || {
            if !out.is_aligned() {
                return Err(bad("cr_scale: `out` isn't aligned".to_owned()));
            }
            let Some(out) = out.as_mut() else {
                return Err(bad("cr_scale: `out` is null".to_owned()));
            };
            *out = std::ptr::null_mut();
            if !payload.is_aligned() {
                return Err(bad("cr_scale: `payload` isn't aligned".to_owned()));
            }
            if payload.is_null() {
                return Err(bad("cr_scale: `payload` is null".to_owned()));
            }
            // The host's struct may be shorter than this runtime's (an older
            // minor version), so no `&cr_scale_payload` is formed: `version`
            // is read first through the raw pointer, then each field of 0.1.
            // A field added after 0.1 is read the same way, and only when
            // `version.minor` has it.
            let version = std::ptr::addr_of!((*payload).version).read();
            check(
                &format!("the payload format `{CR_SCALE_JOB}`"),
                PAYLOADS[0].1,
                version,
            )?;
            let count = std::ptr::addr_of!((*payload).count).read();
            let values_ptr = std::ptr::addr_of!((*payload).values).read();
            let factor = std::ptr::addr_of!((*payload).factor).read();
            if count > isize::MAX as usize / size_of::<f32>() {
                return Err(bad(format!(
                    "cr_scale: {count} values are more than a column can hold"
                )));
            }
            let input: &[f32] = if count == 0 {
                &[]
            } else if values_ptr.is_null() || !values_ptr.is_aligned() {
                return Err(bad(
                    "cr_scale: `values` is null or not aligned for a float".to_owned()
                ));
            } else {
                std::slice::from_raw_parts(values_ptr, count)
            };
            let mut values = Vec::new();
            values.try_reserve_exact(count).map_err(|_| {
                refuse(
                    CR_STATUS_NO_MEMORY,
                    format!("cesium-runtime: no memory for a result of {count} values"),
                )
            })?;
            values.extend_from_slice(input);
            cesium_styling::scale_column(&mut values, factor);
            *out = Box::into_raw(Box::new(cr_result {
                columns: vec![Column::F32(values)],
            }));
            Ok(())
        })
    }
}

/// The bytes a result's columns hold, for the host's memory budget; 0 for
/// null.
///
/// # Safety
///
/// `result` is null or a result the host hasn't released.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cr_result_bytes(result: *const cr_result) -> usize {
    guard_value(0, || {
        // SAFETY: the caller's contract above.
        let Some(result) = (unsafe { result.as_ref() }) else {
            return 0;
        };
        result
            .columns
            .iter()
            .map(|column| match column {
                Column::F32(values) => size_of_val(values.as_slice()),
            })
            .sum()
    })
}

/// A view of the result's column at `index`, valid until the result is
/// released; `CR_COLUMN_NONE` with null data when there is none.
///
/// # Safety
///
/// `result` is null or a result the host hasn't released.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cr_result_column(result: *const cr_result, index: u32) -> cr_column {
    let none = || cr_column {
        data: std::ptr::null(),
        count: 0,
        kind: CR_COLUMN_NONE,
    };
    guard_value(none(), || {
        // SAFETY: the caller's contract above.
        let column =
            unsafe { result.as_ref() }.and_then(|result| result.columns.get(index as usize));
        match column {
            Some(Column::F32(values)) => cr_column {
                data: if values.is_empty() {
                    std::ptr::null()
                } else {
                    values.as_ptr().cast()
                },
                count: values.len(),
                kind: CR_COLUMN_F32,
            },
            None => none(),
        }
    })
}

/// Releases a result and its columns. Null is ignored. Any thread may
/// release a result, once.
///
/// # Safety
///
/// `result` is null or a result from this library that hasn't been
/// released.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn cr_result_release(result: *mut cr_result) {
    guard_value((), || {
        if !result.is_null() {
            // SAFETY: the caller's contract above: it came from Box::into_raw.
            drop(unsafe { Box::from_raw(result) });
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::CString;

    /// A message buffer of `N` bytes and its `cr_message`.
    struct Room<const N: usize> {
        bytes: Box<[u8; N]>,
        message: cr_message,
    }

    impl<const N: usize> Room<N> {
        fn new() -> Self {
            let mut bytes = Box::new([0xAAu8; N]);
            let message = cr_message {
                text: bytes.as_mut_ptr().cast(),
                capacity: N,
                length: usize::MAX,
            };
            Room { bytes, message }
        }

        fn ptr(&mut self) -> *mut cr_message {
            &mut self.message
        }

        fn text(&self) -> &str {
            let end = self.bytes.iter().position(|&b| b == 0).unwrap();
            std::str::from_utf8(&self.bytes[..end]).unwrap()
        }
    }

    fn scale_payload(values: &[f32], factor: f32) -> cr_scale_payload {
        cr_scale_payload {
            version: cr_version {
                major: CR_SCALE_PAYLOAD_VERSION_MAJOR,
                minor: CR_SCALE_PAYLOAD_VERSION_MINOR,
            },
            values: values.as_ptr(),
            count: values.len(),
            factor,
        }
    }

    #[test]
    fn runs_the_scale_job_into_a_result_the_host_releases() {
        let input = [1.0f32, 2.0, -4.5, 0.25];
        let payload = scale_payload(&input, 2.0);
        let mut room = Room::<64>::new();
        let mut result = std::ptr::null_mut();
        unsafe {
            assert_eq!(cr_scale(&payload, &mut result, room.ptr()), CR_STATUS_OK);
            assert_eq!(room.message.length, 0);
            assert_eq!(room.text(), "");
            assert_eq!(cr_result_bytes(result), 16);
            let column = cr_result_column(result, CR_SCALE_OUTPUT_VALUES);
            assert_eq!(column.kind, CR_COLUMN_F32);
            assert_eq!(column.count, 4);
            let values = std::slice::from_raw_parts(column.data.cast::<f32>(), column.count);
            assert_eq!(values, &[2.0, 4.0, -9.0, 0.5]);
            // The input is borrowed, never written.
            assert_eq!(input, [1.0, 2.0, -4.5, 0.25]);
            assert_eq!(cr_result_column(result, 1).kind, CR_COLUMN_NONE);
            cr_result_release(result);
            cr_result_release(std::ptr::null_mut());
            assert_eq!(cr_result_bytes(std::ptr::null()), 0);
            assert_eq!(cr_result_column(std::ptr::null(), 0).kind, CR_COLUMN_NONE);
        }
    }

    #[test]
    fn an_empty_column_needs_no_pointer_and_gives_an_empty_column() {
        let mut payload = scale_payload(&[], 3.0);
        payload.values = std::ptr::null();
        let mut result = std::ptr::null_mut();
        unsafe {
            assert_eq!(
                cr_scale(&payload, &mut result, std::ptr::null_mut()),
                CR_STATUS_OK
            );
            let column = cr_result_column(result, CR_SCALE_OUTPUT_VALUES);
            assert_eq!(
                (column.kind, column.count, column.data.is_null()),
                (CR_COLUMN_F32, 0, true)
            );
            cr_result_release(result);
        }
    }

    #[test]
    fn refuses_bad_arguments_with_a_status_and_a_message() {
        let mut room = Room::<128>::new();
        let mut result = std::ptr::dangling_mut::<cr_result>();
        unsafe {
            assert_eq!(
                cr_scale(std::ptr::null(), &mut result, room.ptr()),
                CR_STATUS_BAD_ARGUMENT
            );
            assert!(result.is_null(), "a failed job leaves `out` null");
            assert_eq!(room.text(), "cesium-runtime: cr_scale: `payload` is null");

            let mut payload = scale_payload(&[1.0], 2.0);
            payload.values = std::ptr::null();
            assert_eq!(
                cr_scale(&payload, &mut result, room.ptr()),
                CR_STATUS_BAD_ARGUMENT
            );
            assert!(room.text().contains("`values` is null or not aligned"));

            let block = [0u32; 4];
            payload.values = block.as_ptr().cast::<u8>().add(1).cast();
            assert_eq!(
                cr_scale(&payload, &mut result, room.ptr()),
                CR_STATUS_BAD_ARGUMENT
            );

            payload.values = block.as_ptr().cast();
            payload.count = usize::MAX;
            assert_eq!(
                cr_scale(&payload, &mut result, room.ptr()),
                CR_STATUS_BAD_ARGUMENT
            );
            assert!(room.text().contains("more than a column can hold"));

            assert_eq!(
                cr_scale(&payload, std::ptr::null_mut(), room.ptr()),
                CR_STATUS_BAD_ARGUMENT
            );
        }
    }

    #[test]
    fn refuses_another_payload_version_by_name() {
        let mut room = Room::<256>::new();
        let mut result = std::ptr::null_mut();
        let mut payload = scale_payload(&[1.0], 2.0);
        payload.version = cr_version { major: 1, minor: 0 };
        unsafe {
            assert_eq!(
                cr_scale(&payload, &mut result, room.ptr()),
                CR_STATUS_REFUSED_VERSION
            );
        }
        assert_eq!(
            room.text(),
            "cesium-runtime: the payload format `cesium-runtime:scale` is version 0.1 in this runtime, and the host asks for 1.0, another major version, which it refuses"
        );
        assert!(result.is_null());
    }

    #[test]
    fn reads_older_minor_versions_and_refuses_newer_ones_and_other_majors() {
        let interface = cr_interface_version();
        assert_eq!(interface, cr_version { major: 0, minor: 2 });
        let mut room = Room::<256>::new();
        let job = c"cesium-runtime:scale";
        unsafe {
            for (kind, name, minor) in [
                (CR_VERSIONED_INTERFACE, std::ptr::null(), 2),
                (CR_VERSIONED_PAYLOAD, job.as_ptr(), 1),
            ] {
                let mut have = cr_version { major: 9, minor: 9 };
                assert_eq!(
                    cr_version_of(kind, name, &mut have, room.ptr()),
                    CR_STATUS_OK
                );
                assert_eq!(have, cr_version { major: 0, minor });
                assert_eq!(cr_require(kind, name, have, room.ptr()), CR_STATUS_OK);
                let older = cr_version { major: 0, minor: 0 };
                assert_eq!(cr_require(kind, name, older, room.ptr()), CR_STATUS_OK);
                let newer = cr_version {
                    major: 0,
                    minor: minor + 1,
                };
                assert_eq!(
                    cr_require(kind, name, newer, room.ptr()),
                    CR_STATUS_REFUSED_VERSION
                );
                assert!(
                    room.text().contains("a newer minor version than it has"),
                    "{}",
                    room.text()
                );
                let other = cr_version { major: 1, minor: 1 };
                assert_eq!(
                    cr_require(kind, name, other, room.ptr()),
                    CR_STATUS_REFUSED_VERSION
                );
                assert!(room.text().contains("another major version"));
            }
            assert_eq!(
                cr_require(
                    CR_VERSIONED_INTERFACE,
                    std::ptr::null(),
                    cr_version { major: 1, minor: 0 },
                    room.ptr()
                ),
                CR_STATUS_REFUSED_VERSION
            );
            assert_eq!(
                room.text(),
                "cesium-runtime: the C interface is version 0.2 in this runtime, and the host asks for 1.0, another major version, which it refuses"
            );
        }
    }

    #[test]
    fn refuses_an_unknown_payload_or_language_by_name() {
        let mut room = Room::<256>::new();
        let mut have = cr_version { major: 0, minor: 0 };
        unsafe {
            let status = cr_version_of(
                CR_VERSIONED_PAYLOAD,
                c"cesium-runtime:shape".as_ptr(),
                &mut have,
                room.ptr(),
            );
            assert_eq!(status, CR_STATUS_REFUSED_VERSION);
            assert_eq!(
                room.text(),
                "cesium-runtime: this runtime has no payload format named `cesium-runtime:shape`"
            );
            let status = cr_require(
                CR_VERSIONED_LANGUAGE,
                c"3d-tiles-style".as_ptr(),
                cr_version { major: 1, minor: 0 },
                room.ptr(),
            );
            assert_eq!(status, CR_STATUS_REFUSED_VERSION);
            assert_eq!(
                room.text(),
                "cesium-runtime: this runtime has no styling language named `3d-tiles-style`"
            );
            let status = cr_require(CR_VERSIONED_PAYLOAD, std::ptr::null(), have, room.ptr());
            assert_eq!(status, CR_STATUS_BAD_ARGUMENT);
            let status = cr_require(CR_VERSIONED_PAYLOAD, c"\xff".as_ptr(), have, room.ptr());
            assert_eq!(status, CR_STATUS_BAD_ARGUMENT);
            assert_eq!(
                cr_require(7, std::ptr::null(), have, room.ptr()),
                CR_STATUS_BAD_ARGUMENT
            );
            assert_eq!(room.text(), "cesium-runtime: no kind of version 7");
            assert_eq!(
                cr_version_of(
                    CR_VERSIONED_INTERFACE,
                    std::ptr::null(),
                    std::ptr::null_mut(),
                    room.ptr()
                ),
                CR_STATUS_BAD_ARGUMENT
            );
        }
    }

    /// Sixteen-aligned bytes, to build a pointer that is one byte off.
    #[repr(align(16))]
    struct Bytes([u8; 64]);

    #[test]
    fn refuses_a_misaligned_out_payload_or_error_without_touching_it() {
        let valid = scale_payload(&[1.0], 2.0);
        let mut room = Room::<128>::new();
        let mut result = std::ptr::null_mut();

        // `out` of `cr_version_of`: refused, and not written.
        let mut bytes = Bytes([0x5A; 64]);
        let off = unsafe { bytes.0.as_mut_ptr().add(1) };
        assert!(!off.cast::<cr_version>().is_aligned());
        let status = unsafe {
            cr_version_of(
                CR_VERSIONED_INTERFACE,
                std::ptr::null(),
                off.cast(),
                room.ptr(),
            )
        };
        assert_eq!(status, CR_STATUS_BAD_ARGUMENT);
        assert!(room.text().contains("`out` is null or not aligned"));
        assert!(bytes.0.iter().all(|&b| b == 0x5A));

        // `out` of `cr_scale`: refused, and not nulled.
        let status = unsafe { cr_scale(&valid, off.cast(), room.ptr()) };
        assert_eq!(status, CR_STATUS_BAD_ARGUMENT);
        assert!(room.text().contains("`out` isn't aligned"));
        assert!(bytes.0.iter().all(|&b| b == 0x5A));

        // `payload`: refused after `out` is nulled, and not read.
        let mut copy = Bytes([0; 64]);
        assert!(size_of::<cr_scale_payload>() < 63);
        unsafe {
            std::ptr::copy_nonoverlapping(
                (&valid as *const cr_scale_payload).cast::<u8>(),
                copy.0.as_mut_ptr().add(1),
                size_of::<cr_scale_payload>(),
            );
        }
        let mut result_slot = std::ptr::dangling_mut::<cr_result>();
        let status = unsafe {
            cr_scale(
                copy.0.as_ptr().add(1).cast::<cr_scale_payload>(),
                &mut result_slot,
                room.ptr(),
            )
        };
        assert_eq!(status, CR_STATUS_BAD_ARGUMENT);
        assert!(room.text().contains("`payload` isn't aligned"));
        assert!(result_slot.is_null());

        // `error`: the status comes back and no message is written.
        let mut message = Bytes([0x5A; 64]);
        let off_message = unsafe { message.0.as_mut_ptr().add(1) };
        assert!(!off_message.cast::<cr_message>().is_aligned());
        let status = unsafe { cr_scale(std::ptr::null(), &mut result, off_message.cast()) };
        assert_eq!(status, CR_STATUS_BAD_ARGUMENT);
        assert!(message.0.iter().all(|&b| b == 0x5A));
    }

    #[test]
    fn bounds_a_name_at_the_name_maximum() {
        let have = cr_version { major: 0, minor: 1 };
        let mut room = Room::<256>::new();
        let named = |length: usize, end: Option<u8>| {
            let mut name = vec![b'a'; length];
            name.extend(end);
            name
        };
        unsafe {
            // 256 bytes and a NUL: read whole, then an unknown name.
            let exact = named(CR_NAME_MAX, Some(0));
            let status = cr_require(
                CR_VERSIONED_PAYLOAD,
                exact.as_ptr().cast(),
                have,
                room.ptr(),
            );
            assert_eq!(status, CR_STATUS_REFUSED_VERSION);
            // 257 bytes and a NUL: too long.
            let long = named(CR_NAME_MAX + 1, Some(0));
            let status = cr_require(CR_VERSIONED_PAYLOAD, long.as_ptr().cast(), have, room.ptr());
            assert_eq!(status, CR_STATUS_BAD_ARGUMENT);
            assert!(room.text().contains("has no end within 256 bytes"));
            // 257 bytes and no NUL, in a buffer of exactly 257: refused
            // without a read past it (a read there would trip a sanitizer).
            let unended = named(CR_NAME_MAX + 1, None);
            assert_eq!(unended.len(), CR_NAME_MAX + 1);
            let status = cr_require(
                CR_VERSIONED_PAYLOAD,
                unended.as_ptr().cast(),
                have,
                room.ptr(),
            );
            assert_eq!(status, CR_STATUS_BAD_ARGUMENT);
        }
    }

    #[test]
    fn the_header_declares_each_job_type_s_name_as_its_constant() {
        let config = include_str!("../cbindgen.toml");
        assert!(config.contains(&format!("#define CR_SCALE_JOB \"{CR_SCALE_JOB}\"")));
    }

    #[test]
    fn the_layouts_are_the_stage_catalog_s_and_the_header_names_each() {
        let ours: Vec<(&str, (u32, u32))> = LAYOUTS
            .iter()
            .map(|(n, v)| (*n, (v.major, v.minor)))
            .collect();
        let catalog: Vec<(&str, (u32, u32))> = cesium_styling::version::LAYOUTS
            .iter()
            .map(|(n, v)| (*n, (v.major, v.minor)))
            .collect();
        assert_eq!(ours, catalog);
        let config = include_str!("../cbindgen.toml");
        for (constant, name) in [
            ("CR_ATTRIBUTES_LAYOUT", CR_ATTRIBUTES_LAYOUT),
            ("CR_BILLBOARD_LAYOUT", CR_BILLBOARD_LAYOUT),
            ("CR_DECAL_LAYOUT", CR_DECAL_LAYOUT),
            ("CR_RAMP_LAYOUT", CR_RAMP_LAYOUT),
            ("CR_TERRAIN_SAMPLE_LAYOUT", CR_TERRAIN_SAMPLE_LAYOUT),
        ] {
            assert!(
                config.contains(&format!("#define {constant} \"{name}\"")),
                "{constant}"
            );
        }
    }

    #[test]
    fn answers_and_requires_each_layout_s_version_by_name() {
        let mut room = Room::<256>::new();
        for (name, version) in LAYOUTS {
            let name = CString::new(*name).unwrap();
            let mut out = cr_version { major: 9, minor: 9 };
            let status =
                unsafe { cr_version_of(CR_VERSIONED_LAYOUT, name.as_ptr(), &mut out, room.ptr()) };
            assert_eq!((status, out), (CR_STATUS_OK, *version));
            let status =
                unsafe { cr_require(CR_VERSIONED_LAYOUT, name.as_ptr(), *version, room.ptr()) };
            assert_eq!(status, CR_STATUS_OK);
            let newer = cr_version {
                major: version.major,
                minor: version.minor + 1,
            };
            let status =
                unsafe { cr_require(CR_VERSIONED_LAYOUT, name.as_ptr(), newer, room.ptr()) };
            assert_eq!(status, CR_STATUS_REFUSED_VERSION);
            assert!(
                room.text().contains("a newer minor version"),
                "{}",
                room.text()
            );
        }
        let name = CString::new("cesium-runtime:label").unwrap();
        let mut out = cr_version { major: 0, minor: 0 };
        let status =
            unsafe { cr_version_of(CR_VERSIONED_LAYOUT, name.as_ptr(), &mut out, room.ptr()) };
        assert_eq!(status, CR_STATUS_REFUSED_VERSION);
        assert_eq!(
            room.text(),
            "cesium-runtime: this runtime has no layout named `cesium-runtime:label`"
        );
    }

    #[test]
    fn reports_the_runtime_release() {
        let text = unsafe { CStr::from_ptr(cr_runtime_version()) };
        assert_eq!(text.to_str().unwrap(), env!("CARGO_PKG_VERSION"));
    }

    #[test]
    fn catches_a_panic_and_returns_it_as_a_status_and_message() {
        let mut room = Room::<128>::new();
        let status = unsafe { guard(room.ptr(), || panic!("a column of {} values", 3)) };
        assert_eq!(status, CR_STATUS_PANIC);
        assert_eq!(
            room.text(),
            "cesium-runtime: the runtime panicked: a column of 3 values"
        );
        let status = unsafe { guard(room.ptr(), || std::panic::panic_any(17u8)) };
        assert_eq!(status, CR_STATUS_PANIC);
        assert_eq!(
            room.text(),
            "cesium-runtime: the runtime panicked: a panic with no message"
        );
        assert_eq!(guard_value(5, || -> i32 { panic!("lost") }), 5);
    }

    #[test]
    fn cuts_a_long_message_on_a_whole_character_and_reports_its_length() {
        let mut room = Room::<8>::new();
        unsafe { write_message(room.ptr(), "abcdé fgh") };
        // 'é' is two bytes at 4..6, and 7 bytes fit: "abcdé " is 7.
        assert_eq!(room.text(), "abcdé ");
        assert_eq!(room.message.length, "abcdé fgh".len());
        let mut room = Room::<6>::new();
        unsafe { write_message(room.ptr(), "abcdé fgh") };
        // 5 bytes fit, and the fifth is half of 'é'.
        assert_eq!(room.text(), "abcd");
        let mut none = cr_message {
            text: std::ptr::null_mut(),
            capacity: 0,
            length: 0,
        };
        unsafe { write_message(&mut none, "kept out") };
        assert_eq!(none.length, 8);
        unsafe { write_message(std::ptr::null_mut(), "nowhere") };
    }

    /// Every exported function's whole body is one `guard` or `guard_value`
    /// call, so no export lets a panic out. It reads this file's non-test
    /// text and finds an export however it is declared: any `extern "…"`
    /// function, and any `no_mangle` or `export_name` attribute, in either
    /// spelling (`#[no_mangle]`, `#[unsafe(no_mangle)]`). It checks that the
    /// body's top-level statements are only the guard call (optionally in
    /// an `unsafe` block, after a closure `let` whose body is a struct
    /// literal), that a `guard_value` fallback is a name, a literal, `none()`
    /// or a `.as_ptr()` of a name (nothing that can panic runs outside the
    /// guard), and that the non-test text ends at the file's one
    /// `#[cfg(test)]`.
    ///
    /// Its limits: it is textual, not a parse. It depends on rustfmt's
    /// layout (top-level statements at 4 spaces, the inner guard at 8, the
    /// function closing at `\n}\n`; CI doesn't run `cargo fmt --check` on
    /// this crate, so keep it formatted). It reads this one file, so an
    /// export from another module file, or one a macro makes, isn't seen
    /// (the attribute count below catches a macro's only if the attribute
    /// is written in this file). Rust 2024's abort on a panic out of
    /// `extern "C"` still stops any unwind into C: this test is defense in
    /// depth.
    #[test]
    fn every_export_runs_inside_the_guard() {
        let all = include_str!("lib.rs");
        let test_gate = concat!("#[cfg(", "test)]");
        assert_eq!(
            all.lines().filter(|line| line.trim() == test_gate).count(),
            1,
            "a second `#[cfg(test)]` would hide the text after it from this scan"
        );
        let source = &all[..all.find(&format!("\n{test_gate}\n")).unwrap() + 1];
        assert!(all[source.len()..].starts_with(&format!("{test_gate}\nmod tests {{")));
        // The fallback argument runs outside the guard, so it is a name, a
        // literal, `none()` (the checked closure) or a name's `.as_ptr()`.
        let plain_fallback = |rest: &str, then: &str| {
            let Some(at) = rest.find(then) else {
                return false;
            };
            let argument = &rest[..at];
            argument == "none()"
                || argument == "()"
                || argument
                    .strip_suffix(".as_ptr()")
                    .unwrap_or(argument)
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == ':' || c == '.')
        };
        let abi = concat!("extern ", "\"");
        let mut names = Vec::new();
        for (at, _) in source.match_indices(abi) {
            let rest = &source[at..];
            // Only a function (`extern "C" fn`, `extern "C-unwind" fn`).
            let Some(fn_at) = rest.find("fn ") else {
                continue;
            };
            if rest[..fn_at].contains(['{', ';', '(']) {
                continue;
            }
            let rest = &rest[fn_at + 3..];
            let name = &rest[..rest.find('(').unwrap()];
            let end = rest.find("\n}\n").unwrap();
            let body = &rest[rest.find("{\n").unwrap() + 2..end];
            let mut statements = Vec::new();
            let mut lines = body.lines().peekable();
            // A closure `let` that names a fallback is the one thing allowed
            // first: building a closure runs no code.
            if body.trim_start().starts_with("let ") {
                let first = lines.next().unwrap();
                assert!(
                    first.trim_end().ends_with("= || cr_column {"),
                    "{name}: a `let` before the guard must only build a closure"
                );
                let mut literal = Vec::new();
                for line in lines.by_ref() {
                    if line.starts_with("    };") {
                        break;
                    }
                    literal.push(line.trim());
                }
                assert_eq!(
                    literal,
                    [
                        "data: std::ptr::null(),",
                        "count: 0,",
                        "kind: CR_COLUMN_NONE,"
                    ],
                    "{name}: the fallback closure must only build a struct literal"
                );
            }
            for line in lines {
                let top = line.starts_with("    ") && !line.starts_with("     ");
                if top {
                    statements.push(line.trim());
                }
            }
            let ok = match statements.as_slice() {
                // `guard_value(…, || {` … `})`
                [first, "})"] => first
                    .strip_prefix("guard_value(")
                    .is_some_and(|rest| plain_fallback(rest, ", || {")),
                // `guard_value(…)` on one line.
                [only] => only
                    .strip_prefix("guard_value(")
                    .is_some_and(|rest| plain_fallback(rest, ", || ") && only.ends_with(')')),
                // `// SAFETY: …`, `unsafe {` … `}` around one `guard(…)`.
                ["// SAFETY: the caller's contract above.", "unsafe {", "}"] => {
                    let inner: Vec<&str> = body
                        .lines()
                        .filter(|line| {
                            line.starts_with("        ") && !line.starts_with("         ")
                        })
                        .map(str::trim)
                        .collect();
                    matches!(inner.as_slice(), [first, "})"] if first.starts_with("guard("))
                }
                _ => false,
            };
            assert!(
                ok,
                "the export {name} isn't one guard or guard_value call: {statements:?}"
            );
            names.push(name.to_owned());
        }
        assert_eq!(
            names,
            [
                "cr_interface_version",
                "cr_runtime_version",
                "cr_version_of",
                "cr_require",
                "cr_scale",
                "cr_result_bytes",
                "cr_result_column",
                "cr_result_release",
            ]
        );
        // No export is declared another way: every attribute that exports a
        // symbol is counted, and each belongs to one function above.
        let attributes = ["no_mangle", "export_name"]
            .iter()
            .map(|word| {
                source
                    .lines()
                    .filter(|line| line.trim_start().starts_with("#[") && line.contains(word))
                    .count()
            })
            .sum::<usize>();
        assert_eq!(attributes, names.len());
    }
}
