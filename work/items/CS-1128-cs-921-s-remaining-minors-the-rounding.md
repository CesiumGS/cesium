---
id: CS-1128
title: "CS-921's remaining minors: the rounding assumption, overflow wording, the wide floor, the tie note and the corridor budget"
kind: work
state: planned
created: 2026-11-23
project: CS-17
needs: [CS-921]
---

> **Proposal.** Source: CS-921's last Opus review (2026-11-23). None is Important. Size: small. Decider: owner. Filed 2026-11-23.

## Done when

- `centerTerm.ts`'s header states round-to-nearest for the i32-to-f32 conversion as a platform assumption, since WGSL allows either neighbor. The product guard's 512-unit band holds either way.
- The header says that "falls back only on overflow" means any partial sum overflowing, not only the final term, within the wide bound.
- The wide floor is tightened toward 0.1 after a sweep of the seeds. It's 0.05 today, against a measured worst of 0.131.
- The tie note moves to where the off-by-one whole unit actually happens, for example an eye at −647,483,647.5.
- The corridor's size budget (39,500 characters) is re-measured when the next helper lands.
- Round 3's generator caps and its text-tied `wide` lines are closed as settled by round 5.

## Note (2026-11-29, the WGSL restructure)

Re-homed from CS-10 to CS-17 on 2026-11-29 by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): it is route-compiler work, and the route compiler keeps its private TypeScript IR (CS-1535 C). Its GLSL half stays: routes keep their own GLSL (section 5.2).

## Note (2026-12-05, committed)

Committed into CS-417 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
