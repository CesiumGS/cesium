---
id: CS-268
title: "Style features on cesium-runtime's tree: tiles culled by interval `show`, legends, explicit color spaces"
kind: work
state: planned
created: 2026-11-13
project: CS-190
needs: [CS-1459, CS-1643]
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/styling-and-a-shared-ir.md`; `docs/design/colour-in-the-styling-language.md`, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. It also waits on CS-50, CS-55. Rough size: large, a project of its own. Decider: the owner. Filed: 2026-11-13.

## Done when

- Whole tiles are culled by evaluating a style's `show` over their property ranges, by interval evaluation on cesium-runtime's tree, with a test (CS-1231, merged here).
- Legends are derived by column evaluation on the tree.
- Styles take explicit color spaces in the `color(display-p3 …)` form.
- Its vectors become readback tests that a second viewer (CesiumJS 1.x) runs.
- It needs F3 (the private tree) once F3 is filed, not CS-50.

Detail: `docs/design/styling-and-a-shared-ir.md`; `docs/design/colour-in-the-styling-language.md`.

## Note (2026-11-28)

CS-55 closed without merging (the owner, 2026-11-28). This item now waits on CS-1459, which gives it its disposition under CS-1458.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): on the runtime's tree, taking CS-1231.

## Note (2026-12-04, alpha.1)

Committed into CS-1771 (cesium-runtime styling and shading: the later work) in alpha.1, on the owner's word, triaging proposals left waiting.
