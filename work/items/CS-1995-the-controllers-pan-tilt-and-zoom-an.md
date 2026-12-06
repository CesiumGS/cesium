---
id: CS-1995
title: "The controllers pan, tilt and zoom an orthographic view: the wheel changes the view's height, and pan and tilt move by meters per pixel"
kind: work
state: proposed
created: 2026-12-05
project: CS-188
needs: [CS-218]
---

> **Proposed.** Source: CS-218's fix round (the orthographic camera, `fitBounds` and the dolly), relayed by orch-11 on 2026-12-05. Why now: CS-218 makes orthographic views, but the controllers still treat them as perspective: pan and tilt do nothing, and the wheel moves the camera instead of changing the view's height. Unblocks: CS-1989's gallery example and CS-1990's orthographic views, which need a view the user can move. Decider: owner. Filed 2026-12-05.

## Done when

- In an orthographic view, the wheel and pinch change the view's height (its scale) about the cursor, and pan and tilt move by the view's meters per pixel, so the point under the cursor stays under it.
- Tests under an orthographic camera check each gesture against a reference.

## Not decided here

- Where the controllers live: CS-1124 moves them to `@cesium/navigation`; this lands wherever they are when it starts.
