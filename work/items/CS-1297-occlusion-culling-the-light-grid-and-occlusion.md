---
id: CS-1297
title: Occlusion culling, the light grid and occlusion feedback for views whose rays don't meet at one eye point
kind: work
state: done
created: 2026-11-24
project: CS-191
needs: [CS-1117]
claimed_by: orch-11-CS-1297
---

> **Proposal.** Source: CS-1117's report (a general projective camera), relayed by orch-11's report audit (2026-11-24). Why now: CS-1117 derives level of detail, culling, picking and depth from the matrix, but occlusion culling, the light grid and occlusion feedback still assume rays that meet at one eye point; CS-218 would ship an orthographic view on top of them. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- Occlusion culling, the light grid and occlusion feedback work for views whose rays don't meet at one eye point, derived from the projection matrix with no branch on a projection kind.
- Tests with an orthographic and an off-axis projection show the same culled set and the same lighting as a reference.
- CS-218 (the orthographic camera) can ship on them.

## Note (2026-12-05, committed)

Committed into CS-1160 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
