---
id: CS-1562
title: "HostContent: an in-memory content kind for application geometry"
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-554, CS-102]
---

> **Proposal** (CS-686). Source: CS-572's scene-model design, relayed by orch-11 on 2026-11-29. Decider: the owner, since it's a new public content kind.

## Done when

- An in-memory content kind, `HostContent`, lets an application add its own geometry as content, with feature IDs, picks and styles like any other content.
- It goes through the content-source seam (CS-554) and the API review (CS-102).

## Note (2026-12-05, committed)

Committed into CS-560 on the owner's word, triaging proposals: "Commit all four (Recommended)". Its public shape goes through the API review (CS-102).
