//! Features in plain columns: what a reader hands the tiler, and what a
//! tile's content is. Positions are in a scheme's plane (`scheme.rs`), with
//! a height in meters; the tiler never reprojects.

use cesium_decoded_tile::{MAX_ACCESSOR_COUNT, MAX_FEATURES, Refusal};

/// What a feature is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum Kind {
    /// One or more points, in one part.
    Points = 1,
    /// One or more lines, a part each.
    Lines = 2,
    /// One or more polygons: each an outer ring, then its holes.
    Polygons = 3,
}

/// What one part of a feature is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum PartKind {
    /// A feature's points.
    Points = 1,
    /// A line.
    Line = 2,
    /// A polygon's outer ring: closed, its first position repeated last.
    Outer = 3,
    /// A hole in the outer ring before it: closed the same way.
    Hole = 4,
}

impl Kind {
    pub fn from_u8(value: u8) -> Option<Kind> {
        match value {
            1 => Some(Kind::Points),
            2 => Some(Kind::Lines),
            3 => Some(Kind::Polygons),
            _ => None,
        }
    }
}

impl PartKind {
    pub fn from_u8(value: u8) -> Option<PartKind> {
        match value {
            1 => Some(PartKind::Points),
            2 => Some(PartKind::Line),
            3 => Some(PartKind::Outer),
            4 => Some(PartKind::Hole),
            _ => None,
        }
    }

    /// Whether it is a ring.
    pub fn is_ring(self) -> bool {
        matches!(self, PartKind::Outer | PartKind::Hole)
    }
}

/// Features in plain columns. A feature has a key, a kind and parts; a
/// part has a kind and positions. A feature's key is the reader's for it
/// (its own ID, or its row in the source): the tiler keeps it in every tile
/// and at every level, so a pick, an edit or a style state names the same
/// feature everywhere (CS-815).
#[derive(Clone, Debug, PartialEq)]
pub struct Features {
    /// Per feature: its key.
    pub keys: Vec<u64>,
    /// Per feature: its kind.
    pub kinds: Vec<Kind>,
    /// Per feature, and one more: where its parts start in `part_kinds`.
    pub feature_parts: Vec<u32>,
    /// Per part: its kind.
    pub part_kinds: Vec<PartKind>,
    /// Per part, and one more: where its positions start in `positions`.
    pub part_positions: Vec<u32>,
    /// Plane x, plane y, height in meters.
    pub positions: Vec<[f64; 3]>,
}

impl Default for Features {
    fn default() -> Self {
        Features::new()
    }
}

const NOT_FINITE: Refusal = Refusal("a position that isn't finite");

fn finite(points: &[[f64; 3]]) -> Result<(), Refusal> {
    if points.iter().flatten().all(|c| c.is_finite()) {
        Ok(())
    } else {
        Err(NOT_FINITE)
    }
}

impl Features {
    /// No features.
    pub fn new() -> Features {
        Features {
            keys: Vec::new(),
            kinds: Vec::new(),
            feature_parts: vec![0],
            part_kinds: Vec::new(),
            part_positions: vec![0],
            positions: Vec::new(),
        }
    }

    /// How many features.
    pub fn len(&self) -> usize {
        self.keys.len()
    }

    pub fn is_empty(&self) -> bool {
        self.keys.is_empty()
    }

    /// Feature `feature`'s parts, as indices into `part_kinds`.
    pub fn parts(&self, feature: usize) -> std::ops::Range<usize> {
        self.feature_parts[feature] as usize..self.feature_parts[feature + 1] as usize
    }

    /// Part `part`'s positions.
    pub fn part(&self, part: usize) -> &[[f64; 3]] {
        &self.positions[self.part_positions[part] as usize..self.part_positions[part + 1] as usize]
    }

    fn room(&self, parts: usize, positions: usize) -> Result<(), Refusal> {
        if self.keys.len() as u64 >= MAX_FEATURES
            || (self.part_kinds.len() + parts) as u64 > MAX_FEATURES
        {
            return Err(Refusal("features or parts past MAX_FEATURES"));
        }
        if (self.positions.len() + positions) as u64 > MAX_ACCESSOR_COUNT {
            return Err(Refusal("positions past MAX_ACCESSOR_COUNT"));
        }
        Ok(())
    }

