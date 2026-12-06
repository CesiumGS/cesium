---
id: CS-1998
title: The sky in an orthographic view takes the narrowest-tangents form (plan Task 15), in place of one flat color
kind: work
state: proposed
created: 2026-12-05
project: CS-188
needs: [CS-218]
---

> **Proposed.** Source: CS-218's fix round (the orthographic camera, `fitBounds` and the dolly), relayed by orch-11 on 2026-12-05. Why now: CS-218 draws the sky in an orthographic view as one flat color; Task 15 in `docs/superpowers/plans/2026-11-08-frames-5d-controllers-and-animation.md` describes the narrowest-tangents form. Unblocks: a correct sky in CS-1989's orthographic example and in any plan or elevation view showing the horizon. Decider: owner. Filed 2026-12-05.

## Done when

- In an orthographic view, the sky is drawn from the narrowest tangent directions the view covers (Task 15's form), not one flat color, and it stays physically lit like the perspective sky.
- A test checks the sky's direction against a reference under an orthographic camera.

## Not decided here

- The sky's model itself: the sky and atmosphere work in its own items.
