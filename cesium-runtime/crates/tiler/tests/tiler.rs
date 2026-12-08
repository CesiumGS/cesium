//! The tiler on generated data: lines, rings with holes, rings around
//! whole tiles, tiny features and points, from a seeded generator, so no
//! downloaded data is needed. Each test names the property it holds the
//! tiler to:
//!
//! - every tile's content is exactly what cutting the whole source at that
//!   tile gives, whichever slice it was cut from;
//! - tile edges match: neighbors hold the same source positions where their
//!   buffered boxes overlap, and lines cross their shared edge at the same
//!   place;
//! - features don't vanish between levels;
//! - an overzoomed tile matches its parent's content clipped to its box;
//! - and the tree, the slices' bytes and their refusals.

use cesium_decoded_tile::{Budget, Refusal};
use cesium_tiler::{
    Features, Index, Kind, Options, PartKind, Rect, Scheme, Slice, Tile, TileKey, overzoom,
    reference_content, tile,
};
use std::collections::{BTreeMap, BTreeSet};
use std::f64::consts::PI;

/// SplitMix64: a small seeded generator, the same on every machine.
struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    /// Uniform in [lo, hi).
    fn range(&mut self, lo: f64, hi: f64) -> f64 {
        lo + (hi - lo) * ((self.next() >> 11) as f64 / (1u64 << 53) as f64)
    }
}

/// A wandering line of `n` positions from `start`.
fn walk(rng: &mut Rng, start: [f64; 2], n: usize, step: f64) -> Vec<[f64; 3]> {
    let mut heading = rng.range(0.0, 2.0 * PI);
    let mut p = start;
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        out.push([p[0], p[1], i as f64]);
        heading += rng.range(-0.35, 0.35);
        let s = step * rng.range(0.3, 1.0);
        p = [p[0] + s * heading.cos(), p[1] + s * heading.sin()];
    }
    out
}

/// A closed, star-shaped ring around `c`, counterclockwise when `ccw`.
fn star(rng: &mut Rng, c: [f64; 2], radius: f64, n: usize, ccw: bool) -> Vec<[f64; 3]> {
    let mut out: Vec<[f64; 3]> = (0..n)
        .map(|i| {
            let a = 2.0 * PI * i as f64 / n as f64;
            let r = radius * rng.range(0.7, 1.0);
            [c[0] + r * a.cos(), c[1] + r * a.sin(), 10.0]
        })
        .collect();
    if !ccw {
        out.reverse();
    }
    out.push(out[0]);
    out
}

fn square(min: [f64; 2], max: [f64; 2]) -> Vec<[f64; 3]> {
    vec![
        [min[0], min[1], 0.0],
        [max[0], min[1], 0.0],
        [max[0], max[1], 0.0],
        [min[0], max[1], 0.0],
        [min[0], min[1], 0.0],
    ]
}

/// The generated source, on the geographic plane (degrees): it spans tiles
/// from level 0 down, crosses tile edges and corners, and has rings that
/// hold whole tiles, holes, tiny features and points.
fn source(seed: u64) -> Features {
    source_and_tiny(seed).0
}

/// The source, and the keys of its tiny features.
fn source_and_tiny(seed: u64) -> (Features, Vec<u64>) {
    let mut rng = Rng(seed);
    let mut f = Features::new();
    let mut key = 0u64;
    let mut next = || {
        key += 1;
        key
    };
    for _ in 0..24 {
        let start = [rng.range(-40.0, 60.0), rng.range(-30.0, 50.0)];
        let n = 50 + (rng.next() % 600) as usize;
        let step = rng.range(0.05, 0.6);
        let line = walk(&mut rng, start, n, step);
        f.push_lines(next(), &[&line]).unwrap();
    }
    for _ in 0..14 {
        let c = [rng.range(-35.0, 55.0), rng.range(-25.0, 45.0)];
        let radius = rng.range(0.5, 14.0);
        let count = 40 + (rng.next() % 400) as usize;
        let outer = star(&mut rng, c, radius, count, true);
        if rng.next().is_multiple_of(2) {
            let hole = star(&mut rng, c, radius * 0.3, 30, false);
            f.push_polygons(next(), &[&[&outer, &hole]]).unwrap();
        } else {
            f.push_polygons(next(), &[&[&outer]]).unwrap();
        }
    }
    // A ring around whole level-3 and level-4 tiles, with a hole around
    // another; and a ring with a corner cut out across tile edges.
    let big = square([0.0, 0.0], [45.0, 45.0]);
    let hole = square([22.5, 22.5], [33.75, 33.75]);
    f.push_polygons(next(), &[&[&big, &hole]]).unwrap();
    let ell = vec![
        [-22.0, -21.0, 0.0],
        [21.0, -21.0, 0.0],
        [21.0, 1.0, 0.0],
        [1.0, 1.0, 0.0],
        [1.0, 22.0, 0.0],
        [-22.0, 22.0, 0.0],
        [-22.0, -21.0, 0.0],
    ];
    f.push_polygons(next(), &[&[&ell]]).unwrap();
    // A line along a tile edge, and one through a tile corner.
    f.push_lines(next(), &[&[[0.0, -10.0, 0.0], [0.0, 10.0, 0.0]]])
        .unwrap();
    f.push_lines(
        next(),
        &[&[[-5.0, -5.0, 0.0], [5.0, 5.0, 0.0], [5.0, 20.0, 0.0]]],
    )
    .unwrap();
    // Tiny features: dropped at coarse levels, kept below.
    let mut tiny = Vec::new();
    for i in 0..6 {
        let c = [rng.range(-30.0, 50.0), rng.range(-20.0, 40.0)];
        let s = 0.02 * f64::from(i + 1);
        let k = next();
        f.push_polygons(k, &[&[&square(c, [c[0] + s, c[1] + s])]])
            .unwrap();
        let l = next();
        f.push_lines(l, &[&[[c[0], c[1], 0.0], [c[0] + s, c[1], 0.0]]])
            .unwrap();
        tiny.extend([k, l]);
    }
    // Points: one feature of many, and single ones.
    let cloud: Vec<[f64; 3]> = (0..300)
        .map(|_| [rng.range(-20.0, 40.0), rng.range(-20.0, 40.0), 0.0])
        .collect();
    f.push_points(next(), &cloud).unwrap();
    for _ in 0..40 {
        f.push_points(
            next(),
            &[[rng.range(-45.0, 90.0), rng.range(-45.0, 60.0), 0.0]],
        )
        .unwrap();
    }
    (f, tiny)
}

