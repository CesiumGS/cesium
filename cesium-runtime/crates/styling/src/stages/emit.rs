//! `emit`: completes the drawable records (the catalog's section 1.7). It
//! reads the items `generate` or `aggregate` made, the attribute columns
//! `evaluate` wrote (by each item's feature row), collision's results and
//! the terrain samples (by item), and writes one record per item, in the
//! same slot: orientation, size in its unit, color, opacity and whether it
//! is visible.
//!
//! Every item keeps its record: one that isn't shown, or that collision
//! hides, has its `visible` bit clear, so slots stay aligned with
//! collision's candidates and the viewer's cull compacts the rest.

use super::{StageError, refuse};
use crate::formats::{
    Attribute, AttributeColumn, AttributeValue, F16_NONE, SizeUnit, f16_bits, from_unorm8, unorm8,
};
use crate::inputs::{SetFrame, narrow, widen};
use crate::records::{
    Billboard, Decal, Fill, Orientation, Picture, ShapeBuffer, ShapeKind, rgba8, unorm16,
};
use crate::terrain::TerrainSample;

/// Where an anchor goes in height.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HeightReference {
    /// Where the item is.
    Absolute,
    /// On the terrain under it, moved along the set's `up` by the sample's
    /// height delta, when the sample is valid.
    ClampToTerrain,
}

/// How billboards look, besides what the attribute columns say.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BillboardStyle {
    pub mode: Orientation,
    /// `Screen`: a rotation in radians, counterclockwise, in angle 0.
    /// `Ground`: a heading in radians added to the item's, in angle 0.
    /// `Fixed`: heading (added to the item's), pitch and roll in radians.
    /// `Upright` reads none.
    pub angles: [f64; 3],
    /// Over the picture's box, from its left and bottom edges, each in [0, 1].
    pub pivot: [f64; 2],
    pub picture: Picture,
    pub height: HeightReference,
}

/// How decals look, besides what the attribute columns say.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DecalStyle {
    /// Along the heading, across it and along `up`, in meters.
    pub half_extents: [f64; 3],
    /// Radians, added to the item's heading.
    pub heading: f64,
    /// `Some(index)` fills with that pattern; `None` with the `color`
    /// attribute (opaque white where there is none).
    pub pattern: Option<u32>,
    pub order: u16,
    pub height: HeightReference,
}

/// The records `emit` writes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Style {
    Billboard(BillboardStyle),
    Decal(DecalStyle),
}

/// Collision's result for one item, as `emit` reads it: one word, bit 0 set
/// when shown, bits 8–15 the chosen candidate, bits 16–23 the fade's opacity
/// (`unorm8`). CS-1328 specifies collision and may add to the word as a
/// minor version.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CollisionResult {
    pub shown: bool,
    pub candidate: u8,
    pub opacity: u8,
}

impl CollisionResult {
    pub fn to_word(self) -> u32 {
        self.shown as u32 | (self.candidate as u32) << 8 | (self.opacity as u32) << 16
    }
    pub fn from_word(w: u32) -> CollisionResult {
        CollisionResult {
            shown: w & 1 != 0,
            candidate: (w >> 8) as u8,
            opacity: (w >> 16) as u8,
        }
    }
}

/// What `emit` reads.
#[derive(Clone, Copy, Debug)]
pub struct EmitInputs<'a> {
    pub items: &'a ShapeBuffer,
    /// `evaluate`'s columns, by feature row, all of one length.
    pub attributes: &'a [AttributeColumn],
    /// One per item, or `None` when collision didn't run: all shown, opaque.
    pub collision: Option<&'a [u32]>,
    /// One per item, by slot, made from these items (`terrain::sample_items`),
    /// or `None` when there is no terrain.
    pub terrain: Option<&'a [TerrainSample]>,
    pub frame: &'a SetFrame,
}

