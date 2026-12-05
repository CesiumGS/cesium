---
id: CS-1784
title: What a source's put retains is charged to the shared memory budget as the engine measures it (CS-1406 A)
kind: work
state: done
created: 2026-12-04
project: CS-191
needs: [CS-1512, CS-1406]
claimed_by: orch-11-CS-1784
---

> **Proposal.** Source: CS-1512's Opus review (2026-12-05), relayed by orch-11. Why: CS-1406's answer (A) says the engine charges what it holds as it measures it: bytes copied in at `put`, and measured GPU bytes for uploads, with `settle` only for memory the source holds itself, capped at its `want`. CS-1512 gives every inlet one byte unit, but nothing yet charges what a `put` retains to the shared budget. Size: small. Decider: the main session. Filed 2026-12-05.

## Done when

- Every inlet's `put` charges the bytes the engine retains, in CS-1512's byte unit, to the source's share of the shared memory budget, and a `remove` returns them.
- `settle` charges only memory the source holds itself, capped at its `want`.
- A test puts and removes content through a source and reads the budget back: each charge matches the retained bytes, and a source that settles more than its `want` is capped.

## Note (2026-12-05, committed)

Committed into CS-560 on the owner's word, triaging proposals: "Commit all five (Recommended)".

## Owner's answers (2026-12-05)

- CS-1887 A: `settle(key)` with no size counts 0. A source that says nothing holds nothing of its own, and what it put is counted once, as measured.
- CS-1888 A: confirmed as is. `release` frees the source's own memory but not the rows it put, and a put over the shared budget throws.

## Question for the owner (2026-12-05, revised after review)

A decision on a default. Under CS-1406 A, what a source puts is charged as the engine measures it, and `settle` counts only the source's own memory, at most its want's bytes. A source that puts rows and then settles their key counts them twice until it releases the key: once at the put, and again at the settle. That happens two ways. `settle(key)` with no size counts its want's bytes; the sample fixture does this (`test/fixtures/sources/sampleKind.ts`). And `settle(key, bytes)` at the size of what it put, as the old contract asked, counts those bytes, capped at its want's.

- A) A settle with no size counts 0, so a source that says nothing holds nothing of its own.
- B) Keep the want's bytes: today's behavior, and what this branch does.
- C) Require a size.

A fixes only the no-size case. A source that settles at the size of what it put still double-counts under A, B or C; only the source can fix that, by settling at 0 or at what it holds itself, and the changeset and `docs/design/trust-boundary.md` tell it so. Recommended: A.

## Result

What a put retains is charged to the shared memory budget as the engine measures it. `settle(key)` with no size counts 0 (CS-1887 A), a settle with a size counts it, at most the want's bytes, and `release` frees that but not the rows put (CS-1888 A). Docs (`docs/design/trust-boundary.md`, TSDoc, the inlet table) and the changeset say so; a test covers a source that puts and settles with no size.
