---
id: CS-980
title: Who may approve an image baseline or regenerate a golden?
kind: decision
state: done
created: 2026-11-22
project: CS-199
decider: owner
answer: A
answered_at: 2026-11-22T21:06:25.736Z
answered_via: question-tool
answered_by: owner
---

## Question

Today the change being judged can re-approve its own image baseline or regenerate a golden. Who may approve them?

From the Fable reviews of 2026-11-22, in the shared notes folder.

## Options and recommendation

- A. Anyone, with a logged reason; every merge decision lists the baselines and goldens it changed.
- B. The owner only.

Recommended: A.

## Answer

Recorded in the front matter (`answer:`, `answered_by`, `answered_at`).

## Note (2026-11-29, merge on green)

The owner, 2026-11-29, through the question tool, on whether a changed baseline keeps a branch out of merge on green (CS-1567): "Yes, it needs a decision (Recommended)". A branch whose replay changes an image baseline or golden gets a merge decision that lists them; green-check refuses it.
