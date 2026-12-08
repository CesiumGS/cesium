//! The text jobs as packets (CS-1326): bytes in, bytes out, so a viewer's
//! worker, a WebAssembly caller and a C caller run the same jobs on the same
//! plain data. The columns are the job's contract, by position, and the
//! packet's own version (`CRP1`) and the runtime's version pin them to the
//! caller's.
//!
//! `glyph-table` takes the font, and writes the table: `curve_offsets` (u32),
//! `curves` (f32), `advances` (f32), `bounds` (f32).
//!
//! `shape-labels` takes, in order: the font (u8), the text (u8), the text
//! offsets (u32), the anchors (f64, three per label), the feature keys
//! (u32), the sizes (f32), the largest sizes (f32), the placements (u32),
//! the line offsets (u32), the line (f64, two per vertex), the anchor
//! distances (f64) and the parameters (f64: units per pixel, then padding in
//! em). It writes the rows `cesium_text::LabelRows` names, then the
//! label's own anchors, keys, sizes and anchor distances passed through, so
//! the rows stand alone.
//!
//! **Provisional.** The packet (`CRP1`), the job numbers and the job names
//! (`cesium-runtime:shape-labels`, `cesium-runtime:glyph-table`) are
//! expected to be reshaped as the styling pipeline's stages, with reference
//! vectors, by CS-1328 (the collision stage's specification and data
//! layouts, which read these candidates) and the stage catalog, build item 1
//! in `docs/design/styling-pipeline.md` (section 12). Nothing outside this
//! repository should depend on them yet.
//!
//! A result over the packet's byte limit ([`MAX_PACKET_BYTES`]) is refused by
//! name. Each job's caps keep its result under it, as the assertions below
//! check.

use crate::packet::{MAX_PACKET_BYTES, PacketError, Reader, Writer};
use cesium_text::{
    Error, Face, Labels, MAX_CANDIDATES, MAX_GLYPHS, MAX_LABELS, MAX_TABLE_CURVES, MAX_WINDOW,
    glyph_table, place_labels,
};

/// The largest glyph table's packet: its curves at the cap, and a row for
/// each of 65,536 glyphs (an offset, an advance and four bounds), with the
/// packet's table and padding.
const MAX_GLYPH_TABLE_BYTES: usize = MAX_TABLE_CURVES * 6 * 4 + 65_537 * 4 + 65_536 * 5 * 4 + 1024;
const _: () = assert!(MAX_GLYPH_TABLE_BYTES < MAX_PACKET_BYTES);

/// The largest label job's packet: per label, the glyph offsets, extent,
/// candidate count, candidates, flags, window count, window, its anchor
/// distance and error, and the feature key and size passed through (`u32`
/// and `f32`), then the anchors and anchor distance passed through (`f64`);
/// per glyph, its id, offset and advance; with the packet's table and
/// padding. About 33 MiB at the caps.
const MAX_LABELS_BYTES: usize = MAX_LABELS
    * (4 * (1 + 3 + 1 + 2 * MAX_CANDIDATES + 1 + 1 + 2 * MAX_WINDOW + 1 + 1 + 1 + 1) + 8 * (3 + 1))
    + MAX_GLYPHS * 4 * (1 + 2 + 1)
    + 4
    + 1024;
const _: () = assert!(MAX_LABELS_BYTES < MAX_PACKET_BYTES);

/// The job that builds a font's glyph table.
pub const JOB_GLYPH_TABLE: u32 = 1;
/// The job that shapes labels and writes their candidates and windows.
pub const JOB_SHAPE_LABELS: u32 = 2;

/// Why a job didn't run: its name for a person.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum JobError {
    /// No job has this number.
    UnknownJob,
    /// The job refused its input; the text says why.
    Refused(String),
}

impl From<PacketError> for JobError {
    fn from(e: PacketError) -> Self {
        Self::Refused(e.to_string())
    }
}

impl From<Error> for JobError {
    fn from(e: Error) -> Self {
        Self::Refused(e.to_string())
    }
}

/// Runs job `job` on a packet and returns the result's packet.
pub fn run_job(job: u32, input: &[u8]) -> Result<Vec<u8>, JobError> {
    match job {
        JOB_GLYPH_TABLE => glyph_table_job(input),
        JOB_SHAPE_LABELS => shape_labels_job(input),
        _ => Err(JobError::UnknownJob),
    }
}

fn glyph_table_job(input: &[u8]) -> Result<Vec<u8>, JobError> {
    let packet = Reader::parse(input)?;
    let face = Face::new(packet.bytes(0)?)?;
    let table = glyph_table(&face)?;
    let mut out = Writer::new();
    out.u32s(&table.curve_offsets)
        .f32s(&table.curves)
        .f32s(&table.advances)
        .f32s(&table.bounds);
    Ok(out.finish()?)
}

