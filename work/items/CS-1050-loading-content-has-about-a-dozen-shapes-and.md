---
id: CS-1050
title: Loading content has about a dozen shapes, and the content-source seam replaces most of them
kind: work
state: planned
created: 2026-11-22
project: CS-437
needs: [CS-102]
---

> **Proposal.** Source: the Fable api review (`fable-review-api.md`, finding F4), 2026-11-22. Severity: Important. Land before: beta.1. Decider: owner.

## Done when

- The review settles one loading story once CS-847's types exist, and marks the calls it replaces for removal before beta.1, not deprecation after.
- The finding's evidence in the review is rechecked first, since the code may have moved.

## Note (2026-12-05, committed)

Committed into CS-560 on the owner's word ("Inputs to the API review"), triaging waiting proposals. It's a public API change, so it needs the API review (CS-102): the review rules on it with the owner, and the build follows its answer.
