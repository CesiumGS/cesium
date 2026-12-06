---
id: CS-1996
title: "An orthographic Lab harness: two equal boxes at different depths draw the same size, a pick round-trips, and the console stays clean"
kind: work
state: proposed
created: 2026-12-05
project: CS-195
needs: [CS-218]
---

> **Proposed.** Source: CS-218's fix round (the orthographic camera, `fitBounds` and the dolly), relayed by orch-11 on 2026-12-05. Why now: CS-218 adds the orthographic camera, and no Lab suite checks it in a browser. Unblocks: regression protection for CS-1160's orthographic camera, and Lab rows for CS-1989. Decider: owner. Filed 2026-12-05.

## Done when

- A Lab harness page draws two equal boxes at different depths under an orthographic camera, and they draw the same size in pixels.
- A pick at a box's pixel round-trips to that box and its position.
- The console stays clean, and the page runs as a Lab suite with a verdict.
