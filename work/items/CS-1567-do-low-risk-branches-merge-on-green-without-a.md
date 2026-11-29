---
id: CS-1567
title: Do low-risk branches merge on green, without a merge decision each?
kind: decision
state: done
created: 2026-11-29
project: CS-199
decider: owner
answer: B
answered_at: 2026-11-29T16:57:34.173Z
answered_via: question-tool
answered_by: owner
---

## Question

Most of the merge queue's wall time is spent waiting for a decision, not for tests: a branch's gates pass, its merge decision files, it waits for the owner, then waits for a train. Do low-risk branches merge on green instead, without a merge decision each?

Raised by the chief of staff on 2026-11-29, after the owner asked: "did we invent this merge train this, or is that a term of art? are there better approaches here that would let us merge more efficiently?"

## Options and recommendation

- A. Docs-only fast lane and fresh-branch merging only: a train whose changes are all in `docs/`, `work/` and `handbook/` runs the docs checks, not the full suite; and each open branch merges main in as soon as main moves.
- B. A, plus merge on green: a branch merges in the next train with no separate merge decision when every one of these holds:
  - its review and any scoped check found no Important;
  - it changes no public API (`api/surface.txt` unchanged) and no owner path in the repository's policy;
  - it adds no dependency and widens no trust boundary, privilege or secret handling;
  - its item's basis is not a public commitment, security or a one-way door;
  - its gates pass on the replay.

  Each such merge is reported to the owner after the fact, in one line, and can be reverted. Everything else still files a merge decision.

Recommended by the chief of staff: A, with B for the owner to choose.

## Answer

Recorded in the front matter. The owner chose B: "Also merge on green".

## Note (2026-11-29, standing approval and baselines)

- The owner, 2026-11-29, in orch-11's session through the question tool, when CS-146 was the first branch to merge on green: "Yes, and later ones (Recommended)". Branches merge on green without asking each time when green-check and the train pass.
- A branch that changes an image baseline or golden doesn't merge on green; it gets a merge decision (CS-980's note).
