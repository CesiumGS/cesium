---
id: CS-263
title: "Real-time tracks polish: model and symbol crossfade, MIL-STD-2525 symbols, wide-area clamping"
kind: work
state: planned
created: 2026-11-13
project: CS-190
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/real-time-tracks.md`; `docs/history/real-time-tracks-milestone.md`, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. Rough size: medium, a few related changes. Decider: the owner. Filed: 2026-11-13.

## Done when

Hysteresis or a crossfade on the model and symbol switch, MIL-STD-2525 symbols from an atlas, clamping over areas too large for one capture, tilt to slope, per-track tints, removing single tracks, and the 1.x clamped and latency measurements.

Detail: `docs/design/real-time-tracks.md`; `docs/history/real-time-tracks-milestone.md`.

## Note (2026-12-04, rc.1)

Committed into CS-1765 for 2.0.0-rc.1 on the owner's word, triaging proposals left waiting: "let's add them to the rc.1 release, i want to see them in the roadmap, can reorder their releases as needed once i can read all of them". It stays there until the owner reads it and moves it, and it doesn't start before then.
