//! PMTiles archives (version 3) of MVT tiles, read by byte range into
//! decoded tiles (CS-1798; `docs/design/outside-sources-in-cesium-runtime.md`,
//! section 4.2, in Cesium 2.0's repository). The runtime's own reader of
//! the archive's header and directories, on the public-domain specification
//! (`reviews/source-readers.md` says why the `pmtiles` crate isn't taken).
//!
//! **Open.** Resource 0 is the archive. The first need is its first 16,384
//! bytes (fewer when the archive is shorter), which hold the 127-byte
//! header and the root directory, as the specification requires. The index
//! is the header's fields the reader uses and the root directory, parsed.
//! Options are empty.
//!
//! **A tile.** Its key is Web Mercator's, as MVT's (`crate::mvt`), turned
//! into the archive's tile ID along a Hilbert curve. When the root points to
//! a leaf directory the index doesn't hold, `tile` answers
//! [`TileStep::Index`]: fetch the leaf and feed it, and the index grows by
//! it (up to [`MAX_CACHED_LEAVES`], the oldest dropped first, and never past
//! `MAX_STATE_BYTES`); then ask again. Otherwise the tile's one need is its
//! byte range, and its bytes decode as MVT. A tile the archive doesn't hold
//! has no needs, and decodes as an empty tile.
//!
//! **Rounds end.** A tile takes at most [`MAX_INDEX_ROUNDS`] (3) index
//! rounds, when the host asks again with the index this tile's last feed
//! answered. The state `tile` answers keeps the directories the tile walked
//! through, and `feed` keeps them with the new leaf before any other leaf,
//! so each round takes the tile one directory further. A leaf entry in a
//! third level of leaves (a fourth level) is refused at once, before a
//! round asks for it. The root and `MAX_DEPTH - 1` leaves of
//! [`MAX_ENTRIES`] entries always fit in `MAX_STATE_BYTES` (checked at
//! compile time). A host that shares one index between tiles in flight may
//! see a tile's walked leaves dropped by another tile's feed, and more
//! rounds; it counts each tile's rounds and may refuse a fourth.
//!
//! **What it reads.** Tile type MVT only: an archive of raster tiles is
//! imagery, not this reader's, and is refused at open. Compression none or
//! gzip, for directories and tiles; brotli and zstd are refused, by name.

use cesium_decoded_tile::{Budget, DecodedTile, Refusal};

use crate::mvt::{MAX_LEVEL, decode_mvt, in_tree};
use crate::protobuf::Fields;
use crate::{Cursor, MAX_STATE_BYTES, Need, Reader, Step, TileKey, TileStep, gzip};

/// The source kind's name.
pub const KIND: &str = "cesium-runtime:pmtiles";
/// The first need: the header and the root directory, which the
/// specification puts in the archive's first 16,384 bytes.
pub const FIRST_BYTES: u64 = 16_384;
/// The header's size.
pub const HEADER_BYTES: usize = 127;
/// A directory's bytes, compressed or not: 4 MiB.
pub const MAX_DIRECTORY_BYTES: u64 = 4 << 20;
/// Entries in one directory: 2^19, so the root and a tile's whole chain of
/// leaves fit in one index (12 MiB a directory, parsed).
pub const MAX_ENTRIES: u64 = 1 << 19;
/// Leaf directories the index holds at once.
pub const MAX_CACHED_LEAVES: usize = 64;
/// Directories from the root to a tile's entry: the root and three levels
/// of leaves. A chain past it (a leaf that points to itself) is refused.
pub const MAX_DEPTH: usize = 4;
/// Index rounds one tile takes at most: a leaf for each level of leaves.
pub const MAX_INDEX_ROUNDS: usize = MAX_DEPTH - 1;

const COMPRESSION_NONE: u8 = 1;
const COMPRESSION_GZIP: u8 = 2;
const TILE_TYPE_MVT: u8 = 1;

