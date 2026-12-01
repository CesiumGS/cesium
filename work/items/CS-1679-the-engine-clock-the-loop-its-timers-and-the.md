---
id: CS-1679
title: "The engine clock: the loop, its timers and the request path's timers read one injected clock, and a stepped run ticks back to back"
kind: work
state: planned
created: 2026-11-30
project: CS-195
---

## Done when

- **A design check** against the code at its base commit lists every time read and timer in `packages/core/src` and agrees each with `docs/design/virtual-time-runs.md`'s "The seam", or names the difference.
- `EngineClock` and `SteppedClock` are built. `test/clockSeam.test.ts` fails, naming the line, on a planted `performance.now()` in `streaming/`.
- A step delivers, then waits for jobs, pipeline compiles and buffer maps, then ticks. Budgets don't bind in a stepped tick, and each budget loop is shown to end.
- `test/curvilinearRoutes.test.ts` and `test/bulk.test.ts` pass on it and leave the quarantine (AGENTS.md's list and `test/quarantine.ts`). `test/casterLoop.test.ts` moves to the shared stepped run.
- Two runs on `test/fakeGpu.ts` give equal per-tick logs and images.
- `test/unitSetup.ts` puts the default clock back after each file.

## Notes

From CS-1629's design (`docs/design/virtual-time-runs.md`, build item 1). Needs nothing else: the request path (CS-1626) is merged.

CS-816 (the host steps the engine) and CS-512 (scene runs on a virtual clock) build on this clock rather than a second one.

Not decided here: which streamed content a recording may hold, and Lab parity against 1.x in virtual time (the two owner decisions from CS-1629).
