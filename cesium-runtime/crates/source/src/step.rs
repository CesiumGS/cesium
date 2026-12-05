//! The source step: how a reader's answer to `open`, `feed` and `tile`
//! crosses to the host, as one of the runtime's payload formats with its own
//! `major.minor` version (CS-1779). Little-endian:
//!
//! ```text
//! offset  type  field
//! 0       u32   magic, "CRSS"
//! 4       u16   major (0)
//! 6       u16   minor (1)
//! 8       u32   header bytes (32 in 0.1)
//! 12      u32   total bytes
//! 16      u32   what it is: 0 needs (with the reader's state), 1 ready (with the index), 2 a tile's needs
//! 20      u32   need count
//! 24      u32   need stride (40 in 0.1)
//! 28      u32   data bytes: the state or the index, after the needs; 0 for a tile's needs
//! 32      needs, then data
//! ```
//!
//! A need is `kind` (1 whole, 2 range, 3 tile), `resource` (u32), `start`
//! and `length` (u64, a range's), and `level`, `x` and `y` (u32, a tile's),
//! then four reserved bytes. The data is opaque to the host: it holds it
//! and passes it back.

use cesium_decoded_tile::{Budget, Refusal};

use crate::{MAX_NEEDS, MAX_STATE_BYTES, Need, Step};

/// The step's first four bytes.
pub const STEP_MAGIC: u32 = u32::from_le_bytes(*b"CRSS");
/// The step's major version.
pub const STEP_VERSION_MAJOR: u16 = 0;
/// The step's minor version.
pub const STEP_VERSION_MINOR: u16 = 1;
/// The step's header size in this version.
pub const STEP_HEADER_BYTES: u32 = 32;
/// A need's size in this version.
pub const STEP_NEED_STRIDE: u32 = 40;

/// What a step holds (its word at 16).
pub const STEP_NEEDS: u32 = 0;
pub const STEP_READY: u32 = 1;
pub const STEP_TILE: u32 = 2;

fn encode(what: u32, needs: &[Need], data: &[u8], budget: &mut Budget) -> Result<Vec<u8>, Refusal> {
    if needs.len() > MAX_NEEDS {
        return Err(Refusal("a step past MAX_NEEDS"));
    }
    if data.len() as u64 > MAX_STATE_BYTES {
        return Err(Refusal("a state or an index past MAX_STATE_BYTES"));
    }
    let total = STEP_HEADER_BYTES as usize + needs.len() * STEP_NEED_STRIDE as usize + data.len();
    budget.charge(total as u64)?;
    let mut out = Vec::new();
    out.try_reserve_exact(total)
        .map_err(|_| Refusal("out of memory"))?;
    let mut put = |v: u32| out.extend_from_slice(&v.to_le_bytes());
    put(STEP_MAGIC);
    put(u32::from(STEP_VERSION_MAJOR) | (u32::from(STEP_VERSION_MINOR) << 16));
    put(STEP_HEADER_BYTES);
    put(total as u32);
    put(what);
    put(needs.len() as u32);
    put(STEP_NEED_STRIDE);
    put(data.len() as u32);
    for need in needs {
        let (kind, resource, start, length, key) = match *need {
            Need::Whole { resource } => (1u32, resource, 0u64, 0u64, None),
            Need::Range {
                resource,
                start,
                length,
            } => (2, resource, start, length, None),
            Need::Tile { resource, key } => (3, resource, 0, 0, Some(key)),
        };
        out.extend_from_slice(&kind.to_le_bytes());
        out.extend_from_slice(&resource.to_le_bytes());
        out.extend_from_slice(&start.to_le_bytes());
        out.extend_from_slice(&length.to_le_bytes());
        let (level, x, y) = key.map_or((0, 0, 0), |k| (k.level, k.x, k.y));
        for v in [level, x, y, 0] {
            out.extend_from_slice(&v.to_le_bytes());
        }
    }
    out.extend_from_slice(data);
    Ok(out)
}

/// A step from `open` or `feed`, as its payload.
pub fn encode_step(step: &Step, budget: &mut Budget) -> Result<Vec<u8>, Refusal> {
    match step {
        Step::Needs { state, needs } => encode(STEP_NEEDS, needs, state, budget),
        Step::Ready { index } => encode(STEP_READY, &[], index, budget),
    }
}

/// A tile's needs, from `tile`, as a step payload.
pub fn encode_needs(needs: &[Need], budget: &mut Budget) -> Result<Vec<u8>, Refusal> {
    encode(STEP_TILE, needs, &[], budget)
}