/// The records `style` makes of `inputs.items`, one per item, in the same
/// slots, with the items' capacity, count and `dropped`. A feature row past
/// the attribute columns reads their last row, as a kernel's clamped read
/// does. Refused, naming it: a style of the other kind than the items,
/// attribute columns of different lengths or two of one attribute,
/// collision results fewer than the items, and terrain samples other than
/// one per item (samples are made from the items they're read with, by
/// slot: the catalog's section 4).
pub fn emit(style: &Style, inputs: &EmitInputs) -> Result<ShapeBuffer, StageError> {
    let items = inputs.items;
    let kind = match style {
        Style::Billboard(_) => ShapeKind::Billboard,
        Style::Decal(_) => ShapeKind::Decal,
    };
    if items.kind != kind {
        return refuse(format!(
            "a {} style doesn't emit {} items",
            kind.name(),
            items.kind.name()
        ));
    }
    let mut columns = Columns::default();
    let mut rows = None;
    for column in inputs.attributes {
        if rows.is_some_and(|r| r != column.rows) {
            return refuse(format!(
                "the attribute columns have {} and {} rows",
                rows.unwrap_or(0),
                column.rows
            ));
        }
        rows = Some(column.rows);
        let slot = match column.attribute {
            Attribute::Show => &mut columns.show,
            Attribute::Color => &mut columns.color,
            Attribute::Opacity => &mut columns.opacity,
            Attribute::Size => &mut columns.size,
            Attribute::Offset => &mut columns.offset,
            Attribute::Ramp => continue,
        };
        if slot.replace(column).is_some() {
            return refuse(format!("two {} columns", column.attribute.name()));
        }
    }
    let count = items.count as usize;
    if let Some(len) = inputs.collision.map(|c| c.len())
        && len < count
    {
        return refuse(format!("{len} collision results for {count} items"));
    }
    if let Some(len) = inputs.terrain.map(|t| t.len())
        && len != count
    {
        return refuse(format!(
            "{len} terrain samples for {count} items: samples are made from the items they're read with"
        ));
    }
    let mut out = ShapeBuffer::new(kind, items.capacity).map_err(StageError)?;
    out.count = items.count;
    out.dropped = items.dropped;
    let stride = out.stride as usize;
    for i in 0..count {
        let item = items.record(i);
        let collision = match inputs.collision {
            Some(c) => CollisionResult::from_word(c[i]),
            None => CollisionResult {
                shown: true,
                candidate: 0,
                opacity: 255,
            },
        };
        let terrain = inputs.terrain.map_or(TerrainSample::NONE, |t| t[i]);
        let words: Vec<u32> = match style {
            Style::Billboard(s) => {
                let b = Billboard::from_words(item).map_err(StageError)?;
                billboard_invocation(s, &b, &columns, collision, terrain, inputs.frame)
                    .to_words()
                    .to_vec()
            }
            Style::Decal(s) => {
                let d = Decal::from_words(item).map_err(StageError)?;
                decal_invocation(s, &d, &columns, collision, terrain, inputs.frame)
                    .to_words()
                    .to_vec()
            }
        };
        out.records[i * stride..i * stride + words.len()].copy_from_slice(&words);
    }
    Ok(out)
}

/// The attribute columns `emit` reads, by attribute.
#[derive(Clone, Copy, Debug, Default)]
struct Columns<'a> {
    show: Option<&'a AttributeColumn>,
    color: Option<&'a AttributeColumn>,
    opacity: Option<&'a AttributeColumn>,
    size: Option<&'a AttributeColumn>,
    offset: Option<&'a AttributeColumn>,
}

// invocation: begin
/// One feature row's attributes, each its default where its column is
/// absent: shown, opaque white, opacity 1, no size (the viewer's default, in
/// pixels), no offset.
struct Row {
    show: bool,
    color: [u8; 4],
    opacity: f64,
    size: u16,
    unit: SizeUnit,
    offset: [f64; 3],
}

/// Row `row` of `columns`, clamped to their last row.
fn read_row(columns: &Columns, row: u32) -> Row {
    let mut out = Row {
        show: true,
        color: [255; 4],
        opacity: 1.0,
        size: F16_NONE,
        unit: SizeUnit::Pixels,
        offset: [0.0; 3],
    };
    let at = |c: &AttributeColumn| (row as usize).min(c.rows.max(1) - 1);
    if let Some(c) = columns.show
        && c.rows > 0
        && let AttributeValue::Show(Some(v)) = c.read(at(c))
    {
        out.show = v;
    }
    if let Some(c) = columns.color
        && c.rows > 0
        && let AttributeValue::Color(Some(v)) = c.read(at(c))
    {
        out.color = rgba8(v);
    }
    if let Some(c) = columns.opacity
        && c.rows > 0
        && let AttributeValue::Opacity(Some(v)) = c.read(at(c))
    {
        out.opacity = v;
    }
    if let Some(c) = columns.size
        && c.rows > 0
    {
        let i = at(c);
        out.size = u16::from_le_bytes([c.bytes[i * 2], c.bytes[i * 2 + 1]]);
        if let Some(u) = c.unit {
            out.unit = u;
        }
    }
    if let Some(c) = columns.offset
        && c.rows > 0
        && let AttributeValue::Offset(Some(v)) = c.read(at(c))
    {
        out.offset = v;
    }
    out
}

/// The anchor after terrain and the offset, from the item's.
fn place(
    anchor: [f32; 3],
    offset: [f64; 3],
    height: HeightReference,
    terrain: TerrainSample,
    frame: &SetFrame,
) -> [f32; 3] {
    let mut p = widen(anchor);
    if height == HeightReference::ClampToTerrain && terrain.valid {
        p = frame.offset(p, [0.0, 0.0, terrain.height_delta as f64]);
    }
    narrow(frame.offset(p, offset))
}

