---
id: CS-1614
title: "Flake fixes from the sweep: the newly quarantined files pass under load and leave the quarantine"
kind: work
state: planned
created: 2026-11-29
project: CS-199
---

> **Planned** by the owner on 2026-11-29 ("i think both the flake fixes and a faster full suite, two items"), from CS-1605's flake sweep, which quarantined 17 files (about 393 tests) under the owner's "Everything the audit flags". This item fixes the files no other item owns; the rest are notes on their own items (CS-1509, CS-1491, CS-1510, CS-1533, CS-1515, CS-1528, CS-1570).

## Done when

Each file passes shuffled under the stress lane and leaves the quarantine (`AGENTS.md`'s list and `test/quarantine.ts`) in the same change:

- `test/terrainRefit.test.ts`: the 200 ms ceiling (line 292 when found) becomes a work count, or a ceiling ten times the loaded time.
- `test/dynoWorkAgents.test.ts`: the cache-age test passes a `now` function to `agentsReader` and advances it, instead of `maxAgeMs: 200` and a real sleep.
- `test/dynoRunLock.test.ts`: the wait notice resolves a promise from `onWait` that the test awaits, instead of a fixed 150 ms; the two-process test orders by its GOT and DONE lines only.
- `test/geometryBrep.test.ts`: a sized-down fixture, so it leaves HEAVY, or a generous limit with the reason.
- `test/viewOnBody.test.ts`: the load failure's cause is found from a failing run; if the stress lane shows none, it leaves the quarantine.

The quarantine entries that CS-1605's branch points at CS-1605 as a placeholder are re-pointed to this item, or to the owning item named in its notes.

## Note (2026-11-29, the guards stay)

The owner, in orch-11's session, asked what the six guard files test ("seems like they might be useless"), then chose "Keep guards, raise limits (Recommended)": seams, importBoundary, handbookData, packedChecks, internalMembers and dynoBin leave the quarantine in CS-1605's own change, with their time limits raised to hang guards well past a loaded run, so they keep gating. dynoBin is therefore out of this item.
