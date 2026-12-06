---
id: CS-1997
title: "Plan Task 16's unbuilt parts: bounds of a node under a deformer (drawnBounds), and sectionPose from a clip"
kind: work
state: proposed
created: 2026-12-05
project: CS-609
needs: [CS-1124]
---

> **Proposed.** Source: CS-218's fix round (the orthographic camera, `fitBounds` and the dolly), relayed by orch-11 on 2026-12-05. Why now: CS-218 built part of Task 16 in `docs/superpowers/plans/2026-11-08-frames-5d-controllers-and-animation.md`; two parts are left unbuilt. Unblocks: `fitBounds` for deformed nodes and section views from a clip, used by CS-1989's section view. Decider: owner. Filed 2026-12-05.

## Done when

- `fitBounds` and view-from-bounds take a node under a deformer by its drawn bounds (`drawnBounds`), not its rest bounds.
- `sectionPose` gives a view pose from a clip (a clipping plane or box), looking along its normal.
- Both are planned as tasks in `docs/superpowers/plans/2026-11-08-frames-5d-controllers-and-animation.md` or its successor, and built in `@cesium/navigation` (CS-1124).
