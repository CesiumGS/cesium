---
id: CS-1041
title: Source scans that pass when they find no files
kind: work
state: planned
created: 2026-11-22
project: CS-199
---

> **Proposal.** Source: the Fable evidence review (`fable-review-evidence.md`, finding 15), 2026-11-22. Severity: Minor. Land before: beta.1. **Items:** CS-835. Decider: owner.

## Done when

- One helper, `nonEmpty(files, what)`, used by every scan; add `.tsx`; make `repoPaths` cover `bench/**/*.mjs`.
- The finding's evidence in the review is rechecked first, since the code may have moved.

## Note (2026-12-05, committed)

Committed into CS-1646 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
