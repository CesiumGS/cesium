//! A tile's content, the tile jobs, overzoom, and an untiled source's index.

use crate::clip::{P, Step, clip_ring, clip_segment};
use crate::features::{Features, PartKind};
use crate::scheme::{MAX_LEVEL, Rect, Scheme, TileKey};
use crate::slice::{MAX_SLICE_BYTES, NONE, Slice, longest_part};
use cesium_decoded_tile::{Budget, Refusal};

const PAST_THE_SCHEME: Refusal = Refusal("a tile key past the scheme");

/// How a source is tiled. Sizes are in tile units: a tile is `extent` units
/// across at every level, as an MVT tile is (S1's default 4,096), so the
/// buffer and the tolerance are the same share of a tile at every level.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Options {
    pub scheme: Scheme,
    /// A tile's width in tile units: 4,096.
    pub extent: f64,
    /// How far past its edge a tile's content reaches, tile units: 64.
    pub buffer: f64,
    /// The simplification tolerance, tile units: 3. A line shorter than it,
    /// or a ring whose area is under its square, is dropped at that level.
    pub tolerance: f64,
    /// The deepest level the tree divides to: 20.
    pub max_level: u32,
    /// A tile whose slice holds this many positions or fewer doesn't divide:
    /// 4,096.
    pub leaf_positions: u64,
    /// An index's slices' bound, bytes: the coarse level is the first where
    /// no tile's slice is larger. 8 MiB; at most [`MAX_SLICE_BYTES`].
    pub index_slice_bytes: u64,
}

impl Options {
    /// The defaults for `scheme`.
    pub fn new(scheme: Scheme) -> Options {
        Options {
            scheme,
            extent: 4096.0,
            buffer: 64.0,
            tolerance: 3.0,
            max_level: 20,
            leaf_positions: 4096,
            index_slice_bytes: 8 << 20,
        }
    }

    /// Refuses options out of range. The buffer must be at least twice the
    /// tolerance, or a feature that reaches a tile's own box could be in none
    /// of its children (README, "What it guarantees").
    fn check(&self) -> Result<(), Refusal> {
        let ok = self.extent.is_finite()
            && self.extent > 0.0
            && self.buffer.is_finite()
            && self.tolerance.is_finite()
            && self.tolerance >= 0.0
            && self.buffer >= 2.0 * self.tolerance
            && self.max_level <= MAX_LEVEL
            && self.index_slice_bytes <= MAX_SLICE_BYTES;
        if ok {
            Ok(())
        } else {
            Err(Refusal(
                "tiling options out of range (extent above 0, tolerance 0 or more, buffer at least twice the tolerance, max_level to MAX_LEVEL, index_slice_bytes to MAX_SLICE_BYTES)",
            ))
        }
    }

    /// The simplification tolerance at `level`, plane units; `None` past
    /// [`MAX_LEVEL`].
    pub fn tolerance_at(&self, level: u32) -> Option<f64> {
        Some(self.tolerance / self.extent * self.scheme.tile_size(level)?)
    }

    /// The buffer at `level`, plane units; `None` past [`MAX_LEVEL`].
    pub fn buffer_at(&self, level: u32) -> Option<f64> {
        Some(self.buffer / self.extent * self.scheme.tile_size(level)?)
    }

    /// The tile's box with its buffer: what its content is clipped to.
    /// `None` for a key the scheme hasn't.
    pub fn buffered(&self, key: TileKey) -> Option<Rect> {
        Some(self.scheme.bounds(key)?.expand(self.buffer_at(key.level)?))
    }

    /// What a tile at `level` that divides further is accurate to: its
    /// tolerance, in meters at the equator (where a plane unit is longest);
    /// `None` past [`MAX_LEVEL`]. A tile that doesn't divide is exact: 0.
    pub fn geometric_error(&self, level: u32) -> Option<f64> {
        Some(self.tolerance_at(level)? * self.scheme.meters_per_unit())
    }

    fn tolerance(&self, level: u32) -> Result<f64, Refusal> {
        self.tolerance_at(level).ok_or(PAST_THE_SCHEME)
    }

    fn error(&self, level: u32) -> Result<f64, Refusal> {
        self.geometric_error(level).ok_or(PAST_THE_SCHEME)
    }

    fn clip_box(&self, key: TileKey) -> Result<Rect, Refusal> {
        self.buffered(key).ok_or(PAST_THE_SCHEME)
    }

