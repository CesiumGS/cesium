---
id: CS-1405
title: When a view's world ends, does the view stay or end with it?
kind: decision
state: done
created: 2026-11-25
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-25T21:22:39.384Z
answered_via: question-tool
answered_by: owner
---

## Question

When a view's world ends, does the view stay in the engine with no world, or is it ended with the world? Raised by CS-1049 (one lifetime and boundary design). Its fresh review found the design doesn't force the answer, so it is the owner's. It blocks row 1, the ownership tree.

## Options and recommendation

- A. The view stays. `View.world` becomes optional, and the view draws only its background until it is given a world. A view refers to its world; it isn't its child.
- B. It is ended with the world, as `removeWorld` does today.

Recommended: A.

## Answer

Recorded in the front matter (`answer:`, `answered_by`, `answered_at`).
