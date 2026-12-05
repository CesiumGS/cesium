---
id: CS-1061
title: One render bundle per world is recorded again on every draw change
kind: work
state: planned
created: 2026-11-22
project: CS-195
---

> **Proposal.** Source: an outside review of performance (2026-11-22), finding F4. Severity: Important. Land before: beta.1 for the sweep; 2.0.0 for the change. Decider: owner.

## Done when

- Measure first: a churn sweep in Dyno (resident batches from 500 to 20,000, one draw added per tick) reporting CPU ms and allocated bytes. Then record bundles per slab or per fixed chunk of batches so a change re-records one chunk, and update the batch table by changed rows as the other tables do. Fold the derived kinds lazily (most views need two or three).
- The problem is rechecked in the code first, since the code may have moved.

## Note (2026-12-05, committed)

Committed into CS-484 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
