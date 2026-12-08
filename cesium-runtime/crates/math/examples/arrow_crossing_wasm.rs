//! A bench tool, never shipped: the WebAssembly side of Cesium 2.0's Lab
//! harness `bench/arrowCrossing.html` (`npx @cesium/dyno lab arrowCrossing`,
//! CS-1941). It asks what one tick's payload costs to hand to a viewer's
//! TypeScript two ways: as the runtime's own column views (a result with a
//! pointer, a count and a kind per column, as `crates/c`'s `cr_column`), and
//! as Apache Arrow's C Data Interface (an `ArrowArray` tree with a release
//! callback, and an `ArrowSchema`).
//!
//! The payload is the frames graph's placement rows
//! (`docs/design/frames-graph-in-cesium-runtime.md`, section 5.1): per row
//! a 4×4 matrix (16 float64), a status (u8) and a revision (u32). As Arrow,
//! that is a struct of three fields: `matrix` (`+w:16` of `g`), `status`
//! (`C`) and `revision` (`I`), none nullable.
//!
//! The values are written the same way in both arms (cheap arithmetic, not
//! the graph's work): what is measured is the crossing's protocol, not the
//! placement. The columns live in the module's state, so neither arm
//! allocates them per tick. The Arrow arm allocates its struct tree per tick
//! and frees it in its release callback, as a producer that hands ownership
//! does; the own arm allocates its small result per tick and frees it in
//! `own_release`, as `cr_result_release` does.
//!
//! No Arrow library: the C Data Interface is a handful of C structs, written
//! out here from the specification (Apache Arrow's "The Arrow C data
//! interface", read 2026-12-05). Every array and schema in a tree has its own
//! private data and release callback, so a consumer may move a child out of
//! its parent and release it after the parent (the specification's "moving
//! child arrays"). The module refuses a new Arrow tick while any array of the
//! last one, a moved child included, is unreleased, since the buffers are the
//! state's columns.
//!
//! Single-threaded by construction (wasm32-unknown-unknown without threads):
//! the state is one `static mut`, reached only through `state()`.

use std::ffi::{CStr, c_char, c_void};
use std::ptr::{null, null_mut};

/// The most rows a tick carries.
const MAX_ROWS: usize = 4096;

struct State {
    matrices: Vec<f64>,
    status: Vec<u8>,
    revision: Vec<u32>,
    /// An Arrow tick's array is out and unreleased.
    exported: bool,
    /// Arrays of the last Arrow tick not yet released (the base and each
    /// child, a moved one included).
    live: u32,
    /// Room for the consumer's base structs: the C Data Interface has the
    /// consumer allocate them, and a JavaScript consumer has no memory of
    /// its own inside the module.
    array_room: ArrowArray,
    schema_room: ArrowSchema,
    /// Where a consumer moves a child array to (the harness's check of the
    /// specification's "moving child arrays").
    moved_room: ArrowArray,
}

static mut STATE: State = State {
    matrices: Vec::new(),
    status: Vec::new(),
    revision: Vec::new(),
    exported: false,
    live: 0,
    array_room: ArrowArray::RELEASED,
    schema_room: ArrowSchema::RELEASED,
    moved_room: ArrowArray::RELEASED,
};

// `&raw mut` then a dereference is how a `static mut` is reached without a
// reference to it (Rust 2024 refuses `&mut STATE`).
#[allow(clippy::deref_addrof)]
fn state() -> &'static mut State {
    // SAFETY: the module has one thread, and no export holds this reference
    // past its return, so no two live references overlap.
    unsafe { &mut *(&raw mut STATE) }
}

/// Writes `count` rows at `seconds`: the same values for both arms.
fn fill(s: &mut State, count: usize, seconds: f64, tick: u32) {
    for (i, m) in s.matrices[..count * 16]
        .as_chunks_mut::<16>()
        .0
        .iter_mut()
        .enumerate()
    {
        let base = seconds + i as f64;
        for (k, v) in m.iter_mut().enumerate() {
            *v = base + k as f64;
        }
    }
    s.status[..count].fill(0);
    s.revision[..count].fill(tick);
}

/// Reserves the columns for `MAX_ROWS` rows. Call once, before any tick.
#[unsafe(no_mangle)]
pub extern "C" fn arrow_crossing_init() {
    let s = state();
    s.matrices.resize(MAX_ROWS * 16, 0.0);
    s.status.resize(MAX_ROWS, 0);
    s.revision.resize(MAX_ROWS, 0);
}

