---
id: CS-1642
title: Measure WESL's JavaScript linker against the shader module, in Dyno
kind: work
state: planned
created: 2026-11-29
project: CS-10
needs: [CS-1459]
---

## Done when

- Dyno measures WESL's JavaScript linker against the engine's shader module, by section 7's criteria in `docs/design/wgsl-input.md`.
- The result goes to the owner as a decision on linking at run time.

## Notes

From the WGSL restructure's follow-ups (docs/design/wgsl-input.md §13, F2), filed on 2026-11-29 in the IR sweep the owner asked for ("we decided against cesium IR, do a sweep of all open items").

Not decided here: whether the engine adopts the linker; that is the owner's call on the result.
