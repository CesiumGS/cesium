//! Writes the C interface's header to standard output (CS-1781).
//!
//!   cesium-runtime-cbindgen <crate folder>
//!
//! It reads `<crate folder>/cbindgen.toml` and the crate's one source file,
//! `<crate folder>/src/lib.rs`, with cbindgen's single-file parser: no
//! `cargo metadata`, so it reads nothing but those two files and needs no
//! network. scripts/header.mjs writes the output to c/cesium_runtime.h, or
//! compares it with the committed file.

use std::io::Write;
use std::path::PathBuf;
use std::process::ExitCode;

fn main() -> ExitCode {
    let mut args = std::env::args_os().skip(1);
    let (Some(folder), None) = (args.next(), args.next()) else {
        eprintln!("usage: cesium-runtime-cbindgen <crate folder>");
        return ExitCode::from(2);
    };
    let folder = PathBuf::from(folder);
    let config = match cbindgen::Config::from_file(folder.join("cbindgen.toml")) {
        Ok(config) => config,
        Err(error) => {
            eprintln!("cesium-runtime-cbindgen: {error}");
            return ExitCode::FAILURE;
        }
    };
    let bindings = match cbindgen::Builder::new()
        .with_config(config)
        .with_src(folder.join("src").join("lib.rs"))
        .generate()
    {
        Ok(bindings) => bindings,
        Err(error) => {
            eprintln!("cesium-runtime-cbindgen: {error}");
            return ExitCode::FAILURE;
        }
    };
    let mut header = Vec::new();
    bindings.write(&mut header);
    if std::io::stdout().write_all(&header).is_err() {
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}
