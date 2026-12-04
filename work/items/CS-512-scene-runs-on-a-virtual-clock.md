---
id: CS-512
title: Scene runs on a virtual clock
kind: work
state: planned
created: 2026-11-15
project: CS-195
needs: [CS-328, CS-1679]
---

**Proposal** (CS-686). Source: proposed 2026-11-15 to cut the scene suite's wall time (`docs/design/benchmark-suite.md`); can't tell who proposed it. Why now: Committed work needs it: it is a constraint of CS-511 (Scene benchmarks run faster than real time), so that milestone cannot be checked while this stays proposed. It also waits on CS-328. Rough size: medium, a few related changes. Decider: the owner. Filed: 2026-11-15.

A scene run's engine loop, camera path and time-varying content advance on a simulated clock rather than the wall clock, so a run ticks as fast as each tick's work finishes instead of at the display's rate. Proposed on 2026-11-15, to cut the suite's wall time.

## Done when

- It uses the engine clock (CS-1679), not a second one. CS-816's host stepping builds on the same clock. (Added 2026-11-21; the clock named 2026-11-30, from CS-1629's design.)
- A run's ticks, camera path and animation advance by a fixed simulated step, whatever each tick takes on the wall clock.
- A scene run on the virtual clock reaches the same camera positions at the same simulated times as a real-time run.
- Wall-clock timings (frame time, frames per second) are recorded only in real-time runs; a virtual-clock run says so in its results.

Detail: `docs/design/benchmark-suite.md`; the time director, CS-230, may already hold part of the clock.

Overlap noted on 2026-11-30 (the owner's overlap pass (2026-11-30: "Resolve, show me after")): Overlaps CS-816 (the host steps the engine) and CS-1629 (virtual-time runs); its brief should build on them, not beside them.

## Note (2026-12-04, committed)

Committed on the owner's word, triaging proposals left waiting: it already sat in a milestone a release needs, and the owner chose "Commit them all".
