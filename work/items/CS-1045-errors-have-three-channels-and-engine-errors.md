---
id: CS-1045
title: Errors have three channels, and Engine.errors can't say which source failed
kind: work
state: planned
created: 2026-11-22
project: CS-191
needs: [CS-102]
---

> **Proposal.** Source: an outside review of the seams (2026-11-22), finding 10. Severity: Important. Land before: beta.1. Decider: owner.

## Done when

- before the API review, add kinds for sources (`"source"`, and one for requests and credentials), and give an error optional structured fields: the content's ID and the content key. Say in one place which failures go to `Engine.errors` and which come back to the caller.
- The problem is rechecked in the code first, since the code may have moved.

## Note (2026-12-05, committed)

Committed into CS-560 on the owner's word ("Inputs to the API review"), triaging waiting proposals. It's a public API change, so it needs the API review (CS-102): the review rules on it with the owner, and the build follows its answer.
