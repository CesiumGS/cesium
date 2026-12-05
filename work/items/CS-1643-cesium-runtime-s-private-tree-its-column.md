---
id: CS-1643
title: cesium-runtime's private tree, its column evaluator, and its WGSL and 1.x GLSL writers, with readback tests
kind: work
state: done
created: 2026-11-29
project: CS-10
needs: [CS-1435]
claimed_by: orch-11-CS-1643
---

## Done when

- cesium-runtime has its private expression tree, a column evaluator over feature tables, and writers for WGSL and ~~for 1.x's GLSL~~, as sections 6.2 to 6.4 of `docs/design/wgsl-input.md` say. (The GLSL clause is dropped by the owner's answer of 2026-12-05: no shader code through the runtime, 1.x too. See the note below.)
- Readback tests show the CPU evaluation and the GPU output agree for each writer.

## Notes

From the WGSL restructure's follow-ups (docs/design/wgsl-input.md §13, F3), filed on 2026-11-29 in the IR sweep the owner asked for ("we decided against cesium IR, do a sweep of all open items").

It takes a provisional math module; CS-1414's answer later replaces it (section 12.6). On alpha.1's path through CS-1342 and CS-1170.

## Note (2026-11-30, run-time validation as a second line)

The owner answered CS-1686 A: the writer's output is validated again at run time by CS-58's checks. The writer still bounds loops and clamps indices by construction, and its tests still run every output through the checks; run-time validation catches a writer bug, it doesn't replace them.

## Note (2026-12-04, transcendentals)

The owner answered CS-1414: bit for bit on the CPU through pxfm. The runtime's single module for transcendentals uses pxfm (pinned, license and maintenance checked before it's added), not Rust's own f64 functions, with CORE-MATH as the test oracle. Its native and WebAssembly builds agree bit for bit; the GPU stays free.

## Note (2026-12-04, pxfm before adding it)

Read on 2026-12-04, from crates.io and pxfm's repository:

- **License:** BSD-3-Clause OR Apache-2.0. Pure Rust, with no dependencies of its own.
- **Maintenance:** one maintainer. The latest release, 0.1.30, is from 2026-07-06, after more than 25 releases since 2025-07. The repository was last pushed on 2026-11-16. About 150 million downloads. Three open issues.
- **Unsafe code:** about 225 mentions of `unsafe`; the crate's `#![forbid(unsafe_code)]` is commented out. About two thirds (some 150) are the run-time CPU dispatch below: the `#[target_feature(enable = "avx", enable = "fma")] unsafe fn` paths, the `OnceLock<unsafe fn …>` slots that hold the chosen one, and the `unsafe { q(x) }` calls into it. Most of the rest (some 70) are unchecked float-to-int casts and table reads in the argument reductions (for example `to_int_unchecked` in `pow.rs`).
- **Different arithmetic per target:** chosen at compile time, its fused multiply-add (`f_fmla`, `dd_fmla`, and the double-double products) is the hardware's on aarch64 and on x86 built with `+fma`, and an unfused `a * b + c` or a Dekker emulation everywhere else, wasm32 and default x86_64 included (`src/common.rs`, `src/double_double.rs`). Chosen at run time, on x86 and x86_64 only: `f_exp`, `f_expm1`, `f_atan`, `f_atan2` and `f_cbrt` (of the functions `src/math.rs` calls directly) pick an AVX and FMA path or the generic one by `is_x86_feature_detected!`, once per process. So builds agree only where both paths round the same way, and a native x86_64 build's results can depend on the CPU it runs on.
- **Known accuracy reports:** issue 97 (subnormal results of `exp`, `exp10` and `pow` misrounded) and issue 98 (`hypot` misrounds about 16 % of ordinary inputs by one unit; `atan2` loses the sign of an angle that underflows; `pow(1, NaN)` and `pow(NaN, 0)` give NaN). An open pull request, 99, fixes them; no release has it yet.

What CS-1643 did with it:

- Pinned `pxfm = "=0.1.30"` in `cesium-style-tree`'s `Cargo.toml`, with its checksum in `Cargo.lock`. Only `src/math.rs` calls it. This is the workspace's second third-party crate, after naga, so the merge is the owner's.
- Checked it against CORE-MATH 1.4.0 (`core-math` crate, used only by `vectors/generate.rs`, which isn't built with the workspace): 4,473 vectors over the 22 functions (about 186 each). The native test on arm64 and a wasm32 build both match the record bit for bit, so those two agree at those vectors; that is a sample, not a property. A native x86_64 build hasn't been checked.
- Guarded what's cheap to guard: `pow(1, y)` and `pow(x, 0)` give 1; an underflowed `atan2` keeps the sign of `y`; and `sinh(-0)` gives -0. That last one isn't among pxfm's reports: the WebAssembly check found that 0.1.30 gives +0 where fused multiply-add is emulated and -0 where the hardware has it, so the two builds disagreed until the guard.
- Recorded, unguarded: `hypot`'s one-unit misrounding (13 of the vectors) and one subnormal `pow` result (`pow(10, -308)`). At each recorded vector native arm64 and wasm32 give the same result, so those builds still agree there; `tests/math_vectors.rs` fails if either moves or a new difference appears.

## Note (2026-12-04, CS-58's checks)

CS-58 is still planned, so its checks don't exist yet. Until they do, `cesium-runtime/crates/shader/tests/style_tree_output.rs` runs every WGSL kernel in the readback fixture through naga's validator (all flags) and a shape check: no loop, no atomics, barriers or workgroup memory, stores only to locals and the kernel's output, and every index into a global buffer clamped as `min(i, arrayLength(&t) - 1u)`. Its negative tests show it refuses each. When CS-58 lands, its checks should take the same fixture, replacing the stand-in.

## Note (2026-12-05, no GLSL: 1.x takes results as data)

The owner, via the chief of staff: CS-1778's "no shader code through the runtime" covers 1.x too: "Yes, 1.x too". 1.x gets styling results as data (CS-1439). Generated WGSL kernels for 2.0 stay allowed: "yes, generated kernels OK". Renderer-agnostic output is to be explored separately (CS-1793, proposed).

So this branch removes the 1.x GLSL writer it built: `src/glsl.rs` and its tests, the GLSL half of the shared writer (`src/write.rs` now writes WGSL only), the GLSL kernels in the readback fixture (`readback/cases.json`; every case keeps its WGSL kernel, and `readback/modules.wgsl` is byte for byte the same), and the WebGL 2 half of the Lab suite `runtimeTree`, which is WGSL-only. The tree, the column evaluator, the WGSL writer's output, the math module and the CPU and WGSL readback tests are unchanged. The done-when's GLSL clause is dropped. The workspace README, `docs/design/wgsl-input.md` (sections 1, 6.3, 6.4.1, 8, 10, 12.4, 12.6 and 13) and the handbook's shading tab say so.
