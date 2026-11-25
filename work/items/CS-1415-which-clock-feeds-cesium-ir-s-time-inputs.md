---
id: CS-1415
title: Which clock feeds Cesium IR's time inputs?
kind: decision
state: done
created: 2026-11-25
project: CS-10
decider: owner
answer: C
answered_at: 2026-11-25T23:01:34.553Z
answered_via: question-tool
answered_by: owner
---

## Question

Which clock feeds Cesium IR's time inputs, `time.phase` and `time.elapsed`? Raised by CS-1407. The engine's own transitions keep their internal clock either way.

## Options and recommendation

- A. The scene clock, which pauses, scales and jumps with playback.
- B. Engine time, which only counts up.
- C. Either, named by the program as a literal, with no default.

Recommended (CS-1407's fix round): C.

## Answer

Recorded in the front matter. The owner first said "my instinct is both here for differing use cases", asked when each fits, then chose "Both, named, no default (Recommended)". The scene clock serves content: data animated over time, time-dependent styles, playback and reproducible images. The engine clock serves presentation feedback: selection pulses, hover glows and alerts. An engine-clock input is never baked, and Lab and parity runs freeze it.
