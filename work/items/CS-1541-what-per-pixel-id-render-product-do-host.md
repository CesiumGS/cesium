---
id: CS-1541
title: What per-pixel ID render product do host shaders and post stages read?
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T16:26:44.235Z
answered_via: question-tool
answered_by: owner
---

## Question

Once the global 32-bit feature ID goes, what per-pixel ID can host code (custom shaders' `FragmentInput.featureId`, post stages' `postIdAt`) read? The engine implements no outline or emphasis effects itself; it only offers the ID as a render product on request.

Raised by CS-1503's picking design, relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. The pair of draw slot and draw-local feature, the same pair as `PickHit.pixelId`, produced only while a stage reads it.
- B. A 32-bit global ID from a second allocator kept in sync with draw slots.
- C. No per-pixel ID product.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Slot + feature pair (Recommended)".

The owner first asked "why do we need this per-pixel id? what's the tradeoffs with the other approaches here?" and "why does the engine need to know about screen space outlines and emphasis effects? shouldn't that be host supplied code?". The chief of staff agreed that effects are host code and the engine only provides the ID product (as with CS-813's render products), and the owner chose A.