/// The largest row count a tick takes.
#[unsafe(no_mangle)]
pub extern "C" fn arrow_crossing_max_rows() -> u32 {
    MAX_ROWS as u32
}

// ------------------------------------------------------------ own columns

/// A column view, as `crates/c`'s `cr_column`: data, values, element kind.
#[repr(C)]
pub struct OwnColumn {
    data: *const c_void,
    count: u32,
    kind: u32,
}

/// Kinds: float64, u8, u32.
const OWN_F64: u32 = 2;
const OWN_U8: u32 = 3;
const OWN_U32: u32 = 4;

/// A tick's result: rows, then three column views.
#[repr(C)]
pub struct OwnResult {
    rows: u32,
    columns: u32,
    column: [OwnColumn; 3],
}

/// Writes `count` rows at `seconds` and returns the result, or null when
/// `count` is past `MAX_ROWS`. The host releases it with `own_release`.
#[unsafe(no_mangle)]
pub extern "C" fn own_tick(count: u32, seconds: f64, tick: u32) -> *mut OwnResult {
    let s = state();
    let n = count as usize;
    if n > MAX_ROWS || s.matrices.len() < MAX_ROWS * 16 {
        return null_mut();
    }
    fill(s, n, seconds, tick);
    Box::into_raw(Box::new(OwnResult {
        rows: count,
        columns: 3,
        column: [
            OwnColumn {
                data: s.matrices.as_ptr().cast(),
                count: count * 16,
                kind: OWN_F64,
            },
            OwnColumn {
                data: s.status.as_ptr().cast(),
                count,
                kind: OWN_U8,
            },
            OwnColumn {
                data: s.revision.as_ptr().cast(),
                count,
                kind: OWN_U32,
            },
        ],
    }))
}

/// Frees a result from `own_tick`. Null is ignored.
///
/// # Safety
///
/// `result` is null or from `own_tick`, not yet released.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn own_release(result: *mut OwnResult) {
    if !result.is_null() {
        // SAFETY: the caller's contract: it came from Box::into_raw.
        drop(unsafe { Box::from_raw(result) });
    }
}

// --------------------------------------------------------- the C Data Interface

/// `struct ArrowArray`, as the C Data Interface defines it.
#[repr(C)]
pub struct ArrowArray {
    length: i64,
    null_count: i64,
    offset: i64,
    n_buffers: i64,
    n_children: i64,
    buffers: *mut *const c_void,
    children: *mut *mut ArrowArray,
    dictionary: *mut ArrowArray,
    release: Option<unsafe extern "C" fn(*mut ArrowArray)>,
    private_data: *mut c_void,
}

impl ArrowArray {
    const RELEASED: ArrowArray = ArrowArray {
        length: 0,
        null_count: 0,
        offset: 0,
        n_buffers: 0,
        n_children: 0,
        buffers: null_mut(),
        children: null_mut(),
        dictionary: null_mut(),
        release: None,
        private_data: null_mut(),
    };
}

/// `struct ArrowSchema`, as the C Data Interface defines it.
#[repr(C)]
pub struct ArrowSchema {
    format: *const c_char,
    name: *const c_char,
    metadata: *const c_char,
    flags: i64,
    n_children: i64,
    children: *mut *mut ArrowSchema,
    dictionary: *mut ArrowSchema,
    release: Option<unsafe extern "C" fn(*mut ArrowSchema)>,
    private_data: *mut c_void,
}

impl ArrowSchema {
    const RELEASED: ArrowSchema = ArrowSchema {
        format: null(),
        name: null(),
        metadata: null(),
        flags: 0,
        n_children: 0,
        children: null_mut(),
        dictionary: null_mut(),
        release: None,
        private_data: null_mut(),
    };
}

/// What one array owns, and nothing else: its buffer list and its children
/// (each a boxed `ArrowArray`, so a child's address never moves). Every array
/// in the tree has its own, because the specification lets a consumer move
/// a child out of its parent ("moving child arrays") and release it later,
/// after the parent is gone.
struct Node {
    buffers: [*const c_void; 2],
    // The boxes keep each child at a fixed address, which a consumer holds
    // by pointer, so a `Vec<ArrowX>` that moves on growth would not do.
    #[allow(clippy::vec_box)]
    kids: Vec<Box<ArrowArray>>,
    kid_list: Vec<*mut ArrowArray>,
}