    /// Checks features built by hand, since every column is public: the
    /// columns' lengths agree; the counts are within `MAX_FEATURES` and
    /// `MAX_ACCESSOR_COUNT`; the offsets start at 0, never repeat or go
    /// back, and end at the column they index; each part's kind fits its
    /// feature's (a hole only after an outer ring); a line or ring has two
    /// positions or more, and a ring closes; every position is finite.
    /// Refused by name, never a panic.
    pub fn check(&self) -> Result<(), Refusal> {
        let (fc, pc, vc) = (self.keys.len(), self.part_kinds.len(), self.positions.len());
        if self.kinds.len() != fc
            || self.feature_parts.len() != fc + 1
            || self.part_positions.len() != pc + 1
        {
            return Err(Refusal("features whose columns' lengths disagree"));
        }
        if fc as u64 > MAX_FEATURES || pc as u64 > MAX_FEATURES {
            return Err(Refusal("features or parts past MAX_FEATURES"));
        }
        if vc as u64 > MAX_ACCESSOR_COUNT {
            return Err(Refusal("positions past MAX_ACCESSOR_COUNT"));
        }
        let monotone = |offsets: &[u32], last: usize| {
            offsets.first() == Some(&0)
                && offsets.last().map(|&o| o as usize) == Some(last)
                && offsets.windows(2).all(|w| w[0] < w[1])
        };
        if !monotone(&self.feature_parts, pc) || !monotone(&self.part_positions, vc) {
            return Err(Refusal(
                "features whose offsets don't run from 0 to the end without repeating or going back",
            ));
        }
        for feature in 0..fc {
            for (j, part) in self.parts(feature).enumerate() {
                let fits = match (self.kinds[feature], self.part_kinds[part]) {
                    (Kind::Points, PartKind::Points)
                    | (Kind::Lines, PartKind::Line)
                    | (Kind::Polygons, PartKind::Outer) => true,
                    (Kind::Polygons, PartKind::Hole) => j > 0,
                    _ => false,
                };
                if !fits {
                    return Err(Refusal("a part whose kind doesn't fit its feature's"));
                }
            }
        }
        for part in 0..pc {
            let kind = self.part_kinds[part];
            let points = self.part(part);
            if kind != PartKind::Points && points.len() < 2 {
                return Err(Refusal("a line or ring with fewer than two positions"));
            }
            if kind.is_ring() && points[0] != points[points.len() - 1] {
                return Err(Refusal("a ring that doesn't close"));
            }
        }
        finite(&self.positions)
    }

    pub(crate) fn push_part(&mut self, kind: PartKind, points: &[[f64; 3]]) {
        self.part_kinds.push(kind);
        self.positions.extend_from_slice(points);
        self.part_positions.push(self.positions.len() as u32);
    }

    pub(crate) fn end_feature(&mut self, key: u64, kind: Kind) {
        self.keys.push(key);
        self.kinds.push(kind);
        self.feature_parts.push(self.part_kinds.len() as u32);
    }

    /// Adds a feature of one or more points.
    pub fn push_points(&mut self, key: u64, points: &[[f64; 3]]) -> Result<(), Refusal> {
        if points.is_empty() {
            return Err(Refusal("a points feature with no points"));
        }
        finite(points)?;
        self.room(1, points.len())?;
        self.push_part(PartKind::Points, points);
        self.end_feature(key, Kind::Points);
        Ok(())
    }

    /// Adds a feature of one or more lines, each of two positions or more.
    pub fn push_lines(&mut self, key: u64, lines: &[&[[f64; 3]]]) -> Result<(), Refusal> {
        if lines.is_empty() {
            return Err(Refusal("a lines feature with no lines"));
        }
        let mut count = 0;
        for line in lines {
            if line.len() < 2 {
                return Err(Refusal("a line with fewer than two positions"));
            }
            finite(line)?;
            count += line.len();
        }
        self.room(lines.len(), count)?;
        for line in lines {
            self.push_part(PartKind::Line, line);
        }
        self.end_feature(key, Kind::Lines);
        Ok(())
    }

    /// Adds a feature of one or more polygons, each an outer ring and its
    /// holes. A ring is closed (its first position repeated last) and has
    /// four positions or more.
    pub fn push_polygons(&mut self, key: u64, polygons: &[&[&[[f64; 3]]]]) -> Result<(), Refusal> {
        if polygons.is_empty() || polygons.iter().any(|p| p.is_empty()) {
            return Err(Refusal("a polygon with no rings"));
        }
        let mut parts = 0;
        let mut count = 0;
        for ring in polygons.iter().flat_map(|p| p.iter()) {
            if ring.len() < 4 {
                return Err(Refusal("a ring with fewer than four positions"));
            }
            finite(ring)?;
            if ring[0] != ring[ring.len() - 1] {
                return Err(Refusal("a ring that doesn't close"));
            }
            parts += 1;
            count += ring.len();
        }
        self.room(parts, count)?;
        for polygon in polygons {
            for (i, ring) in polygon.iter().enumerate() {
                let kind = if i == 0 {
                    PartKind::Outer
                } else {
                    PartKind::Hole
                };
                self.push_part(kind, ring);
            }
        }
        self.end_feature(key, Kind::Polygons);
        Ok(())
    }
}
