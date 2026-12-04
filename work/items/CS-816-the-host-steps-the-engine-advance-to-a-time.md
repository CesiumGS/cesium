---
id: CS-816
title: "The host steps the engine: advance to a time, wait until settled, render, read back"
kind: work
state: planned
created: 2026-11-21
project: CS-437
needs: [CS-148, CS-1679]
touches: [packages/time/src/**, packages/core/src/scene/Engine.ts, packages/core/src/scene/View.ts, packages/core/src/streaming/**, packages/core/src/index.ts, test, api/surface.txt]
---

Today `Clock.tick(now)` follows the wall clock. `Engine.renderFrame()` and `whenReady()` exist, but `renderFrame` doesn't update tilesets. Simulators and data pipelines step the world themselves: CARLA's synchronous mode "waits for a client tick", MuJoCo is deterministic, and Isaac Lab and Habitat run headless. CS-512 (a virtual clock for Dyno) is the same idea for benchmarks.

Source: the owner's review of 2.0's seams, 2026-11-21, after a survey of physical-AI practice (Omniverse Replicator and Isaac Sim, CARLA, AirSim, MuJoCo, Habitat, Cosmos, USD and glTF semantics). The owner put the four core seams in alpha.1. Why now: it changes the clock and the engine's loop, which freeze at beta.1. Rough size: medium. Decider: the executor. Filed: 2026-11-21.

## Done when

- A host advances the engine to an explicit time or by a step, gets a "settled" promise that resolves once content for that time and camera has loaded, then renders and reads back. Wall-clock pacing is off in this mode.
- Item poses can be written against a time stamp, so an outside simulator can drive transform-graph nodes. This is the pose-write half of a simulation bridge, and CS-676's shapes are the other half.
- The same steps in the same scene produce the same frames on one machine. That's checked by a test on `test/fakeGpu.ts`, and in one browser run on the executor's own server. Cross-machine bit equality isn't promised: Metal can reorder float sums.
- Wall-clock timings are recorded only in real-time runs.
- CS-512 builds on this clock rather than a second one.
- `npm run surface` is run, and `api/surface.txt` is committed.

Needs CS-148 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: 'Wait until settled' must treat a failed child that leaves its parent drawn as settled, which CS-148 defines.

Note (2026-11-30): CS-1629's design (`docs/design/virtual-time-runs.md`) builds one engine clock (CS-1679). The host's stepping builds on that clock rather than a second one. This is a pointer, not a need.

## Note (2026-12-04, the engine clock)

Needs CS-1679 since 2026-12-04, on the owner's word: stepping runs on the one injected engine clock that CS-1679 builds, not a clock of its own.
