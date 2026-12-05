---
id: CS-1037
title: A run counts as valid when its conditions weren't recorded
kind: work
state: planned
created: 2026-11-22
project: CS-199
---

> **Proposal.** Source: the Fable evidence review (`fable-review-evidence.md`, finding 9), 2026-11-22. Severity: Important. Land before: beta.1. **Items:** CS-404. Decider: owner.

## Done when

- Three states, not two: valid, warning, and "conditions unknown". A study's verdict needs at least the planned number of runs with known conditions, or it says "inconclusive: conditions unknown". Exclude a comparison run with no recorded baseline.
- The finding's evidence in the review is rechecked first, since the code may have moved.

## Note (2026-12-05, committed)

Committed into CS-484 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
