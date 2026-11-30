---
id: CS-1463
title: "Spike: a CPU interpreter for Slang styles' discrete functions, by columns, against GPU readback"
kind: work
state: dropped
reason: "Superseded by CS-1671 (the owner, 2026-11-30): styling is declarative, so no Slang style needs a CPU interpreter."
touches: [cesium-runtime, spikes, bench]
created: 2026-11-27
project: CS-10
needs: [CS-1462]
---

> **Committed by the owner (2026-11-28), through CS-1462:** "A, spike first". This is a spike, a decision tool: its page states the data, the settings, the costs and the decision asked.

## Done when

- **The interpreter.** A prototype in cesium-runtime evaluates a Slang style's discrete functions (show, filter, class) on the CPU, by columns over a feature table. It reads the style's WGSL through naga's IR, and covers the pure subset (scalars and vectors, arithmetic, comparisons, `select`, the math built-ins, bounded loops), refusing anything else with a diagnostic that names the construct.
- **Agreement.** For the same style and features, the interpreter's results match the GPU's for discrete outputs on the test set, or every difference is explained. This feeds CS-1414.
- **Measured in Dyno, cited by run ID:**
  - the interpreter's added WebAssembly size, beside naga's;
  - its time per tile on a large feature table (thousands of features and several properties);
  - for comparison, the GPU path's time to answer the same show and filter question with a compute pass and readback.
- **Cases:** at least three Slang styles, written for the spike: a data-driven filter, a class lookup by ranges, and a style with a bounded loop.
- **The answer:** whether A holds, which constructs the subset needs next, and what falls back to the GPU. Decisions for the owner come back as decision items.
- **Nothing ships:** the spike's code stays on its branch unless the owner says otherwise. A changeset isn't needed beyond an empty one.
