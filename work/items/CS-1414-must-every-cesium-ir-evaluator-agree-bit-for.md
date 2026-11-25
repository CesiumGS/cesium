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

## Answer

Open.
