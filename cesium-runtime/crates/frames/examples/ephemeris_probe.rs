//! The frames crate's ephemeris on real kernels, for 2.0's frames data test
//! (`test/data/runtimeEphemeris.test.ts` in Cesium 2.0's repository), which
//! runs it with the setup store's kernels. A test tool, never shipped.
//!
//! ```text
//! cargo run -p cesium-frames --example ephemeris_probe -- \
//!     <planets SPK> <orientation PCK> <planets start> <planets end> \
//!     <orientation start> <orientation end>  < instants
//! ```
//!
//! The four times (binary64 bits in hex, TDB seconds past J2000) are the
//! spans to excerpt each kernel to, as 2.0's packs are cut. Standard input
//! holds one instant a line (TDB, bits in hex). It reads the ephemeris from
//! the kernels themselves (`full`) and from excerpts it writes of them
//! (`excerpt`), and prints, values as bits in hex:
//!
//! - `name <source> <planets|orientation> <label> <internal name> <bytes>`,
//!   the names in hex (UTF-8).
//! - `segment <target> <center> <start> <end> <init> <interval> <record
//!   size> <count>` for each of the excerpts' type-2 segments.
//! - `pa_to_me <9 entries>`.
//! - `eph <source> <function> <tdb> <outputs…>`, or `refused`.

use cesium_frames::ephemeris::daf::Limits;
use cesium_frames::ephemeris::ephemeris::moon_pa_to_me;
use cesium_frames::ephemeris::excerpt::{Body, excerpt};
use cesium_frames::ephemeris::record::{FUNCTIONS, evaluate};
use cesium_frames::ephemeris::{Ephemeris, Kernel};
use std::io::{BufRead, Write};
use std::process::ExitCode;

fn hex(x: f64) -> String {
    let x = if x.is_nan() { f64::NAN } else { x };
    format!("{:016x}", x.to_bits())
}

fn text_hex(text: &str) -> String {
    text.bytes().map(|b| format!("{b:02x}")).collect()
}

fn from_hex(text: &str) -> Option<f64> {
    u64::from_str_radix(text.trim(), 16)
        .ok()
        .map(f64::from_bits)
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.len() != 6 {
        eprintln!(
            "ephemeris_probe: <planets> <orientation> <planets start> <planets end> <orientation start> <orientation end>"
        );
        return ExitCode::FAILURE;
    }
    let spans: Vec<f64> = args[2..].iter().filter_map(|a| from_hex(a)).collect();
    if spans.len() != 4 {
        eprintln!("ephemeris_probe: a span isn't binary64 bits in hex");
        return ExitCode::FAILURE;
    }
    let (Ok(planets), Ok(orientation)) = (std::fs::read(&args[0]), std::fs::read(&args[1])) else {
        eprintln!("ephemeris_probe: can't read the kernels");
        return ExitCode::FAILURE;
    };
    let limits = Limits::default();
    // The file's name only, by the platform's separators, so no directory
    // (a user's name on Windows too) reaches an answer's label.
    let label = |path: &str| {
        std::path::Path::new(path)
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("kernel")
            .to_string()
    };
    let cut = |bytes: &[u8], bodies: &[Body], start: f64, end: f64| -> Result<Vec<u8>, String> {
        let kernel = Kernel::read(bytes, &limits).map_err(|r| format!("{r:?}"))?;
        excerpt(&kernel, bodies, start, end, "EPHEMERIS PROBE EXCERPT", "")
            .map_err(|e| format!("{e:?}"))
    };
    let planet_bodies = [
        Body {
            target: 10,
            center: 0,
        },
        Body {
            target: 3,
            center: 0,
        },
        Body {
            target: 301,
            center: 3,
        },
    ];
    let cuts = (
        cut(&planets, &planet_bodies, spans[0], spans[1]),
        cut(
            &orientation,
            &[Body {
                target: 31008,
                center: 0,
            }],
            spans[2],
            spans[3],
        ),
    );
    let (Ok(planets_cut), Ok(orientation_cut)) = cuts.clone() else {
        eprintln!("ephemeris_probe: excerpt failed: {cuts:?}");
        return ExitCode::FAILURE;
    };
    let full = Ephemeris::from_kernels(
        &planets,
        &label(&args[0]),
        &orientation,
        &label(&args[1]),
        &limits,
    );
    let cut = Ephemeris::from_kernels(
        &planets_cut,
        &format!("excerpt of {}", label(&args[0])),
        &orientation_cut,
        &format!("excerpt of {}", label(&args[1])),
        &limits,
    );
    let (Ok(full), Ok(cut)) = (full, cut) else {
        eprintln!("ephemeris_probe: the kernels don't make an ephemeris");
        return ExitCode::FAILURE;
    };

    let mut out = std::io::BufWriter::new(std::io::stdout().lock());
    let mut lines = Vec::new();
    for (source, e) in [("full", &full), ("excerpt", &cut)] {
        for (which, k) in [
            ("planets", &e.name().planets),
            ("orientation", &e.name().orientation),
        ] {
            lines.push(format!(
                "name {source} {which} {} {} {}",
                text_hex(&k.label),
                text_hex(&k.internal_name),
                k.bytes
            ));
        }
    }
    for bytes in [&planets_cut, &orientation_cut] {
        if let Ok(kernel) = Kernel::read(bytes, &limits) {
            for s in kernel.chebyshev() {
                lines.push(format!(
                    "segment {} {} {} {} {} {} {} {}",
                    s.target,
                    s.center,
                    hex(s.start),
                    hex(s.end),
                    hex(s.init),
                    hex(s.interval),
                    s.record_size,
                    s.count
                ));
            }
        }
    }
    let m: Vec<String> = moon_pa_to_me().iter().map(|&x| hex(x)).collect();
    lines.push(format!("pa_to_me {}", m.join(" ")));
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let Some(t) = from_hex(&line) else { continue };
        for (source, e) in [("full", &full), ("excerpt", &cut)] {
            for name in FUNCTIONS {
                lines.push(match evaluate(e, name, t) {
                    Some(v) => {
                        let v: Vec<String> = v.iter().map(|&x| hex(x)).collect();
                        format!("eph {source} {name} {} {}", hex(t), v.join(" "))
                    }
                    None => format!("eph {source} {name} {} refused", hex(t)),
                });
            }
        }
    }
    for line in lines {
        if writeln!(out, "{line}").is_err() {
            return ExitCode::FAILURE;
        }
    }
    ExitCode::SUCCESS
}
