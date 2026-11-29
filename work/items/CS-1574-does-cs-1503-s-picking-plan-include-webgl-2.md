---
id: CS-1574
title: Does CS-1503's picking plan include WebGL 2?
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T17:21:30.793Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1503's fix round's scoped check found three new Importants, one from the round's own text: WebGL 2 has no storage atomics for the tie candidates. Under the patch-chain guard, structural options went to the owner. Does the picking plan include WebGL 2?

Asked by orch-11 in its session with the question tool on 2026-11-29, and recorded by the chief of staff.

## Options and recommendation

- A. Narrow WebGL 2 out: WebGL 2 picks stay "unsupported" throughout this plan, step 5 is removed, and WebGL 2 parity gets a design of its own after CS-36 to CS-39.
- Others, as orch-11 put them in its session.

## Answer

Recorded in the front matter. The owner chose "Narrow WebGL 2 out". CS-1503's second round also makes the ID-range hold count ray casts, not only picks, and names the WebGL 2 picking follow-up for filing (needs CS-36 to CS-39 and CS-1503).
