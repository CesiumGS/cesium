---
id: CS-648
title: The conditional content and motion design
kind: work
state: done
created: 2026-11-17
project: CS-647
needs: [CS-552]
claimed_by: orch-11-CS-648
---

## Done when

- The 3D Tiles 2.0 spec's time-dynamic and conditional content is read and recorded in `handbook/src/sources.ts` with the date read.
- A reviewed design covers conditions (time intervals first, then more dimensions and rules) for features, tiles, imagery and voxels, and one motion model shared by the animation core, glTF animation, articulations, trajectories and camera paths.

From the owner's release planning on 2026-11-17: `docs/decisions/2026-11-17-release-plan-and-parity.md`.

## Note (2026-12-05, the design)

The design is `docs/design/conditional-content-and-motion.md`: 3D Tiles 2.0's conditional content (`EXT_node_visibility_conditions`, a draft) read and recorded in `handbook/src/sources.ts`; one condition model (time, ordered and category dimensions, availability as sets, rules as expressions) for tiles, features, imagery, voxels and items; one motion model (interpolation, tracks, time bases, bindings) for the animation core, glTF animation, articulations, trajectories and camera paths. Its three decisions for the owner (section 9) and its build items (section 10) go to the main session.
