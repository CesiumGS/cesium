---
id: CS-11
title: Live MaterialX graph editing
kind: project
state: planned
created: 2026-11-13
owner: owner
plan: docs/superpowers/plans/2026-11-13-materialx-live-graph.md
---

## Summary

`docs/superpowers/plans/2026-11-13-materialx-live-graph.md`, reviewed by the owner on 2026-11-13. A gallery example: a MaterialX graph edited live on a lookdev stage, four city places and seven terrain places. MaterialX stays at the edge (`packages/next/materialx/`, never imported by `src/`). At review: our own XML reader with a generated definitions table. Under the WGSL restructure (CS-1458), MaterialX lowers to WGSL at the edge (CS-63), and noise comes from a WGSL module (CS-64). No durations: order and dependencies only.