fn billboard_invocation(
    style: &BillboardStyle,
    item: &Billboard,
    columns: &Columns,
    collision: CollisionResult,
    terrain: TerrainSample,
    frame: &SetFrame,
) -> Billboard {
    let row = read_row(columns, item.row);
    let heading = item.angles[0] as f64;
    let angles = match style.mode {
        Orientation::Screen => [style.angles[0], 0.0, 0.0],
        Orientation::Upright => [0.0; 3],
        Orientation::Ground => [
            heading + style.angles[0],
            terrain.slope_east as f64,
            terrain.slope_north as f64,
        ],
        Orientation::Fixed => [heading + style.angles[0], style.angles[1], style.angles[2]],
    };
    Billboard {
        anchor: place(item.anchor, row.offset, style.height, terrain, frame),
        set: item.set,
        row: item.row,
        size: row.size,
        unit: row.unit,
        mode: style.mode.code(),
        angles: [angles[0] as f32, angles[1] as f32, angles[2] as f32],
        pivot: [unorm16(style.pivot[0]), unorm16(style.pivot[1])],
        color: row.color,
        picture: style.picture,
        opacity: unorm8(row.opacity * from_unorm8(collision.opacity)),
        visible: row.show && collision.shown,
        candidate: collision.candidate,
    }
}

fn decal_invocation(
    style: &DecalStyle,
    item: &Decal,
    columns: &Columns,
    collision: CollisionResult,
    terrain: TerrainSample,
    frame: &SetFrame,
) -> Decal {
    let row = read_row(columns, item.row);
    let e = style.half_extents;
    Decal {
        center: place(item.center, row.offset, style.height, terrain, frame),
        set: item.set,
        row: item.row,
        half_extents: [e[0] as f32, e[1] as f32, e[2] as f32],
        heading: (item.heading as f64 + style.heading) as f32,
        fill: match style.pattern {
            Some(p) => Fill::Pattern(p),
            None => Fill::Color(row.color),
        },
        opacity: unorm8(row.opacity * from_unorm8(collision.opacity)),
        visible: row.show && collision.shown,
        order: style.order,
    }
}
// invocation: end