const INDEX_MAGIC: u32 = u32::from_le_bytes(*b"CPMI");
const INDEX_VERSION: u32 = 1;
const INDEX_HEADER: usize = 48;
const LEAF_STATE_MAGIC: u32 = u32::from_le_bytes(*b"CPML");
const DIRECTORY_HEADER: usize = 24;
const ENTRY_BYTES: usize = 24;
const ROOT: u64 = u64::MAX;
/// A leaf state's bytes before its index: the magic, the leaf's offset and
/// its length.
const LEAF_STATE_HEADER: usize = 20;

// The root and a tile's whole chain of leaves, each of MAX_ENTRIES
// entries, fit in a leaf state, so a tile's rounds always end.
const _: () = assert!(
    (LEAF_STATE_HEADER + INDEX_HEADER) as u64
        + MAX_DEPTH as u64 * (DIRECTORY_HEADER as u64 + MAX_ENTRIES * ENTRY_BYTES as u64)
        <= MAX_STATE_BYTES
);
const _: () = assert!(MAX_INDEX_ROUNDS <= MAX_CACHED_LEAVES);

/// The PMTiles reader.
pub struct PmTiles;

/// A directory entry: a run of tiles, or a leaf directory when `run` is 0.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Entry {
    tile_id: u64,
    offset: u64,
    length: u32,
    run: u32,
}

/// The header's fields the reader keeps.
#[derive(Clone, Copy, Debug)]
struct Header {
    internal: u8,
    tile_compression: u8,
    min_zoom: u8,
    max_zoom: u8,
    leaf_offset: u64,
    leaf_length: u64,
    data_offset: u64,
    data_length: u64,
}

fn compression(c: u8) -> Result<u8, Refusal> {
    match c {
        COMPRESSION_NONE | COMPRESSION_GZIP => Ok(c),
        3 | 4 => Err(Refusal(
            "a PMTiles compression the reader doesn't read (brotli or zstd)",
        )),
        _ => Err(Refusal(
            "a PMTiles compression the specification doesn't have",
        )),
    }
}

/// The archive's first bytes: its header, checked, and its root
/// directory's bytes.
fn header(bytes: &[u8]) -> Result<(Header, &[u8]), Refusal> {
    if bytes.len() < HEADER_BYTES || &bytes[0..7] != b"PMTiles" {
        return Err(Refusal("not a PMTiles archive"));
    }
    if bytes[7] != 3 {
        return Err(Refusal("a PMTiles archive of a version other than 3"));
    }
    let mut c = Cursor::new(&bytes[8..]);
    let (root_offset, root_length) = (c.u64()?, c.u64()?);
    let (_metadata_offset, _metadata_length) = (c.u64()?, c.u64()?);
    let (leaf_offset, leaf_length) = (c.u64()?, c.u64()?);
    let (data_offset, data_length) = (c.u64()?, c.u64()?);
    let (_addressed, _entries, _contents) = (c.u64()?, c.u64()?, c.u64()?);
    let _clustered = c.u8()?;
    let internal = compression(c.u8()?)?;
    let tile_compression = compression(c.u8()?)?;
    if c.u8()? != TILE_TYPE_MVT {
        return Err(Refusal("a PMTiles archive of tiles other than MVT"));
    }
    let (min_zoom, max_zoom) = (c.u8()?, c.u8()?);
    if min_zoom > max_zoom || u32::from(max_zoom) > MAX_LEVEL {
        return Err(Refusal(
            "a PMTiles archive's zooms out of order or past MAX_LEVEL",
        ));
    }
    if leaf_offset.checked_add(leaf_length).is_none()
        || data_offset.checked_add(data_length).is_none()
    {
        return Err(Refusal("a PMTiles section past 2^64 bytes"));
    }
    let root_end = root_offset
        .checked_add(root_length)
        .filter(|&end| end <= FIRST_BYTES)
        .ok_or(Refusal(
            "a PMTiles root directory past the archive's first 16 KiB",
        ))?;
    if root_end > bytes.len() as u64 {
        return Err(Refusal("a source's bytes end before what they state"));
    }
    let root = &bytes[root_offset as usize..root_end as usize];
    Ok((
        Header {
            internal,
            tile_compression,
            min_zoom,
            max_zoom,
            leaf_offset,
            leaf_length,
            data_offset,
            data_length,
        },
        root,
    ))
}