/// An array's release, for the base and for every child: releases the
/// children still attached (the specification's rule for producers), frees
/// the array's own node, and marks it released. The tick's buffers are the
/// state's columns, so `exported` stays true until the last array in the
/// tree, a moved child included, has been released.
unsafe extern "C" fn release_node(array: *mut ArrowArray) {
    // SAFETY: `array` is a struct this module filled, not yet released; its
    // private data is the box `make_array` made. The struct itself belongs to
    // the consumer or to its parent's node, never to this one.
    unsafe {
        let mut node = Box::from_raw((*array).private_data.cast::<Node>());
        for kid in &mut node.kids {
            if let Some(release) = kid.release {
                release(&raw mut **kid);
            }
        }
        drop(node);
        (*array).release = None;
        (*array).private_data = null_mut();
    }
    let s = state();
    s.live -= 1;
    if s.live == 0 {
        s.exported = false;
    }
}

/// Makes an array of `length` with its own node: `buffers[..n_buffers]` and
/// `kids`. The buffers' memory is the state's columns.
// The children stay boxed so each keeps its address (see `Node`).
#[allow(clippy::vec_box)]
fn make_array(
    length: i64,
    n_buffers: i64,
    buffers: [*const c_void; 2],
    kids: Vec<Box<ArrowArray>>,
) -> ArrowArray {
    let n_children = kids.len() as i64;
    let node = Box::into_raw(Box::new(Node {
        buffers,
        kids,
        kid_list: Vec::new(),
    }));
    state().live += 1;
    // SAFETY: `node` is a fresh box, freed only by `release_node`; the
    // pointers taken here are into its own heap parts.
    unsafe {
        let n = &mut *node;
        n.kid_list = n.kids.iter_mut().map(|k| &raw mut **k).collect();
        ArrowArray {
            length,
            null_count: 0,
            offset: 0,
            n_buffers,
            n_children,
            buffers: n.buffers.as_mut_ptr(),
            children: if n.kid_list.is_empty() {
                null_mut()
            } else {
                n.kid_list.as_mut_ptr()
            },
            dictionary: null_mut(),
            release: Some(release_node),
            private_data: node.cast(),
        }
    }
}

/// Where the consumer's base `ArrowArray` goes: room in the module, since a
/// JavaScript consumer allocates nothing inside it.
#[unsafe(no_mangle)]
pub extern "C" fn arrow_array_room() -> *mut ArrowArray {
    &raw mut state().array_room
}

/// Where a consumer moves a child array to.
#[unsafe(no_mangle)]
pub extern "C" fn arrow_moved_room() -> *mut ArrowArray {
    &raw mut state().moved_room
}

/// Where the consumer's base `ArrowSchema` goes.
#[unsafe(no_mangle)]
pub extern "C" fn arrow_schema_room() -> *mut ArrowSchema {
    &raw mut state().schema_room
}

/// Writes `count` rows at `seconds` and exports them into `out` as a struct
/// array. Returns 0, or 1 when `count` is past `MAX_ROWS`, the columns
/// aren't reserved, or the last tick's array is still unreleased.
///
/// # Safety
///
/// `out` points to a writable, aligned `ArrowArray`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn arrow_tick(
    count: u32,
    seconds: f64,
    tick: u32,
    out: *mut ArrowArray,
) -> u32 {
    let s = state();
    let n = count as usize;
    if n > MAX_ROWS || s.matrices.len() < MAX_ROWS * 16 || s.exported || out.is_null() {
        return 1;
    }
    fill(s, n, seconds, tick);
    // Take the columns' addresses now: `make_array` reaches the state too, so
    // `s` isn't used again.
    let (matrices, status, revision) =
        (s.matrices.as_ptr(), s.status.as_ptr(), s.revision.as_ptr());
    let rows = i64::from(count);
    let values = make_array(rows * 16, 2, [null(), matrices.cast()], Vec::new());
    let matrix = make_array(rows, 1, [null(); 2], vec![Box::new(values)]);
    let status = make_array(rows, 2, [null(), status.cast()], Vec::new());
    let revision = make_array(rows, 2, [null(), revision.cast()], Vec::new());
    let base = make_array(
        rows,
        1,
        [null(); 2],
        vec![Box::new(matrix), Box::new(status), Box::new(revision)],
    );
    // SAFETY: `out` is writable and aligned (the contract above); `base`'s
    // pointers are into boxes only its release callback frees, and its
    // buffers are the state's columns, which outlive the export.
    unsafe {
        out.write(base);
    }
    state().exported = true;
    0
}

