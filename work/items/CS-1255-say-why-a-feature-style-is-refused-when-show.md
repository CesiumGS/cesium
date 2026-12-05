---
id: CS-1255
title: Say why a feature style is refused when show and color together run out of vertex-stage slots
kind: work
state: planned
created: 2026-11-24
project: CS-10
---

> **Proposal.** Source: CS-55's review, relayed by orch-11 (2026-11-24). Why now: show and color share the vertex stage, which also carries the color's rgb slots, so 600 show numbers plus 200 colored rules are refused at 1,200 without saying why. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- The refusal names the vertex stage's shared slots, the count asked for, the limit, and how show and color each add to it, with a test on the example above.

## Note (2026-11-28)

CS-55 closed without merging (the owner, 2026-11-28). This item now waits on CS-1459, which gives it its disposition under CS-1458.

## Note (2026-11-29, the WGSL restructure)

Kept by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12). Its need on CS-1459, which came only through CS-55, is dropped.

## Note (2026-12-05, committed)

Committed into CS-418 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
