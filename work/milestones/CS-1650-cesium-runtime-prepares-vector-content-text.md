---
id: CS-1650
title: "cesium-runtime prepares vector content: text shaping, label candidates and collision run as its jobs and kernels"
kind: milestone
state: planned
created: 2026-11-29
project: CS-1648
outcome: Labels are shaped, placed and collided by cesium-runtime, on the GPU where it can run and on the CPU for WebGL 2, and the engine draws what it hands over.
done_when:
  - "c1: cesium-runtime's private tree has constant-bounded loops, the item rate and a GPU-kernel stage written as WGSL, each with readback tests."
  - "c2: Text shaping and label candidates run as runtime jobs on the CPU, with an openly licensed font and shaping crate."
  - "c3: Label collision and fading run as a compute kernel cesium-runtime writes as WGSL, and the engine draws what it hands over."
  - "c4: A measured spike chooses how glyphs draw: the coverage kernel over outlines or a distance-field atlas."
constraints: [CS-1325 c1, CS-1326 c2, CS-1327 c3, CS-1333 c4, CS-1793 c3, CS-1207 c3, CS-1850 c3, CS-1851 c3, CS-1852 c3, CS-1853 c3, CS-1854 c3, CS-1328 c3, CS-1857 c3]
check: "demo a gallery page of labels shaped, placed and collided by cesium-runtime, fading as the camera moves"
---

## Notes

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

The owner, 2026-11-29: "we need a cesium-runtime project if we don't have that already, and the milestones should be things related to its vector rendering runtime, tile selection and decoding moving to it, integration with cesium-native, etc. those milestones probably all go in alpha.1". The owner put it in alpha.1.

CS-1325, CS-1326, CS-1327 and CS-1333 were proposed; they move to planned with this milestone. CS-1328 (WebGL 2's CPU label collision, in CS-1639) needs CS-1327.
