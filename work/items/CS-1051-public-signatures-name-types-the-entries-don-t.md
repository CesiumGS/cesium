---
id: CS-1051
title: Public signatures name types the entries don't export, and nothing checks for it
kind: work
state: planned
created: 2026-11-22
project: CS-437
---

> **Proposal.** Source: the Fable api review (`fable-review-api.md`, finding F5), 2026-11-22. Severity: Important. Land before: alpha.1 for the check; the names with the review. Decider: owner.

## Done when

- Add a forgotten-export check to `scripts/surfaceMap.mjs` (API Extractor calls it `ae-forgotten-export`): every type a public signature names is exported or the check fails by name. Give inline option types names.
- The finding's evidence in the review is rechecked first, since the code may have moved.

## Note (2026-12-05, committed)

Committed into CS-420 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