    /// The box a slice must hold for a tile at `key` and all below it.
    fn needs(&self, key: TileKey) -> Result<Rect, Refusal> {
        Ok(self.clip_box(key)?.expand(self.tolerance(key.level)?))
    }
}

/// One tile, cut.
#[derive(Clone, Debug, PartialEq)]
pub struct Tile {
    pub key: TileKey,
    /// Its features, clipped to its buffered box, in the plane.
    pub content: Features,
    /// What its content is accurate to, meters: its level's tolerance, or 0
    /// for a tile that doesn't divide.
    pub geometric_error: f64,
    /// Whether the tree stops here.
    pub leaf: bool,
    /// What its children are cut from, when they are cut from this tile:
    /// `None` for a leaf, an overzoomed tile, or a tile above an index's
    /// coarse level (whose children come from the index).
    pub slice: Option<Slice>,
}

/// Keep every position: a leaf's tolerance.
const KEEP_ALL: f64 = -1.0;

/// The features of `slice` that reach `r`, simplified to tolerance `t`
/// (plane units; [`KEEP_ALL`] for none) and clipped to `r`. Parts smaller
/// than the tolerance are dropped.
fn content(slice: &Slice, r: Rect, t: f64, budget: &mut Budget) -> Result<Features, Refusal> {
    let threshold = if t < 0.0 { KEEP_ALL } else { t * t };
    let f = &slice.features;
    // Each part's kept indices and its steps, for a while.
    budget.charge(longest_part(f) * (8 + size_of::<Step>() as u64))?;
    let positions = &f.positions;
    let mut out = Features::new();
    let c = r.center();
    for feature in 0..f.len() {
        let mut outer_kept = false;
        for part in f.parts(feature) {
            let start = f.part_positions[part] as usize;
            let end = f.part_positions[part + 1] as usize;
            let kind = f.part_kinds[part];
            if kind == PartKind::Hole && !outer_kept {
                continue;
            }
            if kind == PartKind::Outer {
                outer_kept = false;
            }
            let size = slice.sizes[part];
            let small = match kind {
                PartKind::Points => false,
                PartKind::Line => t >= 0.0 && size < t,
                PartKind::Outer | PartKind::Hole => t >= 0.0 && size < t * t,
            };
            if small {
                continue;
            }
            let kept: Vec<usize> = (start..end)
                .filter(|&i| kind == PartKind::Points || slice.importance[i] > threshold)
                .collect();
            match kind {
                PartKind::Points => {
                    let points: Vec<P> = kept
                        .iter()
                        .map(|&i| positions[i])
                        .filter(|p| r.contains(p[0], p[1]))
                        .collect();
                    if !points.is_empty() {
                        charge(budget, points.len())?;
                        out.push_part(PartKind::Points, &points);
                    }
                }
                PartKind::Line => {
                    // Split where the simplified line has positions the
                    // slice doesn't hold; those stretches are outside `r`.
                    let mut piece: Vec<P> = Vec::new();
                    let mut pieces: Vec<Vec<P>> = Vec::new();
                    for w in kept.windows(2) {
                        let (a, b) = (w[0], w[1]);
                        if open(slice, a, b, threshold) {
                            flush(&mut pieces, &mut piece);
                            continue;
                        }
                        match clip_segment(positions[a], positions[b], r) {
                            None => flush(&mut pieces, &mut piece),
                            Some((p, q)) => {
                                if piece.last() != Some(&p) {
                                    flush(&mut pieces, &mut piece);
                                    piece.push(p);
                                }
                                if q != p {
                                    piece.push(q);
                                }
                                if q != positions[b] {
                                    flush(&mut pieces, &mut piece);
                                }
                            }
                        }
                    }
                    flush(&mut pieces, &mut piece);
                    for line in pieces {
                        charge(budget, line.len())?;
                        out.push_part(PartKind::Line, &line);
                    }
                }
                PartKind::Outer | PartKind::Hole => {
                    let mut steps = Vec::with_capacity(kept.len());
                    for w in kept.windows(2) {
                        let (a, b) = (w[0], w[1]);
                        if open(slice, a, b, threshold) {
                            let turned: f64 = (a + 1..=b).map(|i| slice.piece_sweep(i, c)).sum();
                            steps.push(Step::Stretch(positions[a], turned));
                        } else {
                            steps.push(Step::Segment(positions[a], positions[b]));
                        }
                    }
                    if let Some(ring) = clip_ring(&steps, r, budget)? {
                        charge(budget, ring.len())?;
                        out.push_part(kind, &ring);
                        if kind == PartKind::Outer {
                            outer_kept = true;
                        }
                    }
                }
            }
        }
        if *out.feature_parts.last().unwrap() as usize != out.part_kinds.len() {
            out.end_feature(f.keys[feature], f.kinds[feature]);
        }
    }
    Ok(out)
}

