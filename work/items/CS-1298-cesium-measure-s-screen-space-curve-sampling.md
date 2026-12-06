---
id: CS-1298
title: @cesium/measure's screen-space curve sampling and the Viewer's screen-space error probe go through the projection matrix
kind: work
state: planned
created: 2026-11-24
project: CS-191
needs: [CS-1117]
---

> **Proposal.** Source: CS-1117's report (a general projective camera), relayed by orch-11's report audit (2026-11-24). Why now: both still compute screen-space size with a perspective formula, so they go wrong under an orthographic or off-axis view. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- `@cesium/measure`'s screen-space curve sampling takes its pixel size from the view's projection matrix.
- The Viewer's screen-space error probe does the same.
- Tests under an orthographic and an off-axis projection agree with a reference.

## Note (2026-12-05, committed)

Committed into CS-1160 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.

## Note (2026-12-05, from CS-218's fix round)

`@cesium/measure`'s `ScreenScale` refuses a vertical field of view of 0 by name, so an orthographic view can't sample curves by pixels yet. CS-218's fix round proposed a pixel-size form of `ScreenScale`. That is this item's first done-when line (the pixel size taken from the view's projection matrix), so it is noted here rather than filed apart.
