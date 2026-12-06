---
id: CS-1944
title: Picking host render features once the ID target goes (CS-1919, before CS-1610)
kind: decision
state: done
created: 2026-12-05
project: CS-191
decider: owner
answer: "A: pick hook (Recommended): the experimental RenderFeature API gains an optional pick-window draw; a feature without it is seen through, and registering it reports so"
answered_at: 2026-12-06T00:25:21Z
answered_via: question-tool
answered_by: owner
---

## Question

When step 4b (CS-1610) removes the ID target, how should picks reach what a host draws through the experimental RenderFeature API?

CS-1919 puts the pick window behind an internal switch. The window draws its own pick variant of every engine draw kind. Render features that declare ids: "surfaces" wrote the ID target, but they are drawn by host code, so the window can't draw them without a hook in that API. While the switch is on (only Dyno's measurement arm uses it), a pick sees through them; CS-1919's fix round reports this rather than leaving it silent. Section caps have the same gap, but they are engine code and go in a work item. Nothing changes for hosts until CS-1610 removes the target.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. A pick hook in RenderFeature: The experimental RenderFeature API gains an optional pick-window draw, given the window's target and its feature word. A feature that implements it stays pickable after 4b. One that doesn't is seen through, and registering it reports so.
- B. B. Render features aren't pickable: After 4b, the ids option on a render feature is removed. Picks see through host-drawn content; a host that needs picks draws through the engine's own draw kinds.
- C. C. Keep a small ID target for render features: 4b keeps an ID target only while a render feature that writes IDs is registered. Two pick paths stay.

Recommended: A. A pick hook in RenderFeature. It keeps host content pickable with one pick path, and the API is experimental, so adding an optional method is cheap now. B drops something hosts can do today; C keeps the cost 4b exists to remove.

If unanswered by 2026-12-12T12:00:00Z: A. A pick hook in RenderFeature.

## Answer

The owner chose A through the question tool on 2026-12-05.
