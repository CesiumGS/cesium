---
id: CS-1751
title: affectedTests.mjs starts npm without a shell on Windows, so its data-test step fails there
kind: work
state: planned
touches: [scripts/affectedTests.mjs, test]
created: 2026-12-04
project: CS-615
needs: [CS-1707]
---

> **Proposal.** Source: CS-1707's executor (2026-12-04), relayed by orch-11. Why: `scripts/affectedTests.mjs` starts `npm run test:data` with `spawn` and no shell. On Windows, npm is `npm.cmd`, so the start fails and a change under frames, time, crs or `test/data` can't run its data tests there. CS-1707 fixes the same pattern in the release scripts and packSet, so this reuses its helper. Size: small. Decider: the main session. Filed 2026-12-04.

## Done when

- `scripts/affectedTests.mjs` starts npm, and any other command it spawns by a bare name, through the same helper CS-1707 uses in `scripts/release/`, so it runs on Windows and macOS alike.
- A test covers the Windows path with a fake platform and a fake spawn: the data step starts `npm` through the helper and passes its arguments through unchanged.
- On macOS, `node scripts/affectedTests.mjs --plan` and a run with a data change behave as before.

## Note (2026-12-05, committed)

Committed into CS-1646 on the owner's word, triaging proposals: "Commit all five (Recommended)".
