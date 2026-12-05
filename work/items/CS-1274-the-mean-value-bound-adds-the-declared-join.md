---
id: CS-1274
title: The mean-value bound adds the declared join tolerance, and GLSL's `d<n>` declarations are checked
kind: work
state: planned
created: 2026-11-24
project: CS-17
needs: [CS-56]
---

> **Proposal.** Source: CS-56's review, relayed by orch-11 (2026-11-24). Why: the mean-value bound assumes exact continuity at row joins, but rows join within a declared tolerance (1 µm today). The naga test checks WGSL's declarations, but nothing checks GLSL's `d<n>` declarations. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- The bound adds the declared join tolerance to ρ at each join a box crosses, or the documentation states that it doesn't, with the size of the gap.
- A test checks GLSL's `d<n>` declarations as the naga test checks WGSL's.

## Note (2026-11-29, the WGSL restructure)

Re-homed from CS-10 to CS-17 on 2026-11-29 by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): it is route-compiler work, and the route compiler keeps its private TypeScript IR (CS-1535 C).

## Note (2026-12-05, committed)

Committed into CS-417 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
