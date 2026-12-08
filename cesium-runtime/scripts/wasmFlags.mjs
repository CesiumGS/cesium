// The rustc flags every wasm32 build of the runtime takes (CS-2004). The
// builds run no wasm-opt: the owner dropped it on 2026-12-07 (see
// work/items/CS-2004-*.md), so what cargo links is what ships.

/** simd128, on for every wasm32 build of the runtime. */
export const WASM_RUSTFLAGS = ["-Ctarget-feature=+simd128"];
