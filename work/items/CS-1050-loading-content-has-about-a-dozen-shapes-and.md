---
id: CS-1050
title: Loading content has about a dozen shapes, and the content-source seam replaces most of them
kind: work
state: planned
created: 2026-11-22
project: CS-437
needs: [CS-102]
---

> **Proposal.** Source: an outside review of the public API (2026-11-22), finding F4. Severity: Important. Land before: beta.1. Decider: owner.

## Done when

- The API review (CS-102) settles one loading story once CS-847's types exist, and marks the calls it replaces for removal before beta.1, not deprecation after.
- The problem is rechecked in the code first, since the code may have moved.

## Note (2026-12-05, committed)

Committed into CS-560 on the owner's word ("Inputs to the API review"), triaging waiting proposals. It's a public API change, so it needs the API review (CS-102): the review rules on it with the owner, and the build follows its answer.
