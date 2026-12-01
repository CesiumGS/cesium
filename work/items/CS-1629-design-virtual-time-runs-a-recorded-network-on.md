---
id: CS-1629
title: "Design: virtual-time runs, a recorded network on the request path and a stepped engine clock, for every test and Lab check that doesn't need real wall time"
kind: work
state: done
created: 2026-11-29
project: CS-195
needs: [CS-1626]
claimed_by: orch-11-CS-1629
---

> **Planned** by the owner on 2026-11-29: "yes, file it. for tests that don't need real wall time i want this", after asking "what would we need to do to run these tests faster than real-time and still produce usable results? a network simulator that could run faster than real time?".

Lab parity and Dyno's suites render camera paths in real time against live ion (the nightlies' datasets all show as "streamed"), so a rendering change's train waits on real time and on the network's variance. Tests that check correctness (images, the settled state, refinement order) don't need real time; only performance measurements do.

## Done when

- First, a design note made against the code, by one designer, covering three parts:
  - **A recorded network:** a capture of every response a scene or test needs, keyed by its request, stored in the setup store outside the repository (never committed, `AGENTS.md`), with its format, how it's refreshed, and how a test says which recording it uses.
  - **A replay transport on the request path:** a provider behind CS-1626's `fetchResource` that serves the recording with a modelled link (latency, bandwidth, concurrency and failures) in virtual time, so no loader needs a special case.
  - **A stepped engine clock:** the engine loop and its timers read an injected clock instead of `requestAnimationFrame` and wall time, so a run steps ticks back to back, delivering the responses that have "arrived" by each tick's virtual time.
- The note states what makes a run deterministic (the same camera, clock and response order give the same frames), and lists which suites move to virtual time (Lab parity, image and settle checks, refinement-order tests, and unit tests that wait on real time today) and which stay in real time (wall-clock performance measurements, which may still replay the recording at a modelled rate to remove network variance).
- It files the build items, one per part, each starting with a design check against the code.

## Not decided here

- The request path itself: CS-1626.
- Performance measurement methods: Dyno's measurement items (CS-1494, CS-1152).
- The frames replay's time and camera directors: CS-230, whose injected clock is an input here.

CS-816 (the host steps the engine: advance to a time, wait until settled) is a pointer, not a need: the design reads CS-816's plan for its stepped clock, and the owner ordered this item to start right after CS-1626 (2026-11-30). The need added the same day was taken back.
