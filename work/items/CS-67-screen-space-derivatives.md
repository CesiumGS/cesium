---
id: CS-67
title: Screen-space derivatives
kind: work
state: planned
created: 2026-11-13
project: CS-10
needs: [CS-66]
touches: [packages/next/src/ir/**]
---

Screen-space derivatives, in the owner's order of the gaps. Needs CS-66.

## Plan

`docs/superpowers/plans/2026-11-13-cesium-ir.md`, its milestone table.

## Note (2026-11-25): lessons from PTX

The owner asked what PTX, NVIDIA's virtual instruction set, teaches Cesium IR, and asked for these notes. Derivatives, and the implicit texture sampling that needs them, exist only at the per-sample rate. Because a value's rate already says whether it is uniform, the checking reader can prove that derivatives and implicit sampling run only under uniform control flow. That needs no separate uniformity analysis of the kind WGSL needs.
