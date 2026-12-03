---
id: CS-672
title: "Physics representations across the geometry kinds: the design"
kind: work
state: planned
created: 2026-11-17
project: CS-193
---

## Done when

- A reviewed design for collision and physics representations of meshes, B-reps, SDFs, tiles and terrain (convex hulls, simplified meshes, SDFs, `KHR_implicit_shapes`) as another face of the geometry query seam, for simulators and the particle system.

From the owner's release planning on 2026-11-17: `docs/decisions/2026-11-17-release-plan-and-parity.md`.

## Note (2026-12-02, terrain and tiles as colliders)

From the owner's physics example (CS-1741): collision needs full-detail terrain and 3D Tiles where the bodies are, not where the camera looks. The design says how a physics client asks the tile selection (CS-1662) for its own region of interest beside the view's, and how heightfield and mesh colliders are built from streamed tiles near the bodies only.