/// Whether the simplified part has positions between kept positions `a`
/// and `b` that the slice doesn't hold: a gap between them left out a
/// position the tolerance keeps.
fn open(slice: &Slice, a: usize, b: usize, threshold: f64) -> bool {
    (a + 1..=b).any(|i| slice.gaps[i] != NONE && slice.gaps[i] > threshold)
}

fn flush(pieces: &mut Vec<Vec<P>>, piece: &mut Vec<P>) {
    if piece.len() >= 2 {
        pieces.push(std::mem::take(piece));
    } else {
        piece.clear();
    }
}

fn charge(budget: &mut Budget, positions: usize) -> Result<(), Refusal> {
    budget.charge(positions as u64 * 24 + 16)
}

/// Tile `key`, cut from `from`: a slice that holds it (its parent's
/// [`Tile::slice`], an index's slice at its coarse level, or a whole
/// source). Its content is clipped to its buffered box and simplified to its
/// level's tolerance; if its own slice holds `leaf_positions` or fewer, or it
/// is at `max_level`, it is a leaf and its content is exact.
pub fn tile(
    from: &Slice,
    key: TileKey,
    options: &Options,
    budget: &mut Budget,
) -> Result<Tile, Refusal> {
    options.check()?;
    if from.scheme != options.scheme {
        return Err(Refusal("a slice of another scheme"));
    }
    if !options.scheme.has(key) || key.level > options.max_level {
        return Err(Refusal("a tile key past the scheme or max_level"));
    }
    if from.floor != NONE {
        return Err(Refusal("a generalized slice is read through its index"));
    }
    let needs = options.needs(key)?;
    if let Some(cut) = from.cut
        && !cut.holds(needs)
    {
        return Err(Refusal("a slice that doesn't hold the tile"));
    }
    let own = from.cut(needs, budget)?;
    let leaf =
        key.level >= options.max_level || own.position_count() as u64 <= options.leaf_positions;
    let r = options.clip_box(key)?;
    if leaf {
        Ok(Tile {
            key,
            content: content(&own, r, KEEP_ALL, budget)?,
            geometric_error: 0.0,
            leaf: true,
            slice: None,
        })
    } else {
        Ok(Tile {
            key,
            content: content(&own, r, options.tolerance(key.level)?, budget)?,
            geometric_error: options.error(key.level)?,
            leaf: false,
            slice: Some(own),
        })
    }
}

/// Tile `key`, below a tiled source's last level, cut from `last`: the
/// content of its ancestor `last_key` at that level, in the plane. Its
/// content is the ancestor's clipped to its buffered box, with nothing
/// simplified and no new detail. Its geometric error is the ancestor's
/// (`last_error`, meters) halved per level below it, and 0 at
/// `max_overzoom` levels below, where the tree stops.
///
/// Overzoom adds no precision: a tiled source's own rounding (an MVT
/// tile's integer coordinates in its extent) stays what it was.
pub fn overzoom(
    last: &Features,
    last_key: TileKey,
    last_error: f64,
    key: TileKey,
    max_overzoom: u32,
    options: &Options,
    budget: &mut Budget,
) -> Result<Tile, Refusal> {
    options.check()?;
    if !options.scheme.has(key) || !options.scheme.has(last_key) {
        return Err(Refusal("a tile key past the scheme"));
    }
    let below = key.level.saturating_sub(last_key.level);
    if below == 0 || below > max_overzoom || key.ancestor(last_key.level) != Some(last_key) {
        return Err(Refusal(
            "an overzoomed tile that isn't within max_overzoom levels below its ancestor",
        ));
    }
    if !(last_error.is_finite() && last_error >= 0.0) {
        return Err(Refusal("a geometric error that isn't finite and 0 or more"));
    }
    let slice = Slice::unsimplified(options.scheme, last, budget)?;
    let leaf = below == max_overzoom;
    Ok(Tile {
        key,
        content: content(&slice, options.clip_box(key)?, KEEP_ALL, budget)?,
        geometric_error: if leaf {
            0.0
        } else {
            last_error / f64::from(1u32 << below.min(31))
        },
        leaf,
        slice: None,
    })
}

