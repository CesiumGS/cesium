---
id: CS-1486
title: CameraLayer.setRig can keep the camera's numbers as given in the new root, instead of re-expressing them
kind: work
state: planned
created: 2026-11-28
project: CS-189
---

> **Proposal** (CS-686). Source: a host application sharing one World across all its viewports, on 2.0 at bf1eaf1192, relayed on 2026-11-28. Why now: a host whose camera numbers are already expressed in the new root has to save the pose and write it back after every `setRig`. Size: small. Decider: the owner (public API). Filed: 2026-11-28.

`CameraLayer.setRig` re-expresses the camera in the new root, so the view doesn't jump. That's right when the host's numbers are in the old root, and wrong when they're already in the new one.

## Done when

- `setRig` takes an option to keep the camera's numbers as given in the new root, instead of re-expressing them. Its default stays today's behavior unless the API review chooses otherwise.
- Tests cover both modes, with a rig change between two anchors with different orientations.
- `npm run surface` is rerun, and `api/surface.txt` changes in the same commit.

## Note (2026-12-05, committed)

Committed into CS-1752 (alpha.1) on the owner's word, triaging host-found proposals: "Commit into CS-1752 (Recommended)". CS-1518's design takes it as an input; a changed default or public API still comes back to the owner in that design's decisions.