fn options() -> Options {
    let mut o = Options::new(Scheme::Geographic);
    o.max_level = 6;
    o.leaf_positions = 48;
    // Small enough that the index's coarse level isn't 0, so tiles above it
    // read the generalized slice and tiles at it read their own.
    o.index_slice_bytes = 24 << 10;
    o
}

/// Every tile of the tree, cut the way a host cuts them: through the index
/// at and above its coarse level, then each from its parent's slice.
fn tree(features: &Features, options: &Options) -> (Index, BTreeMap<TileKey, Tile>) {
    let mut budget = Budget::job();
    let index = Index::build(features, options, &mut budget).unwrap();
    let mut tiles = BTreeMap::new();
    let mut queue: Vec<(TileKey, Option<TileKey>)> = options
        .scheme
        .roots()
        .into_iter()
        .map(|k| (k, None))
        .collect();
    while let Some((key, parent)) = queue.pop() {
        let t = if key.level <= index.coarse_level {
            index.tile(key, options, &mut budget).unwrap()
        } else {
            let from: &Tile = &tiles[&parent.unwrap()];
            tile(from.slice.as_ref().unwrap(), key, options, &mut budget).unwrap()
        };
        if !t.leaf {
            for child in key.children().unwrap() {
                queue.push((child, Some(key)));
            }
        }
        tiles.insert(key, t);
    }
    (index, tiles)
}

/// The tolerance a tile's content was simplified to: none for a leaf whose
/// error is 0.
fn tolerance_of(t: &Tile, options: &Options) -> f64 {
    if t.geometric_error == 0.0 {
        -1.0
    } else {
        options.tolerance_at(t.key.level).unwrap()
    }
}

fn whole(features: &Features, options: &Options) -> Slice {
    Slice::whole(options.scheme, features, &mut Budget::job()).unwrap()
}

#[test]
fn every_tile_is_what_cutting_the_whole_source_gives() {
    let options = options();
    for seed in [1, 2, 3] {
        let features = source(seed);
        let (index, tiles) = tree(&features, &options);
        assert!(
            index.coarse_level > 0,
            "the index should start below level 0"
        );
        assert!(index.upper.is_some());
        let deepest = tiles.keys().map(|k| k.level).max().unwrap();
        assert_eq!(
            deepest, options.max_level,
            "the tree should reach max_level"
        );
        let reference = Reference::new(&features, &options);
        let mut compared = 0;
        for (key, t) in &tiles {
            let expected = reference.content(*key, tolerance_of(t, &options), &options);
            assert_eq!(t.content, expected, "seed {seed}, tile {key:?}");
            compared += usize::from(!t.content.is_empty());
        }
        assert!(
            compared > 200,
            "seed {seed}: only {compared} tiles held anything"
        );
    }
}

/// Cutting the whole source at a tile, one feature at a time: a feature's
/// importance is its own, so cutting each from a slice of its own and
/// joining them in order is cutting the whole, and a feature whose box
/// doesn't reach the tile adds nothing.
struct Reference {
    features: Vec<(Rect, Slice)>,
}

impl Reference {
    fn new(source: &Features, options: &Options) -> Reference {
        let features = (0..source.len())
            .map(|i| {
                let mut one = Features::new();
                let parts: Vec<Vec<[f64; 3]>> =
                    source.parts(i).map(|p| source.part(p).to_vec()).collect();
                let refs: Vec<&[[f64; 3]]> = parts.iter().map(Vec::as_slice).collect();
                match source.kinds[i] {
                    Kind::Points => one.push_points(source.keys[i], refs[0]).unwrap(),
                    Kind::Lines => one.push_lines(source.keys[i], &refs).unwrap(),
                    Kind::Polygons => {
                        let mut polygons: Vec<Vec<&[[f64; 3]]>> = Vec::new();
                        for (j, p) in source.parts(i).enumerate() {
                            if source.part_kinds[p] == PartKind::Outer {
                                polygons.push(Vec::new());
                            }
                            polygons.last_mut().unwrap().push(refs[j]);
                        }
                        let polygons: Vec<&[&[[f64; 3]]]> =
                            polygons.iter().map(Vec::as_slice).collect();
                        one.push_polygons(source.keys[i], &polygons).unwrap();
                    }
                }
                let xs = one.positions.iter().map(|p| p[0]);
                let ys = one.positions.iter().map(|p| p[1]);
                let bbox = Rect {
                    min_x: xs.clone().fold(f64::INFINITY, f64::min),
                    max_x: xs.fold(f64::NEG_INFINITY, f64::max),
                    min_y: ys.clone().fold(f64::INFINITY, f64::min),
                    max_y: ys.fold(f64::NEG_INFINITY, f64::max),
                };
                (bbox, whole(&one, options))
            })
            .collect();
        Reference { features }
    }

    fn content(&self, key: TileKey, t: f64, options: &Options) -> Features {
        let r = options.buffered(key).unwrap();
        let mut out = Features::new();
        for (bbox, slice) in &self.features {
            if !bbox.meets(r) {
                continue;
            }
            let one = reference_content(slice, key, t, options, &mut Budget::job()).unwrap();
            for i in 0..one.len() {
                for p in one.parts(i) {
                    out.part_kinds.push(one.part_kinds[p]);
                    out.positions.extend_from_slice(one.part(p));
                    out.part_positions.push(out.positions.len() as u32);
                }
                out.keys.push(one.keys[i]);
                out.kinds.push(one.kinds[i]);
                out.feature_parts.push(out.part_kinds.len() as u32);
            }
        }
        out
    }
}

