---
id: CS-1069
title: Mesh indices are never checked against the vertex count
kind: work
state: planned
created: 2026-11-22
project: CS-191
---

> **Proposal.** Source: the Fable security review (`fable-review-security.md`, finding 8), 2026-11-22. Severity: Minor. Land before: beta.1. **One-way door:** no. **CS items:** CS-602. Decider: owner.

## Done when

- one pass for the maximum index in the worker; fail the tile with a named error.
- The finding's evidence in the review is rechecked first, since the code may have moved.

Seen again in CS-969's security review, 2026-11-24.

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
