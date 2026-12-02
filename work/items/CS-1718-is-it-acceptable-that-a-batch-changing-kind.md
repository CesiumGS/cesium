---
id: CS-1718
title: Is it acceptable that a batch changing kind right after startup waits for its later pipeline before drawing?
kind: decision
state: done
created: 2026-12-01
project: CS-389
decider: owner
answer: "Accept it (Recommended): Documented; the batch appears once its pipeline is made, and the new signal tells a host when that is."
answered_at: 2026-12-02T02:09:13Z
answered_via: question-tool
answered_by: owner
---

## Question

From CS-1711: right after startup, a batch that changes to a kind needing a later pipeline (a material made translucent, instances added) doesn't draw until that pipeline is made. `whenReady` waits for it correctly. Accept that, or draw a stand-in meanwhile?

## Options and recommendation

- A. Accept it: documented; the batch appears once its pipeline is made, and the new signal (CS-1719) tells a host when that is.
- B. A stand-in rule: a follow-up item where such a batch draws with a stand-in pipeline until its own is made.

Recommended (CS-1711's reviewer): A.

## Answer

A, in the front matter. CS-1711 documents the limit.