fn shape_labels_job(input: &[u8]) -> Result<Vec<u8>, JobError> {
    let packet = Reader::parse(input)?;
    let face = Face::new(packet.bytes(0)?)?;
    let text_offsets = packet.u32s(2)?;
    let anchors = packet.f64s(3)?;
    let feature_keys = packet.u32s(4)?;
    let sizes = packet.f32s(5)?;
    let max_sizes = packet.f32s(6)?;
    let placements = packet.u32s(7)?;
    let line_offsets = packet.u32s(8)?;
    let line = packet.f64s(9)?;
    let anchor_distances = packet.f64s(10)?;
    let params = packet.f64s(11)?;
    let [units_per_pixel, padding] = params[..] else {
        return Err(JobError::Refused(
            "the parameters column isn't two numbers".into(),
        ));
    };
    let rows = place_labels(
        &face,
        &Labels {
            text: packet.bytes(1)?,
            text_offsets: &text_offsets,
            anchors: &anchors,
            feature_keys: &feature_keys,
            sizes: &sizes,
            max_sizes: &max_sizes,
            placements: &placements,
            line_offsets: &line_offsets,
            line: &line,
            anchor_distances: &anchor_distances,
            units_per_pixel,
            padding: padding as f32,
        },
    )?;
    let mut out = Writer::new();
    out.u32s(&rows.glyph_offsets)
        .u32s(&rows.glyph_id)
        .f32s(&rows.glyph_offset)
        .f32s(&rows.glyph_advance)
        .f32s(&rows.extent)
        .u32s(&rows.candidate_count)
        .f32s(&rows.candidates)
        .u32s(&rows.flags)
        .u32s(&rows.window_count)
        .f32s(&rows.window)
        .f32s(&rows.window_anchor_distance)
        .f32s(&rows.window_error)
        .f64s(&anchors)
        .u32s(&feature_keys)
        .f32s(&sizes)
        .f64s(&anchor_distances);
    Ok(out.finish()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FONT: &[u8] = include_bytes!("../../../wasm/fonts/NotoSans-Latin-Regular.ttf");

    fn labels_packet() -> Vec<u8> {
        let mut w = Writer::new();
        w.bytes(FONT)
            .bytes(b"HelloWorld")
            .u32s(&[0, 5, 10])
            .f64s(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0])
            .u32s(&[7, 8])
            .f32s(&[12.0, 14.0])
            .f32s(&[12.0, 28.0])
            .u32s(&[0, 2])
            .u32s(&[0, 0, 3])
            .f64s(&[0.0, 0.0, 100.0, 0.0, 100.0, 100.0])
            .f64s(&[0.0, 50.0])
            .f64s(&[1.0, 0.25]);
        w.finish().unwrap()
    }

    #[test]
    fn shapes_labels_through_a_packet_and_passes_the_label_columns_through() {
        let out = run_job(JOB_SHAPE_LABELS, &labels_packet()).unwrap();
        let r = Reader::parse(&out).unwrap();
        assert_eq!(r.len(), 16);
        assert_eq!(r.u32s(0).unwrap(), vec![0, 5, 10]);
        assert_eq!(r.u32s(5).unwrap(), vec![8, 1]);
        assert_eq!(r.u32s(7).unwrap()[1] & 1, 1, "the line label has a window");
        assert_eq!(r.f64s(12).unwrap(), vec![1.0, 2.0, 3.0, 4.0, 5.0, 6.0]);
        assert_eq!(r.u32s(13).unwrap(), vec![7, 8]);
        assert_eq!(r.f32s(14).unwrap(), vec![12.0, 14.0]);
        assert_eq!(r.f64s(15).unwrap(), vec![0.0, 50.0]);
    }

    #[test]
    fn builds_the_glyph_table_through_a_packet() {
        let mut w = Writer::new();
        w.bytes(FONT);
        let out = run_job(JOB_GLYPH_TABLE, &w.finish().unwrap()).unwrap();
        let r = Reader::parse(&out).unwrap();
        assert_eq!(r.u32s(0).unwrap().len(), 381);
        assert_eq!(r.f32s(2).unwrap().len(), 380);
    }

    #[test]
    fn refuses_what_it_cant_read_by_name() {
        assert_eq!(run_job(99, &[]), Err(JobError::UnknownJob));
        assert!(matches!(
            run_job(JOB_SHAPE_LABELS, b"junk"),
            Err(JobError::Refused(_))
        ));
        let mut w = Writer::new();
        w.bytes(b"not a font");
        assert_eq!(
            run_job(JOB_GLYPH_TABLE, &w.finish().unwrap()),
            Err(JobError::Refused("the font bytes hold no font".into()))
        );
        // A packet with too few columns, and one whose parameters aren't two numbers.
        let mut w = Writer::new();
        w.bytes(FONT);
        assert!(matches!(
            run_job(JOB_SHAPE_LABELS, &w.finish().unwrap()),
            Err(JobError::Refused(_))
        ));
    }
}
