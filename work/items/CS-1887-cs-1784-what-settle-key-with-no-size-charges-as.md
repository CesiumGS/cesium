---
id: CS-1887
title: "CS-1784: what settle(key) with no size charges as a source's own memory"
kind: decision
state: done
created: 2026-12-05
project: CS-191
decider: owner
answer: "A: count 0 (Recommended): settle(key) with no size counts 0; what a source put is counted once, as the engine measures it"
answered_at: 2026-12-05T16:31:59Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1784 charges what a source's put retains to the shared memory budget, as the engine measures it (CS-1406 A). One default is left to you: when a source calls settle(key) with no size, how much of its own memory does the engine count? Today it counts the want's bytes, which under CS-1406 A double-counts a source that puts rows and then settles without a size (the sample fixture does this). It comes to you because it changes a documented default of the experimental source API.

Branch hitld/CS-1784-put-retained-budget (5544a1475e), green in merge train CCCCC (full suite) on 2026-12-05 after review. It changes packages/core/src/source (budget, sinks, inlets, runtime, models, types), packages/core/src/boundary (copyIn, schema) and docs/design/trust-boundary.md. The budget's size doesn't change (1 GiB by default). The branch implements B, today's behavior; A or C is a small round before the merge.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Count nothing by default: settle(key) with no size counts 0: a source that says nothing holds nothing of its own, and what it put is counted once, as measured.
- B. B. Keep counting the want's bytes: Today's default stays; a source that puts and then settles without a size is counted twice, up to its want.
- C. C. Require a size: settle(key) without a size throws; every source states what it holds.

Recommended: A. Count nothing by default. Under CS-1406 A the engine measures what it holds, so the default shouldn't guess; A removes the double count without making every source state a size.

If unanswered by 2026-12-07T12:00:00Z: B. Keep counting the want's bytes.

## Answer

The owner chose A through the question tool on 2026-12-05: CS-1784 takes a small round before its merge.