/// The source positions of `content` strictly inside `r`, by feature key.
fn inside(content: &Features, r: Rect) -> BTreeSet<(u64, [u64; 3])> {
    let mut out = BTreeSet::new();
    for feature in 0..content.len() {
        for part in content.parts(feature) {
            for p in content.part(part) {
                if p[0] > r.min_x && p[0] < r.max_x && p[1] > r.min_y && p[1] < r.max_y {
                    out.insert((
                        content.keys[feature],
                        [p[0].to_bits(), p[1].to_bits(), p[2].to_bits()],
                    ));
                }
            }
        }
    }
    out
}

/// Where each line of `content` crosses the vertical line `x = e` between
/// `y0` and `y1`, by feature key, sorted.
fn crossings(content: &Features, e: f64, y0: f64, y1: f64) -> BTreeMap<u64, Vec<f64>> {
    let mut out: BTreeMap<u64, Vec<f64>> = BTreeMap::new();
    for feature in 0..content.len() {
        if content.kinds[feature] != Kind::Lines {
            continue;
        }
        for part in content.parts(feature) {
            for w in content.part(part).windows(2) {
                let (a, b) = if w[0][0] <= w[1][0] {
                    (w[0], w[1])
                } else {
                    (w[1], w[0])
                };
                if a[0] < e && b[0] > e {
                    let y = a[1] + (b[1] - a[1]) * ((e - a[0]) / (b[0] - a[0]));
                    if y > y0 && y < y1 {
                        out.entry(content.keys[feature]).or_default().push(y);
                    }
                }
            }
        }
    }
    for v in out.values_mut() {
        v.sort_by(f64::total_cmp);
    }
    out
}

#[test]
fn tile_edges_match() {
    let features = source(2);
    let options = options();
    let (_, tiles) = tree(&features, &options);
    let mut pairs = 0;
    let mut crossed = 0;
    for (key, left) in &tiles {
        let right_key = TileKey::new(key.level, key.x + 1, key.y);
        let below_key = TileKey::new(key.level, key.x, key.y + 1);
        for other in [right_key, below_key] {
            let Some(right) = tiles.get(&other) else {
                continue;
            };
            // Compare at one tolerance: both are cut at the same level.
            if tolerance_of(left, &options) != tolerance_of(right, &options) {
                continue;
            }
            let a = options.buffered(*key).unwrap();
            let b = options.buffered(other).unwrap();
            let overlap = Rect {
                min_x: a.min_x.max(b.min_x),
                min_y: a.min_y.max(b.min_y),
                max_x: a.max_x.min(b.max_x),
                max_y: a.max_y.min(b.max_y),
            };
            // The same source positions where they overlap, bit for bit.
            assert_eq!(
                inside(&left.content, overlap),
                inside(&right.content, overlap),
                "{key:?} and {other:?}"
            );
            pairs += 1;
            if other == right_key {
                // Lines cross the shared edge at the same place.
                let edge = options.scheme.bounds(*key).unwrap().max_x;
                let core = options.scheme.bounds(*key).unwrap();
                let l = crossings(&left.content, edge, core.min_y, core.max_y);
                let r = crossings(&right.content, edge, core.min_y, core.max_y);
                assert_eq!(
                    l.keys().collect::<Vec<_>>(),
                    r.keys().collect::<Vec<_>>(),
                    "{key:?}"
                );
                for (k, ys) in &l {
                    let other_ys = &r[k];
                    assert_eq!(ys.len(), other_ys.len(), "{key:?} feature {k}");
                    for (y0, y1) in ys.iter().zip(other_ys) {
                        // Each tile may hold the segment cut at its own
                        // buffered edge: the same line, rounded apart by a
                        // few units in the last place, never more.
                        assert!((y0 - y1).abs() <= 1e-11, "{key:?} feature {k}: {y0} {y1}");
                        crossed += 1;
                    }
                }
            }
        }
    }
    assert!(pairs > 300, "only {pairs} neighbor pairs");
    assert!(crossed > 100, "only {crossed} crossings");
}

/// Whether a segment meets the closed box `r`.
fn segment_meets(a: [f64; 3], b: [f64; 3], r: Rect) -> bool {
    let (mut t0, mut t1) = (0.0f64, 1.0f64);
    let d = [b[0] - a[0], b[1] - a[1]];
    for (p, q) in [
        (-d[0], a[0] - r.min_x),
        (d[0], r.max_x - a[0]),
        (-d[1], a[1] - r.min_y),
        (d[1], r.max_y - a[1]),
    ] {
        if p == 0.0 {
            if q < 0.0 {
                return false;
            }
        } else if p < 0.0 {
            t0 = t0.max(q / p);
        } else {
            t1 = t1.min(q / p);
        }
    }
    t0 <= t1
}

/// Whether `(x, y)` is inside a closed ring (even-odd).
fn in_ring(ring: &[[f64; 3]], x: f64, y: f64) -> bool {
    let mut inside = false;
    for w in ring.windows(2) {
        let (a, b) = (w[0], w[1]);
        if (a[1] > y) != (b[1] > y) && x < a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]) {
            inside = !inside;
        }
    }
    inside
}

/// Whether a feature of `content` reaches `core`, the tile's box without its
/// buffer.
fn reaches(content: &Features, feature: usize, core: Rect) -> bool {
    content.parts(feature).any(|part| {
        let points = content.part(part);
        match content.part_kinds[part] {
            PartKind::Points => points.iter().any(|p| core.contains(p[0], p[1])),
            PartKind::Line => points.windows(2).any(|w| segment_meets(w[0], w[1], core)),
            PartKind::Outer => {
                points.windows(2).any(|w| segment_meets(w[0], w[1], core))
                    || in_ring(points, core.min_x, core.min_y)
            }
            PartKind::Hole => false,
        }
    })
}

