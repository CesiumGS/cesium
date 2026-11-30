---
id: CS-1650
title: "cesium-runtime prepares vector content: text shaping, label candidates and collision run as its jobs and kernels"
kind: milestone
state: planned
created: 2026-11-29
project: CS-1648
outcome: Labels are shaped, placed and collided by cesium-runtime, on the GPU where it can run and on the CPU for WebGL 2, and the engine draws what it hands over.
constraints: [CS-1325 c?, CS-1326 c?, CS-1327 c?, CS-1333 c?]
---

## Notes

## Done when

To shape: clauses (c1, c2…), each checkable, and the independent check.

The owner, 2026-11-29: "we need a cesium-runtime project if we don't have that already, and the milestones should be things related to its vector rendering runtime, tile selection and decoding moving to it, integration with cesium-native, etc. those milestones probably all go in alpha.1". The owner put it in alpha.1.

CS-1325, CS-1326, CS-1327 and CS-1333 were proposed; they move to planned with this milestone. CS-1328 (WebGL 2's CPU label collision, in CS-1639) needs CS-1327.
