---
id: CS-1543
title: Are translucent scene items pickable by default?
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T16:26:55.045Z
answered_via: question-tool
answered_by: owner
---

## Question

Once `pickable` is its own option, separate from opacity, are translucent items picked by default?

Raised by CS-1503's picking design, relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. `pickable` defaults to true at any opacity above 0; a host sets `pickable: false` on a ghosted item.
- B. `pickable` defaults to fully opaque items only, as today.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Pickable at any opacity (Recommended)".
