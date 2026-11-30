//! The runtime's expression tree, which is private to the runtime.
//!
//! It has no public file form: 2.0's JSON form, spec and schema were retired
//! with CS-1208, and nothing outside the runtime reads or writes the tree.
//! Today this crate only names a format version. CS-1435 renames it
//! `cesium-style-tree` and removes that constant.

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