/// A directory's bytes, inflated as the header says, then parsed and
/// checked: entries in tile ID order, no length of 0, an offset of 0 only
/// after an entry it follows. Written as the index holds them.
fn directory(bytes: &[u8], internal: u8, budget: &mut Budget) -> Result<Vec<u8>, Refusal> {
    const PAST: &str = "a PMTiles directory past MAX_DIRECTORY_BYTES";
    if bytes.len() as u64 > MAX_DIRECTORY_BYTES {
        return Err(Refusal(PAST));
    }
    let inflated;
    let bytes = if internal == COMPRESSION_GZIP {
        inflated = gzip::decompress(bytes, MAX_DIRECTORY_BYTES, PAST, budget)?;
        &inflated[..]
    } else {
        bytes
    };
    const BAD: Refusal = Refusal("a PMTiles directory that doesn't hold");
    let mut v = Fields::new(bytes);
    let n = v.varint()?;
    // Each entry takes at least a byte in each of its four columns.
    if n > MAX_ENTRIES || n > (v.left() / 4) as u64 {
        return Err(Refusal("a PMTiles directory past MAX_ENTRIES or its bytes"));
    }
    let n = n as usize;
    let mut entries: Vec<Entry> = budget.vec(
        n as u64,
        MAX_ENTRIES,
        "a PMTiles directory past MAX_ENTRIES",
    )?;
    let mut id = 0u64;
    for i in 0..n {
        let delta = v.varint()?;
        if i > 0 && delta == 0 {
            return Err(Refusal("a PMTiles directory out of tile ID order"));
        }
        id = id.checked_add(delta).ok_or(BAD)?;
        entries.push(Entry {
            tile_id: id,
            offset: 0,
            length: 0,
            run: 0,
        });
    }
    let u32_of = |x: u64| u32::try_from(x).map_err(|_| BAD);
    for e in entries.iter_mut() {
        e.run = u32_of(v.varint()?)?;
    }
    for e in entries.iter_mut() {
        e.length = u32_of(v.varint()?)?;
        if e.length == 0 {
            return Err(Refusal("a PMTiles entry of length 0"));
        }
    }
    for i in 0..n {
        let raw = v.varint()?;
        entries[i].offset = if raw == 0 {
            let last = i.checked_sub(1).map(|j| entries[j]).ok_or(BAD)?;
            last.offset.checked_add(u64::from(last.length)).ok_or(BAD)?
        } else {
            raw - 1
        };
    }
    if v.left() != 0 {
        return Err(Refusal("a PMTiles directory with bytes past its entries"));
    }
    let mut out = budget.vec(
        (n * ENTRY_BYTES) as u64,
        MAX_STATE_BYTES,
        "an index past MAX_STATE_BYTES",
    )?;
    for e in &entries {
        out.extend_from_slice(&e.tile_id.to_le_bytes());
        out.extend_from_slice(&e.offset.to_le_bytes());
        out.extend_from_slice(&e.length.to_le_bytes());
        out.extend_from_slice(&e.run.to_le_bytes());
    }
    Ok(out)
}

/// A directory in an index: its key (the leaf's offset in the leaf
/// section, or `ROOT`), its length there, and its entries.
type Dir<'a> = (u64, u64, &'a [u8]);

/// An index, read back and checked: the header, and each directory's key,
/// source length and entries, in place.
struct Index<'a> {
    header: Header,
    directories: Vec<Dir<'a>>,
}

