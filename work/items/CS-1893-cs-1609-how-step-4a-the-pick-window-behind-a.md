---
id: CS-1893
title: "CS-1609: how step 4a (the pick window behind a switch) is carried out"
kind: decision
state: done
created: 2026-12-05
project: CS-191
decider: owner
answer: "1: five pieces (Recommended): five items under CS-191, 4a-1 to 4a-3 in a chain, 4a-4 at once, 4a-5 needing all four; CS-1610 needs 4a-5; CS-1609 closes as the design-check item"
answered_at: 2026-12-05T16:50:52Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1609's design check found step 4a larger than the plan's row: the pick window today draws no lines, points, billboards, strokes, splats or blended batches, so each needs a window variant before the window can be the only ID pass. How should 4a be carried out?

The design check is in CS-1609's item (branch hitld/CS-1609-pick-window-switch, ad2100d73d), checked by a fresh review and corrected (custom shaders already have pick pipelines; the switch's per-tick ID reader; the invariant that nothing dispatches the old pick pass while the switch is on; needs and costs). Pieces: 4a-1 the switch and window pipelines for every draw kind with the custom-shader parity test (needs none); 4a-2 the gate, the one-buffer candidate list and the hidden draw (needs 4a-1); 4a-3 drill peels and rectangle windows (needs 4a-2); 4a-4 Dyno's pick scene, pickMs and arm A (needs none); 4a-5 arms B, hidden, drill and rectangle, the gate's verdict and reportHidden's default (needs 4a-1 to 4a-4). CS-1610 would need 4a-5 instead of CS-1609; CS-1609 closes as the design-check item; CS-1612 reaches 4a-3 through its needs.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. 1. Five pieces: Five items under CS-191, 4a-1 to 4a-3 in a chain; arm A (4a-4) starts at once; each piece has its own parity check and a reviewable diff.
- B. 2. One long round under CS-1609: One executor round and one diff across seven draw kinds, the gate and candidates, peels and Dyno, which no single review can check well.
- C. 3. A narrower window: Triangle draws only, with a depth-only path for lines, points, billboards, strokes and splats; depth can't say which draw was hit, so 4b would still need an ID target for them, against 'the window is the only ID pass' (docs/design/pick-query-service.md), and the A/B measurement would be unfair.

Recommended: 1. Five pieces. Each piece covers one GPU domain with its own parity check and a diff a reviewer can check, and the measurement's arm A can start now.

If unanswered by 2026-12-08T12:00:00Z: 1. Five pieces.

## Answer

The owner first asked: "should this have a needs relationship with the window can be the only id?" Told that under option 1 CS-1610 (the window as the only ID pass) needs 4a-5, which needs every earlier piece, including 4a-1's window variants for every draw kind, the owner chose 1 through the question tool on 2026-12-05.
