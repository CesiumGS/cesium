---
id: CS-1571
title: "Dyno's store: case-insensitive blob exclusion, a handler-level test, and a comment fix"
kind: work
state: planned
created: 2026-11-29
project: CS-389
---

> **Proposal** (CS-686). Source: CS-734's scoped check, relayed by orch-11 on 2026-11-29. Why: defense in depth, since the store already serves the same data. Size: small. Decider: the executor.

## Done when

- Dyno's store exclusion compares paths case-folded on macOS and Windows (or by real path), so a case variant of the store's blob folder isn't served raw.
- A test exercises the static file handler itself, not only the exclusion predicate.
- `planTriage`'s comment about equal timestamps matches the code, which applies them.

## Note (2026-12-05, committed)

Committed into CS-485 on the owner's word, triaging proposals: "Commit all five (Recommended)".
