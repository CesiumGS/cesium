---
id: CS-1140
title: Does a styling language of our own ship with 2.0?
kind: decision
state: done
created: 2026-11-23
project: CS-10
decider: owner
answer: an experimental language of our own in 2.0, plus a front end for the 1.x styling language, both lowering to the IR
answered_at: 2026-11-23T23:30:00.473Z
answered_via: question-tool
answered_by: owner
---

## Question

Does a styling language ship with 2.0, or only the IR, the 1.x styling front end and the reserved shapes?

From the Fable reviews of 2026-11-22, in the shared notes folder.

## Options and recommendation

- A. The IR and the 1.x front end at 2.0; a new language follows on the experimental line.
- B. A new language at 2.0.

Recommended: A.

## Answer

Recorded in the front matter (`answer:`, `answered_by`, `answered_at`).

## Note (2026-11-28)

CS-1462 supersedes "an experimental language of our own in 2.0" for the expressive language: it is Slang, with its discrete results interpreted on the CPU (spike: CS-1463). The front end for the 1.x styling language stands.
