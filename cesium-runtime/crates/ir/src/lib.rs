//! Cesium IR, the interchange every styling language lowers to.
//!
//! The IR's spec and conformance vectors move here from Cesium 2.0
//! (`packages/core/src/ir/FORMAT.md`) with CS-1208, and 2.0 then pins a
//! version of them (CS-1130). Until then this crate names the format
//! version the runtime reads.

/// The IR format this runtime reads: `cesium-ir/<major>.<minor>`.
pub const FORMAT: &str = "cesium-ir/0.1";

#[cfg(test)]
mod tests {
    use super::FORMAT;

    #[test]
    fn names_a_major_and_a_minor() {
        let version = FORMAT.strip_prefix("cesium-ir/").expect("the prefix");
        let parts: Vec<&str> = version.split('.').collect();
        assert_eq!(parts.len(), 2);
        assert!(parts.iter().all(|p| p.parse::<u32>().is_ok()));
    }
}