/// A size in its unit as a billboard's `float16`: what a style that sets a
/// size directly writes (the vectors' helper).
pub fn size_bits(size: Option<f64>) -> u16 {
    match size {
        Some(x) if !x.is_nan() => f16_bits(if x > 0.0 { x } else { 0.0 }),
        _ => F16_NONE,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn columns() -> Vec<AttributeColumn> {
        vec![
            AttributeColumn::write(
                Attribute::Show,
                None,
                &[
                    AttributeValue::Show(Some(true)),
                    AttributeValue::Show(Some(false)),
                ],
            )
            .unwrap(),
            AttributeColumn::write(
                Attribute::Color,
                None,
                &[
                    AttributeValue::Color(Some([1.0, 0.0, 0.0, 1.0])),
                    AttributeValue::Color(None),
                ],
            )
            .unwrap(),
            AttributeColumn::write(
                Attribute::Opacity,
                None,
                &[
                    AttributeValue::Opacity(Some(0.5)),
                    AttributeValue::Opacity(Some(1.0)),
                ],
            )
            .unwrap(),
            AttributeColumn::write(
                Attribute::Size,
                Some(SizeUnit::GroundMeters),
                &[AttributeValue::Size(Some(12.0)), AttributeValue::Size(None)],
            )
            .unwrap(),
            AttributeColumn::write(
                Attribute::Offset,
                None,
                &[
                    AttributeValue::Offset(Some([0.0, 0.0, 2.0])),
                    AttributeValue::Offset(None),
                ],
            )
            .unwrap(),
        ]
    }

    fn items() -> ShapeBuffer {
        let mut buf = ShapeBuffer::new(ShapeKind::Billboard, 3).unwrap();
        buf.push(&Billboard::item([1.0, 2.0, 3.0], 0, 0, 0.5).to_words());
        buf.push(&Billboard::item([4.0, 5.0, 6.0], 0, 9, 0.0).to_words());
        buf.dropped = 4;
        buf
    }

    #[test]
    fn completes_billboards_from_attributes_collision_and_terrain() {
        let style = Style::Billboard(BillboardStyle {
            mode: Orientation::Ground,
            angles: [0.25, 0.0, 0.0],
            pivot: [0.5, 0.0],
            picture: Picture::Image(3),
            height: HeightReference::ClampToTerrain,
        });
        let cols = columns();
        let items = items();
        let collision = [
            CollisionResult {
                shown: true,
                candidate: 2,
                opacity: 255,
            }
            .to_word(),
            CollisionResult {
                shown: true,
                candidate: 0,
                opacity: 0,
            }
            .to_word(),
        ];
        let terrain = [
            TerrainSample {
                height_delta: -3.0,
                slope_east: 0.5,
                slope_north: -0.25,
                valid: true,
            },
            TerrainSample::NONE,
        ];
        let out = emit(
            &style,
            &EmitInputs {
                items: &items,
                attributes: &cols,
                collision: Some(&collision),
                terrain: Some(&terrain),
                frame: &SetFrame::LOCAL,
            },
        )
        .unwrap();
        assert_eq!((out.count, out.dropped, out.capacity), (2, 4, 3));
        let a = Billboard::from_words(out.record(0)).unwrap();
        assert_eq!(a.anchor, [1.0, 2.0, 2.0]); // clamped down 3 m, then up 2 m
        assert_eq!((a.size, a.unit), (f16_bits(12.0), SizeUnit::GroundMeters));
        assert_eq!(a.angles, [0.75, 0.5, -0.25]);
        assert_eq!(a.pivot, [32768, 0]);
        assert_eq!(
            (a.color, a.opacity, a.visible, a.candidate),
            ([255, 0, 0, 255], 128, true, 2)
        );
        assert_eq!(a.picture, Picture::Image(3));
        // Row 9 reads the last row (1): hidden, no size, no offset, faded out.
        let b = Billboard::from_words(out.record(1)).unwrap();
        assert_eq!(b.anchor, [4.0, 5.0, 6.0]);
        assert_eq!((b.size, b.unit), (F16_NONE, SizeUnit::GroundMeters));
        assert_eq!((b.color, b.opacity, b.visible), ([255; 4], 0, false));
        assert_eq!(b.angles, [0.25, 0.0, 0.0]);
        assert_eq!(out.record(2), &[0; 13]);
    }

    #[test]
    fn completes_decals_with_defaults_where_nothing_is_given() {
        let mut items = ShapeBuffer::new(ShapeKind::Decal, 1).unwrap();
        items.push(&Decal::item([0.0, 0.0, 0.0], 1, 0, 1.0).to_words());
        let style = Style::Decal(DecalStyle {
            half_extents: [10.0, 4.0, 50.0],
            heading: 0.5,
            pattern: None,
            order: 7,
            height: HeightReference::Absolute,
        });
        let out = emit(
            &style,
            &EmitInputs {
                items: &items,
                attributes: &[],
                collision: None,
                terrain: None,
                frame: &SetFrame::LOCAL,
            },
        )
        .unwrap();
        let d = Decal::from_words(out.record(0)).unwrap();
        assert_eq!(
            d,
            Decal {
                center: [0.0; 3],
                set: 1,
                row: 0,
                half_extents: [10.0, 4.0, 50.0],
                heading: 1.5,
                fill: Fill::Color([255; 4]),
                opacity: 255,
                visible: true,
                order: 7,
            }
        );
    }

    #[test]
    fn refuses_what_does_not_fit() {
        let items = items();
        let decal = Style::Decal(DecalStyle {
            half_extents: [1.0; 3],
            heading: 0.0,
            pattern: Some(1),
            order: 0,
            height: HeightReference::Absolute,
        });
        let inputs = EmitInputs {
            items: &items,
            attributes: &[],
            collision: None,
            terrain: None,
            frame: &SetFrame::LOCAL,
        };
        let e = emit(&decal, &inputs).unwrap_err();
        assert!(
            e.0.contains("decal style doesn't emit billboard items"),
            "{e}"
        );
        let billboard = Style::Billboard(BillboardStyle {
            mode: Orientation::Screen,
            angles: [0.0; 3],
            pivot: [0.5; 2],
            picture: Picture::Image(0),
            height: HeightReference::Absolute,
        });
        let e = emit(
            &billboard,
            &EmitInputs {
                collision: Some(&[0]),
                ..inputs
            },
        )
        .unwrap_err();
        assert!(e.0.contains("1 collision results for 2 items"), "{e}");
        let mut cols = columns();
        cols.push(cols[0].clone());
        let e = emit(
            &billboard,
            &EmitInputs {
                attributes: &cols,
                ..inputs
            },
        )
        .unwrap_err();
        assert!(e.0.contains("two show columns"), "{e}");
        let e = emit(
            &billboard,
            &EmitInputs {
                terrain: Some(&[TerrainSample::NONE; 3]),
                ..inputs
            },
        )
        .unwrap_err();
        assert!(e.0.contains("3 terrain samples for 2 items"), "{e}");
    }
}
