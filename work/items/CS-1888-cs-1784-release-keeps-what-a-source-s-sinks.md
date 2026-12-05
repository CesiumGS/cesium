---
id: CS-1888
title: "CS-1784: release keeps what a source's sinks hold, and a put can throw on a full budget"
kind: decision
state: planned
created: 2026-12-05
project: CS-191
decider: owner
---

## Question

CS-1784 follows CS-1406 A in two ways that sources will notice. First, release(key) no longer frees what the source's sinks hold, because rows already put belong to the engine's measured charge. Second, a put can now throw when the shared budget is full. Confirm both, or ask for release to also drop the key's rows?

Branch hitld/CS-1784-put-retained-budget (5544a1475e), green in merge train CCCCC (full suite) on 2026-12-05 after review. Both behaviors are implemented and tested on the branch (test/putRetainedBudget.test.ts). A separate question covers settle's default size.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Confirm as is: release frees the source's own memory but not the rows it put; a put over the shared budget throws.
- B. B. release also drops the key's rows: A round makes release(key) remove that key's rows from the sinks too, freeing their charge; puts still throw on a full budget.

Recommended: A. Confirm as is. It is what CS-1406 A implies: what the engine holds, the engine charges and frees on its own schedule; a source's release covers only what the source holds.

If unanswered by 2026-12-07T12:00:00Z: A. Confirm as is.

## Answer

Recorded in the front matter once answered.
