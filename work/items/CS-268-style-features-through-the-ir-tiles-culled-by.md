---
id: CS-268
title: "Style features through the IR: tiles culled by interval `show`, legends, explicit colour spaces"
kind: work
state: proposed
created: 2026-11-13
project: CS-190
needs: [CS-50, CS-1459]
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/styling-and-a-shared-ir.md`; `docs/design/colour-in-the-styling-language.md`, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. It also waits on CS-50, CS-55. Rough size: large, a project of its own. Decider: the owner. Filed: 2026-11-13.

## Done when

Whole tiles culled by evaluating `show` over their property ranges, legends derived by evaluation, and `color(display-p3 …)`-style explicit colour spaces in styles; conformance vectors that a second implementation can run.

Detail: `docs/design/styling-and-a-shared-ir.md`; `docs/design/colour-in-the-styling-language.md`.

## Note (2026-11-28)

CS-55 closed without merging (the owner, 2026-11-28). This item now waits on CS-1459, which gives it its disposition under CS-1458.