fn index(bytes: &[u8]) -> Result<Index<'_>, Refusal> {
    const NOT: Refusal = Refusal("not a PMTiles source's index");
    let mut c = Cursor::new(bytes);
    if c.u32()? != INDEX_MAGIC || c.u32()? != INDEX_VERSION {
        return Err(NOT);
    }
    let internal = compression(c.u8()?)?;
    let tile_compression = compression(c.u8()?)?;
    let (min_zoom, max_zoom) = (c.u8()?, c.u8()?);
    if min_zoom > max_zoom || u32::from(max_zoom) > MAX_LEVEL {
        return Err(NOT);
    }
    let count = c.u32()? as usize;
    if count == 0 || count > 1 + MAX_CACHED_LEAVES {
        return Err(NOT);
    }
    let header = Header {
        internal,
        tile_compression,
        min_zoom,
        max_zoom,
        leaf_offset: c.u64()?,
        leaf_length: c.u64()?,
        data_offset: c.u64()?,
        data_length: c.u64()?,
    };
    if header.leaf_offset.checked_add(header.leaf_length).is_none()
        || header.data_offset.checked_add(header.data_length).is_none()
    {
        return Err(NOT);
    }
    let mut directories = Vec::with_capacity(count);
    for i in 0..count {
        let key = c.u64()?;
        let length = c.u64()?;
        let entries = c.u32()? as usize;
        let _reserved = c.u32()?;
        if (i == 0) != (key == ROOT) || entries as u64 > MAX_ENTRIES {
            return Err(NOT);
        }
        directories.push((key, length, c.take(entries * ENTRY_BYTES)?));
    }
    if c.left() != 0 {
        return Err(NOT);
    }
    Ok(Index {
        header,
        directories,
    })
}