/// An untiled source's index: what the host holds after open. Its tiles at
/// the coarse level each have a slice, the first level at which none is
/// larger than `index_slice_bytes`; the levels above it read one
/// generalized slice, the source with what the coarse level's parent
/// tolerance drops left out.
///
/// The coarse level is the same across the whole source, so a source with
/// one dense place divides everywhere to that place's level, and a polygon
/// that covers the world puts a slice in every tile there (2 × 4^level of
/// them on the geographic tree). An adaptive coarse level is CS-1683's.
#[derive(Clone, Debug, PartialEq)]
pub struct Index {
    pub coarse_level: u32,
    /// For the levels above the coarse level: `None` when it is 0.
    pub upper: Option<Slice>,
    /// The coarse level's tiles that hold anything, by key, in Z order
    /// ([`z_order`]), so the tiles below any key are one run.
    pub tiles: Vec<(TileKey, Slice)>,
}

/// A key's place in Z order (Morton's): its column's and row's bits
/// interleaved, the column's above the row's. The tiles below a key at a
/// deeper level are the run from `z_order(key) << 2d` to
/// `(z_order(key) + 1) << 2d`, `d` levels down.
pub fn z_order(key: TileKey) -> u64 {
    fn spread(v: u32) -> u64 {
        let mut v = u64::from(v);
        v = (v | (v << 16)) & 0x0000_FFFF_0000_FFFF;
        v = (v | (v << 8)) & 0x00FF_00FF_00FF_00FF;
        v = (v | (v << 4)) & 0x0F0F_0F0F_0F0F_0F0F;
        v = (v | (v << 2)) & 0x3333_3333_3333_3333;
        (v | (v << 1)) & 0x5555_5555_5555_5555
    }
    (spread(key.x) << 1) | spread(key.y)
}

/// What an index build holds at once, charged to the job's budget as its
/// peak: a slice is charged while it is held and released when it is done.
/// The budget has no release, so the ledger charges it only when what is
/// held rises past its peak so far.
struct Held {
    now: u64,
    peak: u64,
}

impl Held {
    /// Runs `job` with the budget's room plus what is charged and not held,
    /// counts what it took as held, and returns it with what it took.
    fn run<T>(
        &mut self,
        budget: &mut Budget,
        job: impl FnOnce(&mut Budget) -> Result<T, Refusal>,
    ) -> Result<(T, u64), Refusal> {
        let room = budget.left() + (self.peak - self.now);
        let mut inner = Budget::new(room);
        let out = job(&mut inner)?;
        let took = room - inner.left();
        self.now += took;
        if self.now > self.peak {
            budget.charge(self.now - self.peak)?;
            self.peak = self.now;
        }
        Ok((out, took))
    }

    /// A slice made by [`Held::run`] in `took` bytes: what it keeps stays
    /// held, the rest (a cut's scratch) is released.
    fn keep(&mut self, slice: &Slice, took: u64) {
        self.release(took.saturating_sub(slice.held_bytes()));
    }

    fn release(&mut self, bytes: u64) {
        self.now = self.now.saturating_sub(bytes);
    }
}

