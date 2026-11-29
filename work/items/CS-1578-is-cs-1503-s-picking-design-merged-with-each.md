---
id: CS-1578
title: Is CS-1503's picking design merged with each plan step as its own item, or started over?
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T17:27:42.570Z
answered_via: question-tool
answered_by: owner
---

## Question

The owner asked: "so what's going on with the picking design? do we need to clean slate that?" Both of CS-1503's reviews found its architecture sound (one pick service, one ID space with generations, an encode-only renderer seam, and the host API the owner chose). Every Important came from its nine-step migration plan, where each step must build and work while old code remains. Is the design merged with each step as its own item, or started over?

Asked by the chief of staff with the question tool on 2026-11-29.

## Options and recommendation

- A. Split it: merge the design note after its second round writes in the WebGL 2 narrowing (CS-1574). Each plan step becomes its own item, with its own small design check when it starts, judged against the code at that point.
- B. A clean slate: start the picking design over.

Recommended by the chief of staff: A.

## Answer

Recorded in the front matter. The owner chose "Yes, split it".