/// Calls `array`'s release callback, if it has one: the consumer's one
/// call. A JavaScript consumer calls a C function pointer through the
/// module's function table, which only a build that exports it has
/// (`-C link-arg=--export-table`, as the harness builds this module); this
/// export is the other way, one call into the module.
///
/// # Safety
///
/// `array` points to an `ArrowArray` this module filled.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn arrow_release_array(array: *mut ArrowArray) {
    // SAFETY: the caller's contract above.
    unsafe {
        if let Some(release) = (*array).release {
            release(array);
        }
    }
}

/// What one schema owns: its children, each boxed so its address never
/// moves. Every schema has its own, for the same reason as `Node`: a consumer
/// may move a child out and release it after the parent.
struct SchemaNode {
    // The boxes keep each child at a fixed address, which a consumer holds
    // by pointer, so a `Vec<ArrowX>` that moves on growth would not do.
    #[allow(clippy::vec_box)]
    kids: Vec<Box<ArrowSchema>>,
    kid_list: Vec<*mut ArrowSchema>,
}

unsafe extern "C" fn release_schema_node(schema: *mut ArrowSchema) {
    // SAFETY: `schema` is a struct this module filled, not yet released; its
    // private data is the box `make_schema` made.
    unsafe {
        let mut node = Box::from_raw((*schema).private_data.cast::<SchemaNode>());
        for kid in &mut node.kids {
            if let Some(release) = kid.release {
                release(&raw mut **kid);
            }
        }
        drop(node);
        (*schema).release = None;
        (*schema).private_data = null_mut();
    }
}

/// A schema of `format` and `name`, none nullable (flags 0), owning `kids`.
// The children stay boxed so each keeps its address (see `Node`).
#[allow(clippy::vec_box)]
fn make_schema(
    format: &'static CStr,
    name: &'static CStr,
    kids: Vec<Box<ArrowSchema>>,
) -> ArrowSchema {
    let n_children = kids.len() as i64;
    let node = Box::into_raw(Box::new(SchemaNode {
        kids,
        kid_list: Vec::new(),
    }));
    // SAFETY: `node` is a fresh box, freed only by `release_schema_node`.
    unsafe {
        let n = &mut *node;
        n.kid_list = n.kids.iter_mut().map(|k| &raw mut **k).collect();
        ArrowSchema {
            format: format.as_ptr().cast(),
            name: name.as_ptr().cast(),
            n_children,
            children: if n.kid_list.is_empty() {
                null_mut()
            } else {
                n.kid_list.as_mut_ptr()
            },
            release: Some(release_schema_node),
            private_data: node.cast(),
            ..ArrowSchema::RELEASED
        }
    }
}

/// Exports the tick's schema into `out`: a struct of `matrix` (`+w:16` of
/// float64), `status` (u8) and `revision` (u32), none nullable. Returns 0,
/// or 1 for a null `out`.
///
/// # Safety
///
/// `out` points to a writable, aligned `ArrowSchema`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn arrow_schema(out: *mut ArrowSchema) -> u32 {
    if out.is_null() {
        return 1;
    }
    let item = make_schema(c"g", c"item", Vec::new());
    let matrix = make_schema(c"+w:16", c"matrix", vec![Box::new(item)]);
    let base = make_schema(
        c"+s",
        c"",
        vec![
            Box::new(matrix),
            Box::new(make_schema(c"C", c"status", Vec::new())),
            Box::new(make_schema(c"I", c"revision", Vec::new())),
        ],
    );
    // SAFETY: `out` is writable and aligned (the contract above).
    unsafe {
        out.write(base);
    }
    0
}

/// Calls `schema`'s release callback, if it has one.
///
/// # Safety
///
/// `schema` points to an `ArrowSchema` this module filled.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn arrow_release_schema(schema: *mut ArrowSchema) {
    // SAFETY: the caller's contract above.
    unsafe {
        if let Some(release) = (*schema).release {
            release(schema);
        }
    }
}
