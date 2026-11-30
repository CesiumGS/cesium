---
id: CS-1392
title: "Surface projection on WebGL 2: draped marks in texture space, shapes from a CPU list, meshes by the stencil"
kind: work
state: planned
created: 2026-11-25
project: CS-190
needs: [CS-1334]
---

> **Proposal.** Source: CS-654's design and plan (surface projection), relayed by orch-11 on 2026-11-25. Why now: WebGL 2 has no compute shaders, so surface projection needs its own path there. Size: medium. Decider: owner. Filed 2026-11-25.

## Done when

- On WebGL 2, draped marks render in texture space, shapes come from a CPU list, and meshes classify by the stencil, matching WebGPU within a stated bound checked in Dyno's Lab.

Planned on 2026-11-29 for CS-1634 (vectors on WebGL 2), from the owner's answer to CS-1258: WebGL 2 draws every content kind in alpha.1.
