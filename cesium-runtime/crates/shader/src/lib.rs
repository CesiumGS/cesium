//! The shader module (`docs/design/wgsl-input.md`, section 4.3, in Cesium
//! 2.0's repository): naga's WGSL front end, its validator and its GLSL
//! writer, and the checks that run over naga's IR.
//!
//! **It compiles trusted engine and host shaders only** (CS-1671 A). Content
//! that crosses a trust boundary never carries shader code: its styling is
//! declarative, and Slang and WGSL are for trusted code only.
//!
//! The checks (loops, indices, what a hook may not use) come with their own
//! item (CS-1460). Today the crate parses and validates a WGSL module.

use naga::valid::{Capabilities, ValidationFlags, Validator};

/// Parses `source` as WGSL and validates it with every validation flag on and
/// no optional capability. Returns the first error's text.
pub fn validate_wgsl(source: &str) -> Result<(), String> {
    let module = naga::front::wgsl::parse_str(source).map_err(|e| e.to_string())?;
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::validate_wgsl;

    #[test]
    fn accepts_a_valid_module() {
        let source = "fn double(x: f32) -> f32 { return x * 2.0; }";
        assert!(validate_wgsl(source).is_ok());
    }

    #[test]
    fn refuses_a_type_error() {
        let source = "fn bad() -> f32 { return 1u; }";
        assert!(validate_wgsl(source).is_err());
    }

    #[test]
    fn refuses_a_parse_error() {
        assert!(validate_wgsl("fn (").is_err());
    }
}
