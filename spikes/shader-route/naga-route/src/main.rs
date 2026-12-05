//! The native command, as the build-time route would find it through `NAGA`:
//!
//!   naga-route <in.wgsl> [--adjust] [--unchecked] <stage>:<entry> [<stage>:<entry> ...]
//!
//! `--adjust` sets naga's ADJUST_COORDINATE_SPACE; `--unchecked` drops the
//! route's bounds checks (for the A/B with naga-wasm). It
//! prints the JSON document from `translate` (each entry's GLSL ES 3.00 and
//! naga's reflection), or naga's message and exit code 1.
use cs32_naga_route::{parse_stage, translate, Request, Settings};
use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("--version") {
        println!("naga-route (naga 30.0.2)");
        return ExitCode::SUCCESS;
    }
    let Some(path) = args.first() else {
        eprintln!("usage: naga-route <in.wgsl> [--adjust] [--unchecked] <stage>:<entry> ...");
        return ExitCode::from(2);
    };
    let wgsl = match std::fs::read_to_string(path) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("{path}: {e}");
            return ExitCode::from(2);
        }
    };
    let mut settings = Settings {
        adjust_coordinate_space: false,
        restrict_indices: true,
    };
    let mut requests = Vec::new();
    for a in &args[1..] {
        if a == "--adjust" {
            settings.adjust_coordinate_space = true;
            continue;
        }
        if a == "--unchecked" {
            settings.restrict_indices = false;
            continue;
        }
        let parsed = a
            .split_once(':')
            .and_then(|(s, e)| Some((parse_stage(s)?, e)));
        let Some((stage, entry)) = parsed else {
            eprintln!("not <vertex|fragment>:<entry>: {a}");
            return ExitCode::from(2);
        };
        requests.push(Request {
            entry: entry.to_string(),
            stage,
        });
    }
    match translate(&wgsl, &requests, settings) {
        Ok(json) => {
            println!("{json}");
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("{e}");
            ExitCode::from(1)
        }
    }
}