#[test]
fn features_dont_vanish_between_levels() {
    let features = source(3);
    let options = options();
    let (_, tiles) = tree(&features, &options);
    let mut checked = 0;
    for (key, t) in &tiles {
        if t.leaf {
            continue;
        }
        let core = options.scheme.bounds(*key).unwrap();
        let below: BTreeSet<u64> = key
            .children()
            .unwrap()
            .iter()
            .filter_map(|c| tiles.get(c))
            .flat_map(|c| c.content.keys.iter().copied())
            .collect();
        for feature in 0..t.content.len() {
            if reaches(&t.content, feature, core) {
                let k = t.content.keys[feature];
                assert!(
                    below.contains(&k),
                    "feature {k} in {key:?} is in none of its children"
                );
                checked += 1;
            }
        }
    }
    assert!(checked > 500, "only {checked} features checked");
}

#[test]
fn small_features_drop_at_coarse_levels_and_stay_once_kept() {
    let (features, tiny) = source_and_tiny(4);
    let options = options();
    let (_, tiles) = tree(&features, &options);
    // The shallowest level at which each feature is in a tile.
    let mut first_seen: BTreeMap<u64, u32> = BTreeMap::new();
    for (key, t) in &tiles {
        for &k in &t.content.keys {
            let e = first_seen.entry(k).or_insert(key.level);
            *e = (*e).min(key.level);
        }
    }
    assert_eq!(tiny.len(), 12);
    let mut deeper = 0;
    for k in &tiny {
        // Each is under the level-0 tolerance (about 0.13 degrees) and over
        // the deepest level's, so it shows only below level 0.
        let level = *first_seen
            .get(k)
            .unwrap_or_else(|| panic!("tiny feature {k} never shows"));
        assert!(level > 0, "tiny feature {k} is in a level-0 tile");
        deeper += usize::from(level > 1);
    }
    assert!(deeper > 0, "every tiny feature shows by level 1");
    // That a feature kept at a level is kept below it is
    // features_dont_vanish_between_levels.
}

#[test]
fn simplification_keeps_every_position_within_the_tolerance() {
    let mut rng = Rng(9);
    let line = walk(&mut rng, [3.0, 3.0], 4000, 0.01);
    let mut features = Features::new();
    features.push_lines(7, &[&line]).unwrap();
    let options = options();
    let whole = whole(&features, &options);
    let mut checked = 0;
    for level in 0..=options.max_level {
        let size = options.scheme.tile_size(level).unwrap();
        let key = TileKey::new(
            level,
            ((3.0 + 180.0) / size) as u32,
            ((90.0 - 3.0) / size) as u32,
        );
        let t = options.tolerance_at(level).unwrap();
        let content = reference_content(&whole, key, t, &options, &mut Budget::job()).unwrap();
        let kept: usize = content.parts(0).map(|p| content.part(p).len()).sum();
        let core = options.scheme.bounds(key).unwrap();
        // Every source position in the tile's own box is within the
        // tolerance of the simplified line.
        for p in line.iter().filter(|p| core.contains(p[0], p[1])) {
            let d = content
                .parts(0)
                .flat_map(|part| {
                    content
                        .part(part)
                        .windows(2)
                        .map(|w| distance(*p, w[0], w[1]))
                })
                .fold(f64::INFINITY, f64::min);
            assert!(d <= t * (1.0 + 1e-9), "level {level}: {d} > {t}");
        }
        if level == 0 {
            // The level-0 tile holds the whole line, simplified.
            assert!(
                kept < line.len() / 10,
                "level 0 kept {kept} of {}",
                line.len()
            );
        }
        checked += 1;
    }
    assert_eq!(checked, options.max_level + 1);
}

