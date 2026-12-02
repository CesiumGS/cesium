---
id: CS-1721
title: Dyno's quiet rule doesn't count macOS's preemptible system work (Photos and Spotlight analysis) as foreground load
kind: work
state: done
created: 2026-12-01
project: CS-389
claimed_by: orch-11-CS-1721
---

## Done when

- `dyno status` classifies macOS's preemptible system work as background, not foreground: daemons macOS runs at a utility or background quality of service, or clamps to efficiency cores (`mediaanalysisd`, `photoanalysisd`, `corespotlightd`, `mds_stores` and their kind), even when `ps` shows them at default priority and nice 0. The item finds the most reliable unprivileged way to tell, for example the process's QoS or its role, or a short named list, and says which it chose and why.
- With `mediaanalysisd` at a full core and nothing of ours running, `dyno status` reports quiet when the other bars are met. A test with fake process output covers it.
- What's counted and why stays visible: `dyno status` names the largest processes it excluded as preemptible, so a wait is never a mystery.
- CS-1179's noise-test result for background-priority load still holds for real background load. This only reclassifies the preemptible daemons. The record says so.
- The `dyno` skill and `bench/suite/DESIGN.md` say what's excluded.

## Notes

The owner, 2026-12-02, when measurements waited on CPU with `mediaanalysisd` (Photos analysis) at over a full core and at default priority (`ps`: PRI 31, NI 0), so counted as foreground: "that's the same gotcha as before, that's a preemptible process that shouldn't be counted as load". The owner had already said this on 2026-11-24 about Spotlight. Today's measurements for CS-1711 and CS-1713 waited about two hours on it.

Not decided here: the GPU bar (a busy GPU still counts); whether background-priority load counts (CS-1179's noise test).
