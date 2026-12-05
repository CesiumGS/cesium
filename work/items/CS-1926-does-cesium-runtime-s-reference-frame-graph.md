---
id: CS-1926
title: Does cesium-runtime's reference-frame graph carry non-rigid edges, and how far?
kind: decision
state: planned
created: 2026-12-05
project: CS-1648
decider: owner
needs: [CS-1935]
---

> **Source:** CS-1880's design, `docs/design/frames-graph-in-cesium-runtime.md`, relayed by orch-11. Section 11.3. Checked with `hitld rights who` (decider: owner) and `hitld precedent match` (no candidates) on 2026-12-05. Basis: blast radius and novelty.

## Question

CS-1880 asks for warps as non-rigid edges, exact on the CPU, in the graph. Built-in curvilinear kinds are declarative, and CS-1827 puts the projections in the runtime anyway; application curvilinear functions are 2.0's JavaScript parsed to its IR, and every GPU form is shader code, which never goes through the runtime (CS-1778). How far does the runtime's graph go? It decides whether `transform-graph.md`'s one graph spans the runtime and 2.0. The note's section 4.5.

## Options and recommendation

- **A:** rigid and affine edges only; curvilinear maps stay wholly 2.0's, layered over the runtime's graph. Each viewer that wants picks, measurements and accuracy through the built-in maps writes them again. CS-1932 is dropped.
- **B (recommended):** A, then the built-in curvilinear kinds as non-rigid edges evaluated on the CPU in the runtime after CS-1827, with their Jacobians and accuracy. An application's function stays a viewer's edge, which a route returns as a step for its viewer; every GPU form stays 2.0's. Costs: a route answer that isn't always a matrix; each kind's Jacobian and accuracy ported and checked (CS-1932); it waits on CS-1827.
- **C:** B, and the runtime takes application functions too, through an IR of its own: a second compiler or interpreter for 2.0's JavaScript subset in the runtime, kept in step with 2.0's IR, and a new parser of untrusted input under CS-1792.

The note recommends B: one implementation of the built-in maps for every viewer, no shader code in the runtime, and application functions stay where their language is.

## Answer

Open. Held for CS-1935.

## Note (2026-12-05, held)

Asked through the question tool, the owner first asked: "How does this interact with the wgpu stuff that lets the runtime execute trusted gpu code? And is JavaScript still the right IR here? Anything a bit more neutral?" Restated with B for the built-in kinds now and a design for application functions offered as the recommendation, the owner chose "Hold CS-1926 for that design". CS-1935 is that design. CS-1932 stays proposed.
