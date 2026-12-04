---
id: CS-257
title: Should a frame with `geoidFallback` and `allowBallpark` take the ballpark?
kind: decision
state: done
created: 2026-11-13
project: CS-189
decider: owner
answer: "Prefer the geoid fallback (Recommended): Refuse the ballpark where a geoid fallback is declared: the fallback has a stated uncertainty, the ballpark's is undefined, so the honest answer wins."
answered_at: 2026-12-04T20:46:07Z
answered_via: question-tool
answered_by: owner
---

## Question

Today it takes the ballpark answer. Source: `docs/design/bodies-frames-and-engineering-coordinates.md`, "Held for the owner, still open".

## Options and recommendation

- **Keep taking it,** as today.
- **Refuse,** so the ballpark is never used where a geoid fallback is declared.

The source makes no recommendation.

## Answer

Prefer the geoid fallback, in the front matter.