fn distance(p: [f64; 3], a: [f64; 3], b: [f64; 3]) -> f64 {
    let d = [b[0] - a[0], b[1] - a[1]];
    let len = d[0] * d[0] + d[1] * d[1];
    let t = if len == 0.0 {
        0.0
    } else {
        (((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / len).clamp(0.0, 1.0)
    };
    ((p[0] - a[0] - t * d[0]).powi(2) + (p[1] - a[1] - t * d[1]).powi(2)).sqrt()
}

/// A tiled source's last-level tile, on Web Mercator's plane: what a reader
/// would hand over for an MVT tile at level 12, with the server's buffer.
fn last_level(key: TileKey, options: &Options, seed: u64) -> Features {
    let mut rng = Rng(seed);
    let b = options.buffered(key).unwrap();
    let size = b.max_x - b.min_x;
    let mut f = Features::new();
    let at = |rng: &mut Rng| [rng.range(b.min_x, b.max_x), rng.range(b.min_y, b.max_y)];
    for i in 0..12 {
        let line = walk(&mut rng, at(&mut Rng(seed + i)), 120, size / 40.0);
        let line: Vec<_> = line
            .into_iter()
            .map(|p| {
                [
                    p[0].clamp(b.min_x, b.max_x),
                    p[1].clamp(b.min_y, b.max_y),
                    p[2],
                ]
            })
            .collect();
        f.push_lines(i, &[&line]).unwrap();
    }
    for i in 0..6 {
        let ring = star(&mut rng, at(&mut Rng(seed + 100 + i)), size / 5.0, 60, true);
        let ring: Vec<_> = ring
            .into_iter()
            .map(|p| {
                [
                    p[0].clamp(b.min_x, b.max_x),
                    p[1].clamp(b.min_y, b.max_y),
                    p[2],
                ]
            })
            .collect();
        f.push_polygons(100 + i, &[&[&ring]]).unwrap();
    }
    let points: Vec<_> = (0..80)
        .map(|_| {
            let p = at(&mut rng);
            [p[0], p[1], 0.0]
        })
        .collect();
    f.push_points(200, &points).unwrap();
    f
}

#[test]
fn overzoomed_tiles_match_their_parents_clipped_content() {
    let options = Options::new(Scheme::WebMercator);
    let last_key = TileKey::new(12, 2200, 1343);
    let last = last_level(last_key, &options, 5);
    let last_error = 38.2;
    let max_overzoom = 3;
    let mut budget = Budget::job();
    let mut cut: BTreeMap<TileKey, Tile> = BTreeMap::new();
    let mut frontier = vec![last_key];
    for _ in 0..max_overzoom {
        let mut next = Vec::new();
        for key in frontier {
            for child in key.children().unwrap() {
                let t = overzoom(
                    &last,
                    last_key,
                    last_error,
                    child,
                    max_overzoom,
                    &options,
                    &mut budget,
                )
                .unwrap();
                next.push(child);
                cut.insert(child, t);
            }
        }
        frontier = next;
    }
    assert_eq!(cut.len(), 4 + 16 + 64);
    let mut matched = 0;
    for (key, t) in &cut {
        let below = key.level - last_key.level;
        // Its error halves per level, and the tree stops at max_overzoom.
        if below == max_overzoom {
            assert!(t.leaf);
            assert_eq!(t.geometric_error, 0.0);
        } else {
            assert!(!t.leaf);
            assert_eq!(t.geometric_error, last_error / f64::from(1u32 << below));
        }
        assert!(t.slice.is_none());
        if below == 1 {
            continue;
        }
        // The same tile cut from its parent's content instead.
        let parent = key.parent().unwrap();
        let from_parent = overzoom(
            &cut[&parent].content,
            parent,
            1.0,
            *key,
            1,
            &options,
            &mut budget,
        )
        .unwrap()
        .content;
        let r = options.buffered(*key).unwrap();
        assert_eq!(t.content.keys, from_parent.keys, "{key:?}");
        assert_eq!(t.content.part_kinds, from_parent.part_kinds, "{key:?}");
        assert_eq!(
            t.content.part_positions, from_parent.part_positions,
            "{key:?}"
        );
        for (p, q) in t.content.positions.iter().zip(&from_parent.positions) {
            let on_edge = |p: &[f64; 3]| {
                p[0] == r.min_x || p[0] == r.max_x || p[1] == r.min_y || p[1] == r.max_y
            };
            if on_edge(p) {
                // A crossing computed from a segment the parent had already
                // cut: a few units in the last place apart (2⁻⁴⁰ of the
                // world's width is about 36 µm at the equator).
                assert!(
                    (p[0] - q[0]).abs() <= 2f64.powi(-40) && (p[1] - q[1]).abs() <= 2f64.powi(-40),
                    "{key:?}: {p:?} {q:?}"
                );
            } else {
                assert_eq!(p, q, "{key:?}");
            }
        }
        matched += usize::from(!t.content.is_empty());
    }
    assert!(
        matched > 40,
        "only {matched} overzoomed tiles held anything"
    );
}

#[test]
fn overzoom_refuses_tiles_outside_its_reach() {
    let options = Options::new(Scheme::WebMercator);
    let last_key = TileKey::new(12, 2200, 1343);
    let last = last_level(last_key, &options, 6);
    let mut budget = Budget::job();
    let not_below = TileKey::new(13, 0, 0);
    let too_deep = TileKey::new(16, 2200 * 16, 1343 * 16);
    let itself = last_key;
    for key in [not_below, too_deep, itself] {
        assert!(
            overzoom(&last, last_key, 1.0, key, 3, &options, &mut budget).is_err(),
            "{key:?}"
        );
    }
}

#[test]
fn the_geographic_tree_has_an_explicit_root_over_two_implicit_quadtrees() {
    let s = Scheme::Geographic;
    let root = s.root();
    assert_eq!(root.key, None);
    assert_eq!(
        root.children,
        vec![TileKey::new(0, 0, 0), TileKey::new(0, 1, 0)]
    );
    assert!(root.implicit_below);
    assert_eq!((root.region.west, root.region.east), (-PI, PI));
    assert_eq!(
        (root.region.south, root.region.north),
        (-PI / 2.0, PI / 2.0)
    );
    // As 2.0's TilingScheme.geographic: 2^(z+1) by 2^z tiles of π / 2^z
    // radians, rows from the north.
    for level in [0, 1, 7, 20] {
        assert_eq!(s.columns(level).unwrap(), 2 << level);
        assert_eq!(s.rows(level).unwrap(), 1 << level);
        assert_eq!(
            s.tile_size(level).unwrap().to_radians(),
            PI / f64::from(1u32 << level)
        );
    }
    assert_eq!(
        s.bounds(TileKey::new(0, 0, 0)).unwrap(),
        Rect {
            min_x: -180.0,
            min_y: -90.0,
            max_x: 0.0,
            max_y: 90.0
        }
    );
    // Each child is a quarter of its parent's region: implicit tiling's rule.
    // In the plane (degrees) exactly; in radians to the conversion's
    // rounding.
    let key = TileKey::new(5, 41, 9);
    let parent = s.bounds(key).unwrap();
    let kids: Vec<_> = key
        .children()
        .unwrap()
        .iter()
        .map(|k| s.bounds(*k).unwrap())
        .collect();
    let [mid_x, mid_y] = parent.center();
    assert_eq!((kids[0].max_x, kids[0].min_y), (mid_x, mid_y));
    assert_eq!((kids[3].min_x, kids[3].max_y), (mid_x, mid_y));
    let region = s.region(key.children().unwrap()[0]).unwrap();
    assert!((region.east - mid_x.to_radians()).abs() <= f64::EPSILON);
    assert!((region.south - mid_y.to_radians()).abs() <= f64::EPSILON);
    // Neighbors share their edges bit for bit.
    for level in [3, 11, 24] {
        let a = s.bounds(TileKey::new(level, 5, 2)).unwrap();
        let b = s.bounds(TileKey::new(level, 6, 3)).unwrap();
        assert_eq!(a.max_x, b.min_x);
        assert_eq!(a.min_y, b.max_y);
    }
}

#[test]
fn the_web_mercator_tree_is_explicit() {
    let s = Scheme::WebMercator;
    let root = s.root();
    assert_eq!(root.key, Some(TileKey::new(0, 0, 0)));
    assert!(!root.implicit_below);
    assert_eq!(root.children.len(), 4);
    // Its children don't halve its latitude: each region is its own.
    let key = TileKey::new(3, 2, 2);
    let parent = s.region(key).unwrap();
    let kid = s.region(key.children().unwrap()[0]).unwrap();
    let mid_lat = (parent.south + parent.north) / 2.0;
    assert!(
        (kid.south - mid_lat).abs() > 1e-3,
        "{} {}",
        kid.south,
        mid_lat
    );
    // Its limit, and positions there and back.
    let north = s.region(TileKey::new(0, 0, 0)).unwrap().north.to_degrees();
    assert!((north - 85.051_128_779_806_59).abs() < 1e-12, "{north}");
    for (lon, lat) in [(0.0, 0.0), (-122.4, 37.8), (179.9, -84.0), (12.5, 60.1)] {
        let [x, y] = s.project(lon, lat);
        let [lon2, lat2] = s.unproject(x, y);
        assert!(
            (lon - lon2).abs() < 1e-12 && (lat - lat2).abs() < 1e-9,
            "{lon} {lat} -> {lon2} {lat2}"
        );
    }
}

#[test]
fn a_slice_reads_back_from_its_bytes() {
    let features = source(7);
    let options = options();
    let whole = whole(&features, &options);
    let mut budget = Budget::job();
    let key = TileKey::new(3, 6, 2);
    let t = tile(&whole, key, &options, &mut budget).unwrap();
    let slice = t.slice.unwrap();
    let bytes = slice.encode().unwrap();
    assert_eq!(bytes.len() as u64, slice.encoded_len());
    let back = Slice::decode(&bytes, &mut budget).unwrap();
    assert_eq!(back, slice);
    // A child cut from the bytes is the child cut from the slice.
    let child = key.children().unwrap()[1];
    assert_eq!(
        tile(&back, child, &options, &mut budget).unwrap(),
        tile(&slice, child, &options, &mut budget).unwrap()
    );
    let generalized = whole.generalized(1e-3, &mut budget).unwrap();
    assert_eq!(
        Slice::decode(&generalized.encode().unwrap(), &mut budget).unwrap(),
        generalized
    );
}

#[test]
fn a_slice_refuses_bad_bytes_without_panicking() {
    let features = source(8);
    let options = options();
    let whole = whole(&features, &options);
    let mut budget = Budget::job();
    let slice = tile(&whole, TileKey::new(2, 3, 1), &options, &mut budget)
        .unwrap()
        .slice
        .unwrap();
    let bytes = slice.encode().unwrap();
    let refuse = |b: &[u8]| Slice::decode(b, &mut Budget::job()).err();
    // Short at every length in its header and here and there after it.
    for len in (0..80).chain((80..bytes.len()).step_by(997)) {
        assert!(refuse(&bytes[..len]).is_some(), "length {len}");
    }
    let mut longer = bytes.clone();
    longer.push(0);
    assert!(refuse(&longer).is_some());
    // The magic, the major version, a scheme, a count past its limit.
    for (at, value) in [(0usize, 0u8), (4, 9), (8, 7), (62, 0xFF), (63, 0xFF)] {
        let mut b = bytes.clone();
        b[at] = value;
        assert!(refuse(&b).is_some(), "byte {at}");
    }
    // A position that isn't finite.
    let mut b = bytes.clone();
    let at = b.len() - 48;
    b[at..at + 8].copy_from_slice(&f64::NAN.to_le_bytes());
    assert_eq!(refuse(&b), Some(Refusal("a slice that isn't well formed")));
    // Seeded mutations, one to six at a time: a byte, a number set to an
    // edge value (NaN, infinities, huge, tiny, negative), a count or offset
    // set to an edge value, the bytes cut short. Refused or read, never a
    // panic, and what is read is a slice the tiler can cut two levels down.
    let parent = TileKey::new(2, 3, 1);
    let numbers = [
        f64::NAN,
        f64::INFINITY,
        -f64::INFINITY,
        -1.0,
        0.0,
        1e300,
        -1e300,
        1e16,
        5e-324,
        1e9,
    ];
    let counts = [0u32, 1, 2, 3, 0x7FFF_FFFF, u32::MAX];
    let mut rng = Rng(1234);
    let mut read = 0;
    for iteration in 0..10_000 {
        let mut b = bytes.clone();
        for _ in 0..1 + rng.next() % 6 {
            let at = |rng: &mut Rng, width: usize| (rng.next() as usize) % (b.len() - width + 1);
            match rng.next() % 4 {
                0 if !b.is_empty() => {
                    let i = at(&mut rng, 1);
                    b[i] = rng.next() as u8;
                }
                1 if b.len() >= 8 => {
                    let i = at(&mut rng, 8);
                    let v = numbers[(rng.next() % numbers.len() as u64) as usize];
                    b[i..i + 8].copy_from_slice(&v.to_le_bytes());
                }
                2 if b.len() >= 4 => {
                    let i = at(&mut rng, 4);
                    let v = counts[(rng.next() % counts.len() as u64) as usize];
                    b[i..i + 4].copy_from_slice(&v.to_le_bytes());
                }
                _ => {
                    let len = (rng.next() as usize) % (b.len() + 1);
                    b.truncate(len);
                }
            }
        }
        let cut = std::panic::catch_unwind(|| {
            let Ok(s) = Slice::decode(&b, &mut Budget::job()) else {
                return false;
            };
            for child in parent.children().unwrap() {
                let _ = tile(&s, child, &options, &mut Budget::job());
                for grandchild in child.children().unwrap() {
                    let _ = tile(&s, grandchild, &options, &mut Budget::job());
                }
            }
            true
        });
        match cut {
            Ok(was_read) => read += usize::from(was_read),
            Err(_) => panic!("mutation {iteration} panicked"),
        }
    }
    // Some mutations leave a slice that reads (a key, a height, a number
    // the checks allow), so the cutting is exercised too.
    assert!(read > 100, "only {read} of 10,000 mutated slices read");
    // A budget too small for what the bytes state.
    assert!(Slice::decode(&bytes, &mut Budget::new(1024)).is_err());
}

#[test]
fn a_tile_refuses_a_slice_that_does_not_hold_it() {
    let features = source(10);
    let options = options();
    let whole = whole(&features, &options);
    let mut budget = Budget::job();
    let slice = tile(&whole, TileKey::new(2, 3, 1), &options, &mut budget)
        .unwrap()
        .slice
        .unwrap();
    let elsewhere = TileKey::new(3, 0, 0);
    assert_eq!(
        tile(&slice, elsewhere, &options, &mut budget).err(),
        Some(Refusal("a slice that doesn't hold the tile"))
    );
    let mut mercator = options;
    mercator.scheme = Scheme::WebMercator;
    assert!(tile(&slice, TileKey::new(3, 6, 2), &mercator, &mut budget).is_err());
}

#[test]
fn the_index_cuts_at_the_first_level_its_bound_holds() {
    let features = source(11);
    let options = options();
    let mut budget = Budget::job();
    let index = Index::build(&features, &options, &mut budget).unwrap();
    for (_, s) in &index.tiles {
        assert!(s.encoded_len() <= options.index_slice_bytes);
    }
    // One level up, a tile's slice was past the bound.
    let whole = whole(&features, &options);
    let above = index.coarse_level - 1;
    let size = options.scheme;
    let any_past = (0..size.columns(above).unwrap() as u32)
        .flat_map(|x| (0..size.rows(above).unwrap() as u32).map(move |y| TileKey::new(above, x, y)))
        .filter_map(|k| tile(&whole, k, &options, &mut Budget::job()).ok())
        .filter_map(|t| t.slice)
        .any(|s| s.encoded_len() > options.index_slice_bytes);
    assert!(any_past);
    // Each slice reads back from its bytes.
    for (_, s) in &index.tiles {
        assert_eq!(
            &Slice::decode(&s.encode().unwrap(), &mut Budget::job()).unwrap(),
            s
        );
    }
}

/// Short lines in a 0.5° × 0.5° box: a city's streets, `positions` in all,
/// ten to a line.
fn city(positions: usize, seed: u64) -> Features {
    let mut rng = Rng(seed);
    let mut f = Features::new();
    for k in 0..positions / 10 {
        let x = rng.range(10.0, 10.5);
        let y = rng.range(45.0, 45.5);
        let line: Vec<[f64; 3]> = (0..10)
            .map(|i| [x + f64::from(i) * 1e-4, y + rng.range(0.0, 1e-4), 0.0])
            .collect();
        f.push_lines(k as u64, &[&line]).unwrap();
    }
    f
}

/// What an index build charged its budget, MiB.
fn charged_mib(budget: &Budget) -> u64 {
    (Budget::job().left() - budget.left()) >> 20
}

#[test]
fn a_city_sized_source_builds_under_a_jobs_budget() {
    // Each cut is charged what it keeps, and a slice is released once its
    // children are cut. Charging each cut its parent's whole count, from
    // one budget, refused 600,000 positions here.
    let options = Options::new(Scheme::Geographic);
    for (positions, at_most_mib) in [(600_000, 160), (1_500_000, 400)] {
        let features = city(positions, 3);
        let source_mib = (features.positions.len() as u64 * 48) >> 20;
        let mut budget = Budget::job();
        let index = Index::build(&features, &options, &mut budget)
            .unwrap_or_else(|e| panic!("{positions} positions: {e}"));
        let charged = charged_mib(&budget);
        eprintln!(
            "{positions} positions ({source_mib} MiB as a slice): coarse level {}, {} tiles, {charged} MiB charged",
            index.coarse_level,
            index.tiles.len()
        );
        // The whole source's slice, two levels' slices and some scratch.
        assert!(charged <= at_most_mib, "{positions}: {charged} MiB");
        for (key, s) in &index.tiles {
            assert!(s.encoded_len() <= options.index_slice_bytes, "{key:?}");
        }
        // The coarse level's tiles read back through the index, and the
        // levels above it too.
        let (key, _) = &index.tiles[0];
        let t = index.tile(*key, &options, &mut Budget::job()).unwrap();
        assert!(!t.content.is_empty());
        let above = key.ancestor(index.coarse_level - 1).unwrap();
        let t = index.tile(above, &options, &mut Budget::job()).unwrap();
        assert!(!t.leaf && !t.content.is_empty());
    }
}

#[test]
fn a_world_polygon_beside_a_dense_cluster_builds() {
    // A polygon that covers nearly the world, and 600,000 positions of
    // short lines in a 4° × 4° box, which drives the coarse level down.
    // Every coarse tile holds the polygon: the coarse level is the same
    // across the source, so its tiles are 2 × 4^level (CS-1683's).
    let options = Options::new(Scheme::Geographic);
    let mut rng = Rng(5);
    let mut features = Features::new();
    for k in 0..60_000u64 {
        let x = rng.range(10.0, 14.0);
        let y = rng.range(44.0, 48.0);
        let line: Vec<[f64; 3]> = (0..10)
            .map(|i| [x + f64::from(i) * 1e-4, y + rng.range(0.0, 1e-4), 0.0])
            .collect();
        features.push_lines(k, &[&line]).unwrap();
    }
    let world = square([-179.0, -89.0], [179.0, 89.0]);
    features.push_polygons(99_999, &[&[&world]]).unwrap();
    let mut budget = Budget::job();
    let index = Index::build(&features, &options, &mut budget).unwrap();
    eprintln!(
        "world and cluster: coarse level {}, {} tiles, {} MiB charged",
        index.coarse_level,
        index.tiles.len(),
        charged_mib(&budget)
    );
    assert!(index.coarse_level > 0);
    assert_eq!(index.tiles.len(), 2 << (2 * index.coarse_level));
    // A coarse tile far from the cluster is the polygon alone, clipped to
    // the tile's buffered box: the box itself.
    let key = TileKey::new(index.coarse_level, 1, 1);
    let t = index.tile(key, &options, &mut Budget::job()).unwrap();
    assert_eq!(t.content.keys, vec![99_999]);
    let r = options.buffered(key).unwrap();
    for p in t.content.part(0) {
        assert!(
            (p[0] == r.min_x || p[0] == r.max_x) && (p[1] == r.min_y || p[1] == r.max_y),
            "{p:?}"
        );
    }
}

#[test]
fn an_index_refuses_levels_above_it_past_the_slice_limit() {
    // Points aren't thinned, so the levels above the coarse level hold
    // every one: 1.5 million points is past MAX_SLICE_BYTES (64 MiB).
    let mut rng = Rng(12);
    let points: Vec<[f64; 3]> = (0..1_500_000)
        .map(|_| [rng.range(-170.0, 170.0), rng.range(-80.0, 80.0), 0.0])
        .collect();
    let mut features = Features::new();
    features.push_points(1, &points).unwrap();
    let options = Options::new(Scheme::Geographic);
    assert_eq!(
        Index::build(&features, &options, &mut Budget::job()).err(),
        Some(Refusal(
            "the levels above the coarse level hold past MAX_SLICE_BYTES (points aren't thinned)"
        ))
    );
    // And a slice that large isn't written: decode would refuse it.
    let whole = whole(&features, &options);
    assert!(whole.encoded_len() > cesium_tiler::MAX_SLICE_BYTES);
    assert_eq!(
        whole.encode().err(),
        Some(Refusal("a slice past MAX_SLICE_BYTES"))
    );
}

#[test]
fn duplicate_positions_and_holes_touching_their_outer_ring() {
    // Repeated positions in lines and rings, holes that touch their outer
    // ring at a position and along an edge, at several sizes and across
    // tile edges: every tile is still what cutting the whole source gives.
    let mut f = Features::new();
    let mut key = 0;
    for (i, s) in [0.05, 0.4, 3.0, 20.0].into_iter().enumerate() {
        let o = [-s / 3.0 + i as f64, -s / 4.0];
        let at = |x: f64, y: f64| [o[0] + x * s, o[1] + y * s, 0.0];
        key += 1;
        let line = [
            at(0.0, 0.0),
            at(0.0, 0.0),
            at(0.3, 0.1),
            at(0.3, 0.1),
            at(0.3, 0.1),
            at(0.7, 0.6),
            at(1.0, 0.2),
            at(1.0, 0.2),
        ];
        f.push_lines(key, &[&line]).unwrap();
        key += 1;
        let outer = [
            at(0.0, 0.0),
            at(1.0, 0.0),
            at(1.0, 0.0),
            at(1.0, 1.0),
            at(0.0, 1.0),
            at(0.0, 1.0),
            at(0.0, 0.0),
        ];
        // A hole with a corner on the outer ring's west edge, and one
        // that runs along its south edge.
        let corner = [
            at(0.0, 0.5),
            at(0.3, 0.3),
            at(0.3, 0.7),
            at(0.3, 0.7),
            at(0.0, 0.5),
        ];
        let along = [
            at(0.5, 0.0),
            at(0.8, 0.0),
            at(0.8, 0.3),
            at(0.5, 0.3),
            at(0.5, 0.0),
        ];
        f.push_polygons(key, &[&[&outer, &corner, &along]]).unwrap();
    }
    let options = options();
    let (_, tiles) = tree(&f, &options);
    let reference = Reference::new(&f, &options);
    let mut compared = 0;
    for (key, t) in &tiles {
        let expected = reference.content(*key, tolerance_of(t, &options), &options);
        assert_eq!(t.content, expected, "tile {key:?}");
        compared += usize::from(!t.content.is_empty());
    }
    assert!(compared > 20, "only {compared} tiles held anything");
}

#[test]
fn options_and_features_out_of_range_are_refused_by_name() {
    let features = source(13);
    let mut budget = Budget::job();
    let mut thin = options();
    thin.buffer = thin.tolerance * 1.5;
    let mut large = options();
    large.index_slice_bytes = cesium_tiler::MAX_SLICE_BYTES + 1;
    for o in [thin, large] {
        let refusal = Index::build(&features, &o, &mut budget).err().unwrap();
        assert!(
            refusal.0.starts_with("tiling options out of range"),
            "{refusal}"
        );
    }
    // Features built by hand, with offsets that don't hold.
    let options = options();
    let refuse = |f: &Features| Slice::whole(Scheme::Geographic, f, &mut Budget::job()).err();
    let mut f = features.clone();
    f.part_positions[3] = u32::MAX;
    assert_eq!(
        refuse(&f),
        Some(Refusal(
            "features whose offsets don't run from 0 to the end without repeating or going back"
        ))
    );
    let mut f = features.clone();
    f.feature_parts.pop();
    assert_eq!(
        refuse(&f),
        Some(Refusal("features whose columns' lengths disagree"))
    );
    let mut f = features.clone();
    f.kinds[0] = Kind::Points;
    assert_eq!(
        refuse(&f),
        Some(Refusal("a part whose kind doesn't fit its feature's"))
    );
    let mut f = features.clone();
    let last = f.positions.len() - 1;
    f.positions[last][0] = f64::NAN;
    assert_eq!(refuse(&f), Some(Refusal("a position that isn't finite")));
    // Overzoom checks its ancestor's content the same way.
    let mut f = features.clone();
    let end = *f.part_positions.last().unwrap();
    f.part_positions.push(end + 1);
    f.part_kinds.push(PartKind::Points);
    let key = TileKey::new(3, 2, 2);
    let child = key.children().unwrap()[0];
    assert!(overzoom(&f, key, 1.0, child, 2, &options, &mut Budget::job()).is_err());
}

#[test]
fn keys_past_the_deepest_level_are_refused() {
    use cesium_tiler::MAX_LEVEL;
    let s = Scheme::Geographic;
    let deepest = TileKey::new(MAX_LEVEL, (2 << MAX_LEVEL) - 1, (1 << MAX_LEVEL) - 1);
    assert!(s.has(deepest));
    assert!(s.bounds(deepest).is_some());
    assert_eq!(deepest.children(), None);
    assert_eq!(TileKey::new(5, u32::MAX, 0).children(), None);
    assert_eq!(s.node(deepest).unwrap().children, Vec::new());
    for level in [MAX_LEVEL + 1, 64, u32::MAX] {
        assert_eq!(s.columns(level), None);
        assert_eq!(s.rows(level), None);
        assert_eq!(s.tile_size(level), None);
        assert_eq!(s.bounds(TileKey::new(level, 0, 0)), None);
        assert_eq!(s.region(TileKey::new(level, 0, 0)), None);
        assert_eq!(options().tolerance_at(level), None);
    }
    assert_eq!(s.bounds(TileKey::new(2, 8, 0)), None);
}