impl Index {
    /// An untiled source's index. The job's budget is charged the most it
    /// holds at once: the whole source's slice, one level's slices and the
    /// next's, and the generalized slice; a slice is released once its
    /// children are cut. Refused when a coarse tile's slice (at `max_level`)
    /// or the generalized slice is past [`MAX_SLICE_BYTES`], which the host
    /// couldn't hand back: the generalized slice keeps every point, since
    /// points aren't thinned.
    pub fn build(
        features: &Features,
        options: &Options,
        budget: &mut Budget,
    ) -> Result<Index, Refusal> {
        options.check()?;
        let mut held = Held { now: 0, peak: 0 };
        let (whole, _) = held.run(budget, |b| Slice::whole(options.scheme, features, b))?;
        let mut level = 0;
        let mut tiles: Vec<(TileKey, Slice)> = Vec::new();
        for key in options.scheme.roots() {
            let needs = options.needs(key)?;
            let (slice, took) = held.run(budget, |b| whole.cut(needs, b))?;
            held.keep(&slice, took);
            if slice.feature_count() > 0 {
                tiles.push((key, slice));
            } else {
                held.release(slice.held_bytes());
            }
        }
        while level < options.max_level
            && tiles
                .iter()
                .any(|(_, s)| s.encoded_len() > options.index_slice_bytes)
        {
            let mut next = Vec::new();
            for (key, slice) in tiles {
                for child in key.children().ok_or(PAST_THE_SCHEME)? {
                    let needs = options.needs(child)?;
                    let (cut, took) = held.run(budget, |b| slice.cut(needs, b))?;
                    held.keep(&cut, took);
                    if cut.feature_count() > 0 {
                        next.push((child, cut));
                    } else {
                        held.release(cut.held_bytes());
                    }
                }
                // Its children are cut: the parent's slice is done.
                held.release(slice.held_bytes());
            }
            tiles = next;
            level += 1;
        }
        if tiles.iter().any(|(_, s)| s.encoded_len() > MAX_SLICE_BYTES) {
            return Err(Refusal(
                "a coarse tile's slice past MAX_SLICE_BYTES at max_level",
            ));
        }
        let upper = if level > 0 {
            let t = options.tolerance(level - 1)?;
            let (upper, _) = held.run(budget, |b| whole.generalized(t * t, b))?;
            if upper.encoded_len() > MAX_SLICE_BYTES {
                return Err(Refusal(
                    "the levels above the coarse level hold past MAX_SLICE_BYTES (points aren't thinned)",
                ));
            }
            Some(upper)
        } else {
            None
        };
        tiles.sort_by_key(|(k, _)| z_order(*k));
        Ok(Index {
            coarse_level: level,
            upper,
            tiles,
        })
    }

    /// Tile `key` at or above the coarse level. Below it, cut each tile from
    /// its parent's [`Tile::slice`] with [`tile`].
    ///
    /// Above the coarse level, whether anything is below the tile is a
    /// search of the tiles in Z order; its content reads the whole
    /// generalized slice, every feature, so its work grows with the source,
    /// not the tile (an index of the slice by box is CS-1683's). A tile with
    /// nothing below it is a leaf whose content is only what reaches into
    /// its buffer, simplified to its level's tolerance, so its geometric
    /// error stays that tolerance's: its content isn't exact.
    pub fn tile(
        &self,
        key: TileKey,
        options: &Options,
        budget: &mut Budget,
    ) -> Result<Tile, Refusal> {
        options.check()?;
        if !options.scheme.has(key) || key.level > self.coarse_level {
            return Err(Refusal(
                "a tile key past the scheme or the index's coarse level",
            ));
        }
        if key.level == self.coarse_level {
            return match self
                .tiles
                .binary_search_by_key(&z_order(key), |(k, _)| z_order(*k))
            {
                Ok(i) => tile(&self.tiles[i].1, key, options, budget),
                Err(_) => Ok(empty(key)),
            };
        }
        // A tile with nothing at the coarse level below it holds nothing in
        // its own box, only what reaches into its buffer: it doesn't divide.
        let d = 2 * (self.coarse_level - key.level);
        let first = z_order(key) << d;
        let past = (z_order(key) + 1) << d;
        let at = self.tiles.partition_point(|(k, _)| z_order(*k) < first);
        let holds = self
            .tiles
            .get(at)
            .is_some_and(|(k, _)| z_order(*k) < past);
        let Some(upper) = &self.upper else {
            return Ok(empty(key));
        };
        if upper.scheme != options.scheme {
            return Err(Refusal("a slice of another scheme"));
        }
        let t = options.tolerance(key.level)?;
        if t * t < upper.floor {
            return Err(Refusal("a generalized slice read below its level"));
        }
        let content = content(upper, options.clip_box(key)?, t, budget)?;
        Ok(Tile {
            key,
            geometric_error: if content.is_empty() {
                0.0
            } else {
                options.error(key.level)?
            },
            content,
            leaf: !holds,
            slice: None,
        })
    }
}

fn empty(key: TileKey) -> Tile {
    Tile {
        key,
        content: Features::new(),
        geometric_error: 0.0,
        leaf: true,
        slice: None,
    }
}

/// The content a tile at `key` would have if it were cut from `whole`
/// directly, with `t` its tolerance (plane units, or below 0 for none). The
/// tests hold every tile to it.
pub fn reference_content(
    whole: &Slice,
    key: TileKey,
    t: f64,
    options: &Options,
    budget: &mut Budget,
) -> Result<Features, Refusal> {
    content(whole, options.clip_box(key)?, t, budget)
}
