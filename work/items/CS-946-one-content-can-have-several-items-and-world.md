---
id: CS-946
title: One content can have several items, and World.items lists content items
kind: work
state: planned
created: 2026-11-22
project: CS-191
needs: [CS-847, CS-102]
---

> **Proposal.** Source: CS-847's report (2026-11-22). Why: CS-831's editing design needs it once the seam's core lands. Size: medium. Decider: owner. Filed 2026-11-22.

## Done when

- One content can have several items, each with its own placement and options.
- `World.items` lists content items as well as scene items.
- Tests add two items of one content and remove one.

## Note (2026-12-05, committed)

Committed into CS-420 on the owner's word ("Inputs to the API review"), triaging waiting proposals. It's a public API change, so it needs the API review (CS-102): the review rules on it with the owner, and the build follows its answer.
