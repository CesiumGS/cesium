---
id: CS-1035
title: The bundle check passes on any dist/ that exists, and its "absent" checks have no control
kind: work
state: planned
created: 2026-11-22
project: CS-199
---

> **Proposal.** Source: the Fable evidence review (`fable-review-evidence.md`, finding 7), 2026-11-22. Severity: Important. Land before: alpha.1. **Items:** CS-928, CS-612. Decider: owner.

## Done when

- Have the build write `dist/.build.json` (a hash of the package's `src/` and the commit); `checkBundle` recomputes the hash and exits 2 on a mismatch. Add controls: the series and "DAF/SPK" must be found in a lazy chunk of the globe page; `RENDERER_MODULES` must match at least one module of the globe page; fail with "can no longer tell" otherwise.
- The finding's evidence in the review is rechecked first, since the code may have moved.

## Note (2026-12-05, committed)

Committed into CS-486 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
