---
id: CS-1412
title: "Uniform literals become FeatureStyle's default: styleParity through the IR, styleCost updated"
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-55, CS-1243]
---

> **Committed by the owner (2026-11-25), through CS-1243: "Yes, flip the default (Recommended)".** Style literals become uniforms by default, so changing a number in a style doesn't compile a new shader. CS-55 made uniform mode opt-in (`literals: "uniform"`) to keep three frozen style tests passing unchanged; this item changes those tests.

## Done when

- `FeatureStyle` and `Tileset3D` styles use uniform literals by default; `literals: "inline"` stays only if a test or an example still needs it, named in the changeset.
- styleParity evaluates through the IR (or `evaluate`) instead of reading WGSL text as JavaScript, and styleCost expects a changed literal to compile no new module.
- The tileset Lab suite matches its baseline, cited by run ID.
