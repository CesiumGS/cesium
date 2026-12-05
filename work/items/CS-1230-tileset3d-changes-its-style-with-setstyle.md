---
id: CS-1230
title: "Tileset3D.setStyle swaps a style's runtime output: a literal-only change writes uniforms, a structural change rebuilds"
kind: work
state: planned
created: 2026-11-24
project: CS-10
needs: [CS-1459, CS-1644]
---

> **Proposal.** Source: CS-55's review (styles move onto Cesium IR), relayed by orch-11 (2026-11-24). Why now: a tileset's style can be set only at creation today. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- `Tileset3D.setStyle` swaps a style's cesium-runtime output. A change to literals only writes uniforms and builds no new module; a structural change rebuilds. A test covers each.
- It needs F4 (cesium-runtime's 1.x styling front end) once F4 is filed.

## Note (2026-11-28)

CS-55 closed without merging (the owner, 2026-11-28). This item now waits on CS-1459, which gives it its disposition under CS-1458.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the swap is of the runtime's output, not `FeatureStyle.update`.

## Note (2026-12-05, committed)

Committed into CS-417 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
