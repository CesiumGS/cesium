//! The runtime's style tree, which is private to the runtime.
//!
//! The language front ends lower styles to it, and the runtime's writers and
//! evaluator read it (`docs/design/wgsl-input.md`, sections 6 and 8, in Cesium
//! 2.0's repository). It has no serialized form and no version, and it may
//! change in any release: a viewer or an application must never read, write
//! or depend on it. There is no promise that it moves to a repository of its
//! own.
//!
//! The tree's types come with the first front end. Today the crate is empty.

#[cfg(test)]
mod tests {
    /// The crate names no format: it has no serialized form to version.
    #[test]
    fn holds_no_format_constant() {
        let source = include_str!("lib.rs");
        let constant = ["pub const ", "FORMAT"].concat();
        assert!(!source.contains(&constant));
    }
}