fn write_index(
    header: &Header,
    directories: &[Dir],
    budget: &mut Budget,
) -> Result<Vec<u8>, Refusal> {
    let size = INDEX_HEADER
        + directories
            .iter()
            .map(|d| DIRECTORY_HEADER + d.2.len())
            .sum::<usize>();
    let mut out = budget.vec(
        size as u64,
        MAX_STATE_BYTES,
        "an index past MAX_STATE_BYTES",
    )?;
    out.extend_from_slice(&INDEX_MAGIC.to_le_bytes());
    out.extend_from_slice(&INDEX_VERSION.to_le_bytes());
    out.extend_from_slice(&[
        header.internal,
        header.tile_compression,
        header.min_zoom,
        header.max_zoom,
    ]);
    out.extend_from_slice(&(directories.len() as u32).to_le_bytes());
    for v in [
        header.leaf_offset,
        header.leaf_length,
        header.data_offset,
        header.data_length,
    ] {
        out.extend_from_slice(&v.to_le_bytes());
    }
    for (key, length, entries) in directories {
        out.extend_from_slice(&key.to_le_bytes());
        out.extend_from_slice(&length.to_le_bytes());
        out.extend_from_slice(&((entries.len() / ENTRY_BYTES) as u32).to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(entries);
    }
    Ok(out)
}

fn entry_at(entries: &[u8], i: usize) -> Result<Entry, Refusal> {
    let at = i
        .checked_mul(ENTRY_BYTES)
        .ok_or(Refusal("an index that doesn't hold"))?;
    let mut c = Cursor::new(
        entries
            .get(at..)
            .ok_or(Refusal("an index that doesn't hold"))?,
    );
    Ok(Entry {
        tile_id: c.u64()?,
        offset: c.u64()?,
        length: c.u32()?,
        run: c.u32()?,
    })
}

/// The entry that covers `id` in a directory, as PMTiles' readers find it:
/// the last entry at or before `id`, if it's a leaf or its run reaches `id`.
fn find(entries: &[u8], id: u64) -> Result<Option<Entry>, Refusal> {
    let (mut lo, mut hi) = (0usize, entries.len() / ENTRY_BYTES);
    while lo < hi {
        let mid = lo + (hi - lo) / 2;
        if entry_at(entries, mid)?.tile_id <= id {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }
    let Some(last) = lo.checked_sub(1) else {
        return Ok(None);
    };
    let e = entry_at(entries, last)?;
    Ok((e.run == 0 || id - e.tile_id < u64::from(e.run)).then_some(e))
}

/// The tile ID of `key`: the tiles of every level above it, then its place
/// along the level's Hilbert curve.
pub fn tile_id(key: TileKey) -> Result<u64, Refusal> {
    if !in_tree(key) {
        return Err(Refusal("a tile key outside the Web Mercator quadtree"));
    }
    let above = ((1u64 << (2 * key.level)) - 1) / 3;
    let n = 1u64 << key.level;
    let (mut x, mut y) = (u64::from(key.x), u64::from(key.y));
    let mut d = 0u64;
    let mut s = n / 2;
    while s > 0 {
        let rx = u64::from(x & s > 0);
        let ry = u64::from(y & s > 0);
        d += s * s * ((3 * rx) ^ ry);
        if ry == 0 {
            if rx == 1 {
                x = n - 1 - x;
                y = n - 1 - y;
            }
            std::mem::swap(&mut x, &mut y);
        }
        s /= 2;
    }
    Ok(above + d)
}

/// Where tile `key` stands in the index: absent, at a range of the
/// archive's tile data, or behind a leaf directory the index lacks, with
/// the leaves the walk went through (as places in the index), in order.
enum Found {
    Absent,
    Tile(Entry),
    Leaf(Entry, Vec<usize>),
}

fn resolve(ix: &Index, key: TileKey) -> Result<Found, Refusal> {
    let id = tile_id(key)?;
    let h = &ix.header;
    if key.level < u32::from(h.min_zoom) || key.level > u32::from(h.max_zoom) {
        return Ok(Found::Absent);
    }
    let mut dir = ix.directories[0].2;
    let mut path = Vec::with_capacity(MAX_DEPTH);
    for _ in 0..MAX_DEPTH {
        match find(dir, id)? {
            None => return Ok(Found::Absent),
            Some(e) if e.run > 0 => {
                if e.offset
                    .checked_add(u64::from(e.length))
                    .is_none_or(|end| end > h.data_length)
                {
                    return Err(Refusal("a PMTiles tile past the archive's tile data"));
                }
                return Ok(Found::Tile(e));
            }
            Some(e) => {
                if e.offset
                    .checked_add(u64::from(e.length))
                    .is_none_or(|end| end > h.leaf_length)
                {
                    return Err(Refusal(
                        "a PMTiles leaf directory past the archive's leaf section",
                    ));
                }
                match ix
                    .directories
                    .iter()
                    .enumerate()
                    .skip(1)
                    .find(|(_, d)| d.0 == e.offset && d.1 == u64::from(e.length))
                {
                    Some((at, d)) => {
                        path.push(at);
                        dir = d.2;
                    }
                    // A leaf past the third level of leaves: refused
                    // now, not after a round fetches it.
                    None if path.len() == MAX_DEPTH - 1 => {
                        return Err(Refusal("a PMTiles directory chain past MAX_DEPTH"));
                    }
                    None => return Ok(Found::Leaf(e, path)),
                }
            }
        }
    }
    Err(Refusal("a PMTiles directory chain past MAX_DEPTH"))
}

fn dir_bytes(d: &Dir) -> u64 {
    (DIRECTORY_HEADER + d.2.len()) as u64
}

/// The directories an index keeps, within `cap` bytes: the root, then the
/// newest of `others` (oldest first) that fit, in their order, then `path`,
/// the leaves a tile walks through and the one it adds, which always fit.
/// A directory of `others` with the same key and length as one of `path`'s
/// is dropped: `path` holds it.
fn keep<'a>(
    root: Dir<'a>,
    others: &[Dir<'a>],
    path: &[Dir<'a>],
    cap: u64,
) -> Result<Vec<Dir<'a>>, Refusal> {
    let mut size = INDEX_HEADER as u64 + dir_bytes(&root) + path.iter().map(dir_bytes).sum::<u64>();
    if size > cap || path.len() > MAX_CACHED_LEAVES {
        return Err(Refusal("an index past MAX_STATE_BYTES"));
    }
    let mut kept = Vec::with_capacity(MAX_CACHED_LEAVES - path.len());
    for d in others.iter().rev() {
        if path.iter().any(|p| p.0 == d.0 && p.1 == d.1) {
            continue;
        }
        size += dir_bytes(d);
        if kept.len() + path.len() >= MAX_CACHED_LEAVES || size > cap {
            break;
        }
        kept.push(*d);
    }
    let mut out = Vec::with_capacity(1 + kept.len() + path.len());
    out.push(root);
    out.extend(kept.into_iter().rev());
    out.extend_from_slice(path);
    Ok(out)
}

impl Reader for PmTiles {
    fn open(&self, options: &[u8], _budget: &mut Budget) -> Result<Step, Refusal> {
        if !options.is_empty() {
            return Err(Refusal("a PMTiles source takes no options"));
        }
        Ok(Step::Needs {
            state: Vec::new(),
            needs: vec![Need::Range {
                resource: 0,
                start: 0,
                length: FIRST_BYTES,
            }],
        })
    }

    fn feed(
        &self,
        state: &[u8],
        need: u32,
        bytes: &[u8],
        budget: &mut Budget,
    ) -> Result<Step, Refusal> {
        if need != 0 {
            return Err(Refusal("bytes for a need the step didn't list"));
        }
        if state.is_empty() {
            // The archive's first bytes: the header and the root directory.
            if bytes.len() as u64 > FIRST_BYTES {
                return Err(Refusal("more bytes than the step asked for"));
            }
            let (h, root) = header(bytes)?;
            let root = directory(root, h.internal, budget)?;
            let index = write_index(&h, &[(ROOT, 0, &root)], budget)?;
            return Ok(Step::Ready { index });
        }
        // A leaf directory, for the index the state carries.
        let mut c = Cursor::new(state);
        if c.u32()? != LEAF_STATE_MAGIC {
            return Err(Refusal("not a PMTiles reader's state"));
        }
        let (offset, length) = (c.u64()?, c.u64()?);
        if offset == ROOT {
            return Err(Refusal("not a PMTiles reader's state"));
        }
        let ix = index(c.take(c.left())?)?;
        if bytes.len() as u64 != length {
            return Err(Refusal("a PMTiles leaf directory of the wrong size"));
        }
        let leaf = directory(bytes, ix.header.internal, budget)?;
        // The root, the newest leaves that fit, then this one. The tile's
        // walk is the newest (`tile` put it last), so it stays.
        let dirs = keep(
            ix.directories[0],
            &ix.directories[1..],
            &[(offset, length, &leaf)],
            MAX_STATE_BYTES,
        )?;
        let index = write_index(&ix.header, &dirs, budget)?;
        Ok(Step::Ready { index })
    }

    fn tile(
        &self,
        index_bytes: &[u8],
        key: TileKey,
        budget: &mut Budget,
    ) -> Result<TileStep, Refusal> {
        let ix = index(index_bytes)?;
        Ok(match resolve(&ix, key)? {
            Found::Absent => TileStep::Tile(Vec::new()),
            Found::Tile(e) => TileStep::Tile(vec![Need::Range {
                resource: 0,
                start: ix.header.data_offset + e.offset,
                length: u64::from(e.length),
            }]),
            Found::Leaf(e, path) => {
                // The index to grow, with the leaves this tile walked
                // through moved last, so `feed` keeps them before the rest.
                let walked: Vec<Dir> = path.iter().map(|&at| ix.directories[at]).collect();
                let others: Vec<Dir> = ix
                    .directories
                    .iter()
                    .enumerate()
                    .skip(1)
                    .filter(|(at, _)| !path.contains(at))
                    .map(|(_, d)| *d)
                    .collect();
                let dirs = keep(
                    ix.directories[0],
                    &others,
                    &walked,
                    MAX_STATE_BYTES - LEAF_STATE_HEADER as u64,
                )?;
                let grown = write_index(&ix.header, &dirs, budget)?;
                let mut state = budget.vec(
                    (LEAF_STATE_HEADER + grown.len()) as u64,
                    MAX_STATE_BYTES,
                    "a state past MAX_STATE_BYTES",
                )?;
                state.extend_from_slice(&LEAF_STATE_MAGIC.to_le_bytes());
                state.extend_from_slice(&e.offset.to_le_bytes());
                state.extend_from_slice(&u64::from(e.length).to_le_bytes());
                state.extend_from_slice(&grown);
                TileStep::Index {
                    state,
                    needs: vec![Need::Range {
                        resource: 0,
                        start: ix.header.leaf_offset + e.offset,
                        length: u64::from(e.length),
                    }],
                }
            }
        })
    }

    fn decode(
        &self,
        index_bytes: &[u8],
        key: TileKey,
        parts: &[&[u8]],
        budget: &mut Budget,
    ) -> Result<DecodedTile, Refusal> {
        let ix = index(index_bytes)?;
        match (resolve(&ix, key)?, parts) {
            (Found::Absent, []) => decode_mvt(key, &[], budget),
            (Found::Tile(e), [bytes]) if bytes.len() as u64 == u64::from(e.length) => {
                if ix.header.tile_compression == COMPRESSION_GZIP && !gzip::is_gzip(bytes) {
                    return Err(Refusal(
                        "a PMTiles tile that isn't compressed as its header says",
                    ));
                }
                decode_mvt(key, bytes, budget)
            }
            (Found::Leaf(..), _) => Err(Refusal(
                "a tile whose leaf directory the index doesn't hold",
            )),
            _ => Err(Refusal("a tile's bytes don't match its needs")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(level: u32, x: u32, y: u32) -> TileKey {
        TileKey { level, x, y }
    }

    #[test]
    fn numbers_tiles_as_the_specification_does() {
        // The specification's examples: level 0, then level 1's four along the curve.
        assert_eq!(tile_id(key(0, 0, 0)).unwrap(), 0);
        assert_eq!(tile_id(key(1, 0, 0)).unwrap(), 1);
        assert_eq!(tile_id(key(1, 0, 1)).unwrap(), 2);
        assert_eq!(tile_id(key(1, 1, 1)).unwrap(), 3);
        assert_eq!(tile_id(key(1, 1, 0)).unwrap(), 4);
        assert_eq!(tile_id(key(2, 0, 0)).unwrap(), 5);
        assert!(tile_id(key(1, 2, 0)).is_err());
        assert!(tile_id(key(31, 0, 0)).is_err());
        // Each level's IDs are a run with no gap, and neighbors along the
        // curve are neighbors on the map (a Hilbert curve's property).
        for level in 0..6u32 {
            let n = 1u32 << level;
            let base = ((1u64 << (2 * level)) - 1) / 3;
            let mut at = vec![None; (n * n) as usize];
            for x in 0..n {
                for y in 0..n {
                    let d = (tile_id(key(level, x, y)).unwrap() - base) as usize;
                    assert!(at[d].replace((x, y)).is_none());
                }
            }
            for w in at.windows(2) {
                let ((ax, ay), (bx, by)) = (w[0].unwrap(), w[1].unwrap());
                assert_eq!(ax.abs_diff(bx) + ay.abs_diff(by), 1);
            }
        }
        // The deepest level stays in u64.
        let deepest = tile_id(key(30, (1 << 30) - 1, 0)).unwrap();
        assert!(deepest < (((1u64 << 62) - 1) / 3) * 4);
    }
}
