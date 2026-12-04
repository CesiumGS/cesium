---
id: CS-1414
title: Must cesium-runtime's CPU evaluators agree bit for bit on transcendental functions?
kind: decision
state: done
created: 2026-11-25
project: CS-10
needs: []
decider: owner
answer: "Bit for bit, pxfm (Recommended): Every CPU evaluator correctly rounded via pxfm (a new, pinned Rust dependency, license checked); CORE-MATH as the test oracle; the GPU stays free."
answered_at: 2026-12-04T20:40:48Z
answered_via: question-tool
answered_by: owner
---

## Question

Must every CPU evaluator of Cesium IR (the Rust reference, natively and as WebAssembly, and the TypeScript evaluator) agree bit for bit on transcendental functions? A style's show or filter that compares a transcendental against a threshold can flip between a baked tile and the live path, so something does read the guarantee. Raised by CS-1407; the options are in `docs/design/ir-composition.md`, section 11.

## Options and recommendation

The options are in section 11 (A, B and C), including one pinned, pure-Rust math library as a new dependency. No recommendation: the owner asked for a measurement spike and external examples first, and this decision waits on the spike's report.

## Another option, per operation (the owner, 2026-11-25)

The owner asked whether PTX had lessons for the IR, and agreed to add this option. PTX writes a precision contract into each instruction (`sin.approx.f32` is explicitly approximate, and rounding modes and flush-to-zero are per instruction) rather than making one global choice. Cesium IR could do the same, with each transcendental call declaring one of three contracts:

- **Correctly rounded:** bit-identical across every evaluator, by construction. For a style's show or filter that compares against a threshold, and anything baked.
- **Bounded:** within a stated number of units in the last place.
- **Approximate:** fastest, for visual-only work such as a shader's color ramp.

A baked result records the contract each operation used (CS-1420). The decision then becomes which contract is the default where, with the spike (CS-1413) reporting each contract's cost.

## Answer

Bit for bit on the CPU through pxfm, in the front matter (asked 2026-12-04 with CS-1413's findings). F3's single module for transcendentals routes through pxfm instead of Rust's own `f64` functions; pxfm's license and maintenance are checked before it's added, and CORE-MATH stays the test oracle.

## Note (2026-11-28)

CS-1413 closed without merging (the owner, 2026-11-28). This decision no longer waits on CS-1413: its findings are recorded below.

## Note (2026-11-28): CS-1413's findings

CS-1413's spike was closed without merging (its branch `hitld/CS-1413-bitforbit-spike` keeps `spikes/bitForBit/README.md`). In Dyno runs 2026-11-26T01-12-13-855Z-apple-metal-3 and 2026-11-26T01-23-16-343Z-apple-metal-3, on an Apple M2:

- Today's CPU evaluators already disagree, and threshold tests flip between them. The TypeScript evaluator under Node 24 and under Edge 158 disagrees on 5.4 % of binary64 points. A native and a WebAssembly bake with platform math disagree on 12.6 %. For example, `exp(log(3))` is 3.0000000000000004 under one and 2.9999999999999996 under the other.
- pxfm was bit for bit with CORE-MATH on every point, natively and in WebAssembly. It costs about what libm does natively, and up to about 6 times Math in WebAssembly in binary64 (pow). CORE-MATH costs 4 to 57 times Math in WebAssembly.
- The spike recommended A: bit for bit on the CPU, with pxfm as the one library and CORE-MATH as the test oracle.

The question still stands under CS-1458 and CS-1462, now between cesium-runtime's CPU builds: native for Cesium Native and WebAssembly for the browser, including CS-1463's interpreter. GPU and CPU need not agree on discrete results, since those go to the GPU as tables.

## Note (2026-11-29, the WGSL restructure)

Retitled (CS-1539 A retires "Cesium IR"); the Question text above is unchanged. The WGSL restructure keeps this decision, reworded (docs/design/wgsl-input.md §12.3): it is now between cesium-runtime's native and WebAssembly builds and CS-1463's interpreter. Its options need restating in a merged file, since `ir-composition.md` never merged. Until it is answered, F3 routes every transcendental through one module with Rust's own `f64` functions (section 12.6).
