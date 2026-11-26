---
id: CS-1427
title: Offline frame sequences from any renderer at fixed scene-time steps
kind: work
state: planned
created: 2026-11-25
project: CS-197
needs: [CS-813, CS-1415]
---

> **Committed by the owner (2026-11-25).** From the path tracer design conversation: "offline as a different path (supported through the engine, which maybe wants to render out a sequence of frames coming from any renderer, like a beauty pass with the rasterizer that could only run at like 1 frame per second that we could turn into a video)".

## Done when

- The engine renders a sequence of frames from any renderer (the rasterizer or the path tracer) at fixed scene-time steps (the scene clock, CS-1415), independent of wall-clock frame rate. Each frame may take as long as its quality settings need.
- Each frame is written as linear HDR plus the observer's output, with its camera record and render products (CS-813). An example turns a sequence into a video.
- Engine-clock effects (presentation-only) are frozen during a sequence, so frames reproduce.
- A design note comes first, covering how a sequence steps time, waits for streaming to settle per frame, and reports progress and cancelation.

## Note (2026-11-25)

CS-826 (an example: synthetic data capture, stepping a scene and exporting color, depth and IDs with each camera record) overlaps this. The sequence mechanism here is what that example would use; the two should share it.
