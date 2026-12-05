---
id: CS-1793
title: "Design: cesium-runtime's output stays renderer-agnostic, with style evaluation and label collision needing no viewer-specific shader code in the runtime"
kind: work
state: done
created: 2026-12-04
project: CS-1648
needs: [CS-1643]
claimed_by: orch-11-CS-1793
---

> **Proposal.** Source: the owner, 2026-12-05. Asked whether cesium-runtime may still write WGSL compute kernels for 2.0's GPU (style evaluation, label collision) from declarative styles, the owner answered: "yes, generated kernels OK, though we should explore architectures that don't require that, if possible, so any viewer specific code doesn't live in the runtime...ideally the output of the runtime is renderer agnostic". Size: medium (a design). Decider: owner. Filed 2026-12-05.

## Done when

- A design note in `docs/design/` lays out architectures in which cesium-runtime's output is renderer-agnostic: no WGSL, GLSL or other viewer-specific code is written by the runtime for a renderer, while style evaluation and label collision stay fast on the GPU where a viewer has one.
- It covers at least: the runtime handing a renderer-neutral plan (expression tree or bytecode plus data layouts) that each viewer turns into its own kernels; CPU evaluation in the runtime with results as columns; and today's generated WGSL as the baseline. For each: cost measured or cited in Dyno (per-tick style evaluation and collision on a large scene), what each viewer must implement, and the security boundary.
- It covers the owner's direction (2026-12-05): "perhaps this is where the runtime needs hooks for the viewers to be able to tie into the runtime to create its own kernels, etc." So it designs hooks: extension points where a viewer registers its own kernel generator or executor for the runtime's renderer-neutral plan, so viewer-specific code lives in the viewer, not in the runtime, with the runtime's CPU path as the fallback when a viewer registers none.
- Options with a recommendation come back as decision items. Until decided, the runtime's generated WGSL kernels for 2.0 stay allowed (the owner, 2026-12-05).

## Note (2026-12-05, committed)

Committed by the owner ("Yes, that order"): it runs in parallel with the tile pipeline (CS-1794, CS-1649, CS-1795), using CS-1643's tree and evaluator. CS-1325 (GPU kernels) and CS-1327 (label collision on the GPU) wait on its decisions. In CS-1650 (alpha.1).

## Note (2026-12-05, the design)

The design is `docs/design/renderer-agnostic-output.md`. It lays out four architectures for style evaluation: C, today's generated WGSL (the baseline); B, CPU evaluation in the runtime with results as columns and a fixed menu of stage functions; A, a versioned, renderer-neutral plan that each GPU viewer's hook turns into its own kernels, with the runtime's CPU path as the fallback; and D, the same plan as data for a fixed interpreter kernel in each viewer. It designs the hooks as a declaration in the viewer's capabilities (`cr_viewer_caps`) plus a registry of executors in the viewer, so nothing calls back across the boundary, and says who validates a plan (the runtime, then each hook, then each viewer's checks on what it writes). It finds that label collision needs no generated code under any option: it is one algorithm whose style-dependent parts are data, so the runtime owns its specification, layouts, CPU form and vectors, and each viewer writes one fixed kernel.

Recommended: A, with D as a second kind of hook behind a spike, and collision as a fixed kernel per viewer. A and D amend in part CS-1458 A and CS-1539 A: each published plan version pins the meanings of the ops it carries, so a formula change becomes a plan version change and outside hooks re-certify. Three decisions go to the owner (section 10: the architecture; collision as a fixed kernel; where 2.0's WGSL generator lives), and six build items and the rescopes of CS-1325, CS-1327 and CS-1328 to the main session (section 11); collision needs no new item, since CS-1327 is rescoped in place and needs CS-1328's reference vectors. No instrument measures style evaluation or collision on a large scene yet; build item 1 is that instrument, and the cost table says "can't tell" where it would answer. Until the owner decides, the runtime's generated WGSL kernels for 2.0 stay allowed.
