---
id: CS-1784
title: What a source's put retains is charged to the shared memory budget as the engine measures it (CS-1406 A)
kind: work
state: planned
created: 2026-12-04
project: CS-191
needs: [CS-1512, CS-1406]
---

> **Proposal.** Source: CS-1512's Opus review (2026-12-05), relayed by orch-11. Why: CS-1406's answer (A) says the engine charges what it holds as it measures it: bytes copied in at `put`, and measured GPU bytes for uploads, with `settle` only for memory the source holds itself, capped at its `want`. CS-1512 gives every inlet one byte unit, but nothing yet charges what a `put` retains to the shared budget. Size: small. Decider: the main session. Filed 2026-12-05.

## Done when

- Every inlet's `put` charges the bytes the engine retains, in CS-1512's byte unit, to the source's share of the shared memory budget, and a `remove` returns them.
- `settle` charges only memory the source holds itself, capped at its `want`.
- A test puts and removes content through a source and reads the budget back: each charge matches the retained bytes, and a source that settles more than its `want` is capped.

## Note (2026-12-05, committed)

Committed into CS-560 on the owner's word, triaging proposals: "Commit all five (Recommended)".
