---
id: CS-1241
title: Re-measure the handbook's timings that CS-1027 turned into words
kind: work
state: planned
created: 2026-11-24
project: CS-389
needs: [CS-1027]
---

> **Proposal.** Source: CS-1027's fix round 2 (`report-CS-1027-fix2.md` in the orchestrator's folder, under "For the chief of staff: figures to re-measure"), relayed by orch-11 (2026-11-24). Why now: CS-1027 removed every timing without a run ID from nine tabs. Each one needs a Dyno run before it comes back as a number. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- Each figure in that list is measured in Dyno, and comes back to its tab with its run ID, or stays words with a reason. The list covers B-reps (5), GPU tessellation (5), Transform graph (4), Rendering (4), Clipping (2), Shading (1), Shadows (3), Selection and Spec extensions.
- CS-1027's guard test is updated for each number that comes back.

## Note (2026-12-05, committed)

Committed into CS-484 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
