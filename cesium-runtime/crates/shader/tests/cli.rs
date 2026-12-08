//! The native build of the shader module (CS-57): the `cesium-shader-cli`
//! program, the same naga as the WebAssembly module, run as build-time
//! translation runs it (CS-32).

use std::process::Command;

const SAMPLE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/sample.wgsl");

fn cli() -> Command {
    Command::new(env!("CARGO_BIN_EXE_cesium-shader-cli"))
}

#[test]
fn translates_an_entry_point_to_glsl_es_300_and_writes_its_reflection() {
    let reflection =
        std::env::temp_dir().join(format!("cesium-shader-cli-{}.json", std::process::id()));
    let out = cli()
        .args(["glsl", "vertex", "vs", SAMPLE])
        .arg(&reflection)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let code = String::from_utf8(out.stdout).unwrap();
    assert!(code.starts_with("#version 300 es\n"), "{code}");
    assert!(code.contains("layout(location = 0) in vec2"));
    let json = std::fs::read_to_string(&reflection).unwrap();
    std::fs::remove_file(&reflection).unwrap();
    assert!(json.starts_with("{\"code\":"), "{json}");
    assert!(json.contains("\"uniformBlocks\":[\""), "{json}");
}

#[test]
fn validates_and_refuses_with_a_status() {
    assert!(cli().args(["validate", SAMPLE]).status().unwrap().success());
    let refused = cli()
        .args(["glsl", "vertex", "nope", SAMPLE])
        .output()
        .unwrap();
    assert_eq!(refused.status.code(), Some(1));
    assert!(!refused.stderr.is_empty());
    let bad = cli()
        .args(["glsl", "geometry", "vs", SAMPLE])
        .status()
        .unwrap();
    assert_eq!(bad.code(), Some(2));
    assert_eq!(cli().status().unwrap().code(), Some(2));
}
