---
id: CS-1053
title: Errors have no shared shape, and some thrown classes aren't exported
kind: work
state: planned
created: 2026-11-22
project: CS-437
needs: [CS-102]
---

> **Proposal.** Source: an outside review of the public API (2026-11-22), finding F8. Severity: Important. Land before: `NoRendererError` before alpha.1; the rule before beta.1. Decider: owner.

## Done when

- The API review (CS-102) sets one rule: which failures are typed, what a typed error carries (a stable `code`, and what to do), and that every class a public call can throw is exported. Export `NoRendererError` before alpha.1 either way.
- The problem is rechecked in the code first, since the code may have moved.

## Note (2026-12-05, committed)

Committed into CS-621 on the owner's word ("Inputs to the API review"), triaging waiting proposals. It's a public API change, so it needs the API review (CS-102): the review rules on it with the owner, and the build follows its answer.
