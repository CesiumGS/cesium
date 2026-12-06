//! Excerpts of SPK and binary PCK kernels: the default ephemeris package's
//! format (CS-1940 A). An excerpt is a NAIF kernel of its own, so SPICE,
//! jplephem and this crate's readers all read it, with the source's type-2
//! records for a span copied unchanged and the provenance in the comment
//! area.
//!
//! It is the same cut 2.0's setup makes for its packs (`writePack` in
//! `packages/frames/src/ephemeris/pack.ts`): only the records overlapping
//! the span, on the source's record boundaries, so an instant on a boundary
//! takes the later record as before, and the first copied record's start is
//! computed as 2.0 computes it. Evaluated at the same instant, an excerpt and
//! its source agree bit for bit wherever both pick the same record, which is
//! everywhere except, possibly, an instant within rounding of a record
//! boundary.
//!
//! Only type-2 segments are excerpted: DE440's planets and the lunar
//! orientation are type 2. An excerpt is a modified kernel under NAIF's
//! rules (`docs/design/reference-data.md` in Cesium 2.0's repository), so
//! its comments say who excerpted it, from which file (by its SHA-256), over
//! which span; [`provenance`] writes those lines, and the source's own
//! comments follow them.

use super::daf::{DafKind, SegmentToWrite, WriteError, write_daf};
use super::spk::{Kernel, KernelKind};

/// Why an excerpt couldn't be written.
#[derive(Clone, Debug, PartialEq)]
pub enum ExcerptError {
    /// The span isn't finite with its start at or before its end.
    BadSpan,
    /// No type-2 segment of this body overlaps the span.
    NoSegment { target: i32, center: i32 },
    /// The writer refused (comments or a name it can't hold).
    Write(WriteError),
    /// The bodies' segments together hold more records than the source
    /// does: summaries that point at the same records again.
    TooMuchData,
}

/// A body to excerpt: an SPK's target and center, or a PCK's body-frame
/// class with center 0.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Body {
    pub target: i32,
    pub center: i32,
}

/// Write an excerpt of `source`: for each body, every type-2 segment that
/// overlaps `[start, end]` (TDB seconds past J2000), in the source's order,
/// cut to the records that overlap the span. Its summary's span is the
/// requested one clipped to the segment's. `internal_name` and `comments`
/// go in the file record and the comment area.
pub fn excerpt(
    source: &Kernel,
    bodies: &[Body],
    start: f64,
    end: f64,
    internal_name: &str,
    comments: &str,
) -> Result<Vec<u8>, ExcerptError> {
    if !(start.is_finite() && end.is_finite() && start <= end) {
        return Err(ExcerptError::BadSpan);
    }
    let spk = source.kind == KernelKind::Spk;
    let mut segments = Vec::new();
    // The doubles the cut may copy in all: no more than the source holds.
    let mut budget = source.daf.bytes().len() / 8;
    for body in bodies {
        let mut found = false;
        for s in source.chebyshev() {
            if s.target != body.target || s.center != body.center || s.end < start || s.start > end
            {
                continue;
            }
            found = true;
            budget = budget
                .checked_sub(s.count * s.record_size)
                .ok_or(ExcerptError::TooMuchData)?;
            let clamp = |i: f64| i.max(0.0).min((s.count - 1) as f64) as usize;
            let first = clamp(((start - s.init) / s.interval).floor());
            let last = clamp(((end - s.init) / s.interval).floor());
            let count = last - first + 1;
            let records = source.records(s);
            // Whole when the segment was read; an empty slice is refused by the writer.
            let mut data = records
                .get(first * s.record_size..(last + 1) * s.record_size)
                .unwrap_or(&[])
                .to_vec();
            let init = s.init + first as f64 * s.interval;
            data.extend([init, s.interval, s.record_size as f64, count as f64]);
            segments.push(SegmentToWrite {
                start: start.max(s.start),
                end: end.min(s.end),
                ints: if spk {
                    vec![s.target, s.center, s.frame, 2]
                } else {
                    vec![s.target, s.frame, 2]
                },
                name: s.name.clone(),
                data,
            });
        }
        if !found {
            return Err(ExcerptError::NoSegment {
                target: body.target,
                center: body.center,
            });
        }
    }
    let kind = if spk { DafKind::Spk } else { DafKind::Pck };
    write_daf(kind, internal_name, comments, &segments).map_err(ExcerptError::Write)
}

/// What an excerpt's comment area says of where it came from, one line
/// each, before the source's own comments.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Provenance<'a> {
    /// The source's file name, such as `de440s.bsp`.
    pub source: &'a str,
    /// Who published the source, such as `NAIF (NASA/JPL)`.
    pub publisher: &'a str,
    /// The source's SHA-256, as lowercase hex.
    pub source_sha256: &'a str,
    /// The span as the reader would say it, such as `2000-01-01T00:00:00Z to
    /// 2051-01-01T00:00:00Z (UTC)`.
    pub span: &'a str,
    /// Who excerpted it, and so is named as the last to change it.
    pub excerpted_by: &'a str,
}

/// The comment text for an excerpt: the provenance lines, then the source's
/// comments under a heading. Non-printable characters in the source's
/// comments become `?` (a tab a space), and its lines are cut to 1,000 characters, so the
/// writer takes them.
pub fn provenance(p: &Provenance, source_comments: &str, start: f64, end: f64) -> String {
    let mut lines = vec![
        "Excerpt (a modified kernel under NAIF's rules), written by cesium-frames.".to_string(),
        format!("Excerpted by: {}", p.excerpted_by),
        format!("Derived from: {}, published by {}", p.source, p.publisher),
        format!("Source SHA-256: {}", p.source_sha256),
        format!("Span: {}", p.span),
        format!("Span in TDB seconds past J2000: {start:?} to {end:?}"),
        "The source's type-2 records overlapping the span are copied unchanged, on its record boundaries.".to_string(),
        String::new(),
        format!("The comments of {} follow.", p.source),
        String::new(),
    ];
    for line in source_comments.trim_end_matches('\n').split('\n') {
        let clean: String = line
            .chars()
            .take(1000)
            .map(|c| match c {
                ' '..='~' => c,
                '\t' => ' ',
                _ => '?',
            })
            .collect();
        lines.push(clean);
    }
    lines.join("\n")
}
