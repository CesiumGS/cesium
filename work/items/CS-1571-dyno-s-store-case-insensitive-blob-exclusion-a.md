---
id: CS-1571
title: "Dyno's store: case-insensitive blob exclusion, a handler-level test, and a comment fix"
kind: work
state: done
created: 2026-11-29
project: CS-389
claimed_by: orch-11-CS-1571
---

> **Proposal** (CS-686). Source: CS-734's scoped check, relayed by orch-11 on 2026-11-29. Why: defense in depth, since the store already serves the same data. Size: small. Decider: the executor.

## Done when

- Dyno's store exclusion compares paths case-folded on macOS and Windows (or by real path), so a case variant of the store's blob folder isn't served raw.
- A test exercises the static file handler itself, not only the exclusion predicate.
- `planTriage`'s comment about equal timestamps matches the code, which applies them.

The dev server's static handler checks the file's real path (`realpathSync.native`), so Unicode case folding and symlinks can't reach the store. `DEV_HTTPS` with `--host 0.0.0.0` widens who can reach the dev server, so this fix matters there too.

## Note (2026-12-05, committed)

Committed into CS-485 on the owner's word, triaging proposals: "Commit all five (Recommended)".
