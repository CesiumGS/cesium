---
id: CS-1414
title: Must every Cesium IR evaluator agree bit for bit on transcendental functions?
kind: decision
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1413]
decider: owner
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

Open.
