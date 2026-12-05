---
id: CS-1812
title: "A seeded cross-build math check: cesium-runtime's math gives bit-identical results on arm64, wasm32 and x86_64"
kind: work
state: done
created: 2026-12-04
project: CS-10
needs: [CS-1643]
claimed_by: orch-11-CS-1812
---

> **Source:** CS-1643's review (2026-12-05), relayed by orch-11. CS-1643 claims bit-for-bit agreement of cesium-runtime's math (pxfm, CS-1414) only on arm64 and wasm32; x86_64 isn't checked yet.

## Done when

- A seeded check runs the same inputs through cesium-runtime's math built for arm64, wasm32 and x86_64, and compares the results bit for bit.
- It runs in CI on each architecture CI has, and on this Mac for arm64 and wasm32; x86_64 runs on a runner or the Windows machine, with the run cited.
- Any difference is explained, and either fixed or stated in the claim CS-1643 makes.

## Result note (2026-12-05)

Built: `cesium-runtime/crates/math/src/seeded.rs` makes the same inputs on every target (an integer-only generator, seed `ce5100005eed1812`, 2,048 inputs for each of 40 groups: the 22 elementary functions, and the 6 geodetic functions on 3 ellipsoids; 81,920 results). `scripts/math-cross-build.mjs` runs them through the host's native build, x86_64 under Rosetta (with and without SSE4.1) and wasm32, and compares every line. `vectors/seeded.txt` holds the arm64 digests per block of 128 lines; `tests/seeded_record.rs` (`cargo test -p cesium-math --test seeded_record`) checks any native build against it, which is the one command for an x86_64 machine, and `scripts/math-vectors.mjs` checks a wasm32 build. This branch doesn't touch CI: CS-1813 edits the same `runtime` job, so it will add `math-cross-build.mjs --require-avx-fma` (which fails when pxfm's AVX and FMA paths didn't run) beside its own steps; `cargo test --workspace` there already runs the first. The landmarks include -1 and the infinities, and `pow(-1, ±infinity)` has a test.

What it found: pxfm's `pow(±0, y)` and `pow(±infinity, y)` differ by target, on 5 of 2,048 inputs of `pow`. Its odd-integer test is `y as i64 & 1` on aarch64 and on x86 built with SSE4.1 (all of Apple's x86_64 builds), which is wrong for 709.78 and for 1e300, and a bit test elsewhere (wasm32, default Linux and Windows x86_64), which is right. `pow(-0, 709.78)` gave -0 on arm64 and +0 on wasm32. Fixed: `elementary::pow` decides those cases itself, by IEEE 754 (a test, and a mutation check: without the guard the script fails on `pow` between arm64 and wasm32 and the SSE4.1-less x86_64 build). After it, all four builds agree bit for bit on all 81,920 results.

What holds so far, and what doesn't: native arm64, native x86_64 under Rosetta and wasm32 agree on those inputs. Rosetta reports no AVX or FMA, so x86_64's run-time paths (`exp`, `expm1`, `atan`, `atan2`, `cbrt` with AVX and FMA, and a static `+fma` build) haven't run. The second done-when's "x86_64 on a runner or the Windows machine, with the run cited" is open: No x86_64 CPU with AVX and FMA has run it (the script now says "AVX/FMA paths NOT exercised" when that is so). Result: partial; CS-1813's CI run or the owner's Windows machine closes it. The commands are below; cite the run here when they have. A difference there is a difference in pxfm's AVX and FMA paths, to explain, guard or state in CS-1643's claim.

On an x86_64 machine with AVX and FMA (the Windows laptop, in a checkout at or after this branch's merge, with rustup):

```bat
cd cesium-runtime
cargo test --offline --locked -p cesium-math --test seeded_record
cd ..
node cesium-runtime/scripts/math-cross-build.mjs --require-avx-fma
```
