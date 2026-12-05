---
id: CS-1055
title: In-place writes are 139 public members, and the review hasn't yet designed them
kind: work
state: planned
created: 2026-11-22
project: CS-437
needs: [CS-102]
---

> **Proposal.** Source: an outside review of the public API (2026-11-22), finding F10. Severity: Important. Land before: beta.1. Decider: owner.

## Done when

- The API review (CS-102) settles the in-place writes' design early, before names: it decides the vector type of the whole API.
- The problem is rechecked in the code first, since the code may have moved.

## Note (2026-12-05, committed)

Committed into CS-420 on the owner's word ("Inputs to the API review"), triaging waiting proposals. It's a public API change, so it needs the API review (CS-102): the review rules on it with the owner, and the build follows its answer.
