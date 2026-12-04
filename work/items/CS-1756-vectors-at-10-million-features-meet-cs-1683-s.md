---
id: CS-1756
title: Vectors at 10 million features meet CS-1683's targets on WebGPU and WebGL 2, measured in Dyno
kind: work
state: planned
touches: [bench, packages/core, test]
created: 2026-12-04
project: CS-190
needs: [CS-1683, CS-261, CS-1634]
---

> **Committed by the owner (2026-12-04),** shaping CS-1639. Asked whether alpha.1 must hold the targets CS-1683 sets for vectors at 10 million features, measured, the owner chose "Yes, a measured clause" (CS-1639's c11). Asked whether to file the item that runs that measurement, the owner said yes.

## Done when

- CS-1683's Dyno scene (10 million features or more, tiled and untiled) runs on WebGPU and on WebGL 2 with the vector path as built (CS-261, and CS-1634 on WebGL 2).
- Each of CS-1683's targets (memory on the CPU and the GPU, load time, tick time, and what the view shows at each distance) is met on each renderer, measured on a quiet machine, with run IDs cited.
- Where a target isn't met, the report says by how much and why, and the fix is in this item or comes back as a decision for the owner. A target isn't relaxed without the owner's word.
