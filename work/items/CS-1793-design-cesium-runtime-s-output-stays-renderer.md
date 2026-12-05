---
id: CS-1793
title: "Design: cesium-runtime's output stays renderer-agnostic, with style evaluation and label collision needing no viewer-specific shader code in the runtime"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1643]
---

> **Proposal.** Source: the owner, 2026-12-05. Asked whether cesium-runtime may still write WGSL compute kernels for 2.0's GPU (style evaluation, label collision) from declarative styles, the owner answered: "yes, generated kernels OK, though we should explore architectures that don't require that, if possible, so any viewer specific code doesn't live in the runtime...ideally the output of the runtime is renderer agnostic". Size: medium (a design). Decider: owner. Filed 2026-12-05.

## Done when

- A design note in `docs/design/` lays out architectures in which cesium-runtime's output is renderer-agnostic: no WGSL, GLSL or other viewer-specific code is written by the runtime for a renderer, while style evaluation and label collision stay fast on the GPU where a viewer has one.
- It covers at least: the runtime handing a renderer-neutral plan (expression tree or bytecode plus data layouts) that each viewer turns into its own kernels; CPU evaluation in the runtime with results as columns; and today's generated WGSL as the baseline. For each: cost measured or cited in Dyno (per-tick style evaluation and collision on a large scene), what each viewer must implement, and the security boundary.
- It covers the owner's direction (2026-12-05): "perhaps this is where the runtime needs hooks for the viewers to be able to tie into the runtime to create its own kernels, etc." So it designs hooks: extension points where a viewer registers its own kernel generator or executor for the runtime's renderer-neutral plan, so viewer-specific code lives in the viewer, not in the runtime, with the runtime's CPU path as the fallback when a viewer registers none.
- Options with a recommendation come back as decision items. Until decided, the runtime's generated WGSL kernels for 2.0 stay allowed (the owner, 2026-12-05).

## Note (2026-12-05, committed)

Committed by the owner ("Yes, that order"): it runs in parallel with the tile pipeline (CS-1794, CS-1649, CS-1795), using CS-1643's tree and evaluator. CS-1325 (GPU kernels) and CS-1327 (label collision on the GPU) wait on its decisions. In CS-1650 (alpha.1).
