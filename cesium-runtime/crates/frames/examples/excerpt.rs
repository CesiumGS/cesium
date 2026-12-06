//! Write an SPK or binary PCK excerpt (`src/ephemeris/excerpt.rs`): the
//! default ephemeris package's format (CS-1940 A). A release tool, run by
//! hand or by the item that builds the package; never shipped.
//!
//! ```text
//! cargo run --release -p cesium-frames --example excerpt -- \
//!     --from <TDB s> --to <TDB s> --body 10/0 --body 3/0 --body 301/3 \
//!     --source-sha256 <hex> --publisher "NAIF (NASA/JPL)" \
//!     --span "2000-01-01T00:00:00Z to 2051-01-01T00:00:00Z (UTC)" \
//!     --excerpted-by "<who excerpts it>" --internal-name "<60 characters>" \
//!     <source kernel> <excerpt>
//! ```
//!
//! A PCK body is its body-frame class with center 0 (`--body 31008/0`). The
//! comment area gets the provenance lines, then the source's own comments.
//! `--source-sha256` is written as given: compare it with the hash the
//! source is pinned by before running this. The excerpt is read back before
//! it's written: it must hold one segment for each of the source's segments
//! it cut, for the same body, and answer as the source does, bit for bit, at
//! the middle of every record it holds that lies in its span.

use cesium_frames::ephemeris::Kernel;
use cesium_frames::ephemeris::daf::Limits;
use cesium_frames::ephemeris::excerpt::{Body, Provenance, excerpt, provenance};
use cesium_frames::ephemeris::spk::Chebyshev;
use std::path::Path;
use std::process::ExitCode;

fn main() -> ExitCode {
    match run() {
        Ok(message) => {
            println!("{message}");
            ExitCode::SUCCESS
        }
        Err(message) => {
            eprintln!("excerpt: {message}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<String, String> {
    let mut args = std::env::args().skip(1);
    let mut named = std::collections::BTreeMap::new();
    let mut bodies = Vec::new();
    let mut files = Vec::new();
    while let Some(arg) = args.next() {
        if let Some(name) = arg.strip_prefix("--") {
            let value = args.next().ok_or(format!("--{name} needs a value"))?;
            if name == "body" {
                let (t, c) = value.split_once('/').ok_or("--body is target/center")?;
                bodies.push(Body {
                    target: t.parse().map_err(|_| "a body's target isn't a number")?,
                    center: c.parse().map_err(|_| "a body's center isn't a number")?,
                });
            } else {
                named.insert(name.to_string(), value);
            }
        } else {
            files.push(arg);
        }
    }
    let get = |name: &str| {
        named
            .get(name)
            .cloned()
            .ok_or(format!("--{name} is required"))
    };
    let [source, target] = files.as_slice() else {
        return Err("give the source kernel and the excerpt's path".into());
    };
    let number = |name: &str| -> Result<f64, String> {
        get(name)?
            .parse()
            .map_err(|_| format!("--{name} isn't a number"))
    };
    let (from, to) = (number("from")?, number("to")?);
    let bytes = std::fs::read(source).map_err(|e| format!("{source}: {e}"))?;
    let limits = Limits {
        max_bytes: usize::MAX,
        ..Limits::default()
    };
    let kernel = Kernel::read(&bytes, &limits).map_err(|r| format!("{source}: refused: {r:?}"))?;
    // The file's name only, by the platform's separators, so no directory
    // (a user's name on Windows too) reaches the provenance.
    let source_name = Path::new(source)
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or(format!("{source}: names no file"))?;
    let comments = provenance(
        &Provenance {
            source: source_name,
            publisher: &get("publisher")?,
            source_sha256: &get("source-sha256")?,
            span: &get("span")?,
            excerpted_by: &get("excerpted-by")?,
        },
        &kernel.daf.comments(&limits).map_err(|r| format!("{r:?}"))?,
        from,
        to,
    );
    let out = excerpt(
        &kernel,
        &bodies,
        from,
        to,
        &get("internal-name")?,
        &comments,
    )
    .map_err(|e| format!("{e:?}"))?;
    let back =
        Kernel::read(&out, &limits).map_err(|r| format!("the excerpt doesn't read back: {r:?}"))?;
    check(&kernel, &back, &bodies, from, to)?;
    std::fs::write(target, &out).map_err(|e| format!("{target}: {e}"))?;
    Ok(format!(
        "{target}: {} bytes, {} segments, from {} bytes",
        out.len(),
        back.segments.len(),
        bytes.len()
    ))
}

/// The read-back check: the excerpt holds, in order, one segment for each
/// source segment the cut took (each body's that overlap the span), for the
/// same body and reference frame, and answers as its source segment does,
/// bit for bit, at the middle of each of its records that lies in its span
/// (at the middle of its span when none does). Record middles keep away
/// from record boundaries, where the two may round to different records.
fn check(
    source: &Kernel,
    back: &Kernel,
    bodies: &[Body],
    from: f64,
    to: f64,
) -> Result<(), String> {
    let cut: Vec<&Chebyshev> = bodies
        .iter()
        .flat_map(|body| {
            source.chebyshev().filter(move |s| {
                s.target == body.target && s.center == body.center && s.end >= from && s.start <= to
            })
        })
        .collect();
    let written: Vec<&Chebyshev> = back.chebyshev().collect();
    if written.len() != cut.len() {
        return Err(format!(
            "the excerpt holds {} segments, and the cut took {}",
            written.len(),
            cut.len()
        ));
    }
    for (s, b) in cut.iter().zip(&written) {
        if (b.target, b.center, b.frame) != (s.target, s.center, s.frame) {
            return Err(format!("segment {} isn't its source's body", b.index));
        }
        let mut instants: Vec<f64> = (0..b.count)
            .map(|k| b.init + (k as f64 + 0.5) * b.interval)
            .filter(|&t| t >= b.start && t <= b.end)
            .collect();
        if instants.is_empty() {
            instants.push((b.start + b.end) / 2.0);
        }
        for t in instants {
            let (got, want) = (back.evaluate(b, t), source.evaluate(s, t));
            if got.map(f64::to_bits) != want.map(f64::to_bits) {
                return Err(format!(
                    "segment {} ({}/{}) answers {got:?} at {t}, and its source {want:?}",
                    b.index, b.target, b.center
                ));
            }
        }
    }
    Ok(())
}
