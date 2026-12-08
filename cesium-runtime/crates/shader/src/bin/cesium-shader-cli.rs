//! The shader module built natively (CS-57): the same naga, at the same
//! pinned version, as a program for build-time translation (CS-32).
//!
//!   cesium-shader-cli validate <file.wgsl>
//!   cesium-shader-cli glsl <vertex|fragment> <entry> <file.wgsl> [reflection.json]
//!
//! `validate` exits 0 when naga parses and validates the file. `glsl` writes
//! the entry point's GLSL ES 3.00 to standard output and, when a fourth
//! argument names a file, the reflection (`Glsl::to_json`) to it. A refusal
//! goes to standard error with exit status 1; a bad command line exits 2.
//! Trusted engine and host shaders only.

use std::process::ExitCode;

use cesium_shader::{Stage, validate_wgsl, write_glsl};

const USAGE: &str = "usage:\n  cesium-shader-cli validate <file.wgsl>\n  cesium-shader-cli glsl <vertex|fragment> <entry> <file.wgsl> [reflection.json]";

fn read(path: &str) -> Result<String, ExitCode> {
    std::fs::read_to_string(path).map_err(|e| {
        eprintln!("cesium-shader-cli: {path}: {e}");
        ExitCode::from(2)
    })
}

fn run(args: &[String]) -> Result<(), ExitCode> {
    let refuse = |message: String| {
        eprintln!("{message}");
        ExitCode::from(1)
    };
    match args
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>()
        .as_slice()
    {
        ["validate", file] => validate_wgsl(&read(file)?).map_err(refuse),
        ["glsl", stage, entry, file, rest @ ..] if rest.len() <= 1 => {
            let stage = match *stage {
                "vertex" => Stage::Vertex,
                "fragment" => Stage::Fragment,
                _ => {
                    eprintln!("{USAGE}");
                    return Err(ExitCode::from(2));
                }
            };
            let glsl = write_glsl(&read(file)?, stage, entry).map_err(refuse)?;
            if let Some(out) = rest.first() {
                std::fs::write(out, glsl.to_json()).map_err(|e| {
                    eprintln!("cesium-shader-cli: {out}: {e}");
                    ExitCode::from(2)
                })?;
            }
            print!("{}", glsl.code);
            Ok(())
        }
        _ => {
            eprintln!("{USAGE}");
            Err(ExitCode::from(2))
        }
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match run(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(code) => code,
    }
}
