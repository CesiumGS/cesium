---
id: CS-1038
title: Skips read as passes in the quoted evidence
kind: work
state: planned
created: 2026-11-22
project: CS-199
---

> **Proposal.** Source: the Fable evidence review (`fable-review-evidence.md`, finding 12), 2026-11-22. Severity: Important. Land before: alpha.1. **Items:** CS-57, CS-948. Decider: owner.

## Done when

- The gate script sets `CI=1` and compares vitest's JSON reporter totals with a checked-in expected skip list (test names and reasons); an unexpected skip fails. `test:data` prints which grids were absent and fails when a grid the diff's area needs is missing.
- The finding's evidence in the review is rechecked first, since the code may have moved.

## Note (2026-12-05, committed)

Committed into CS-1646 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
