---
id: CS-1788
title: "Where do CZML's and KML's time-bound values go in cesium-runtime's decoded tiles?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "C: all in the side channel (Recommended in session): every time-bound value, availability included, in the runtime's side channel, evaluated at the scene time for every viewer; writing tiles to files is a non-goal."
answered_at: 2026-12-05T02:42:07Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1755's question 12.2 (`docs/design/outside-sources-in-cesium-runtime.md`, section 5): where do KML's time stamps, spans and tracks, and CZML's availability, interval and sampled values go?

## Options

- A. Feature metadata only, with sampled values dropped.
- B. glTF animation plus KHR_animation_pointer.
- C. A side channel for every time-bound value.
- D (the note's recommendation). A split: availability in the tiles as feature metadata, sampled and interval values in a side channel the runtime evaluates.

## Answer (the owner, 2026-12-05)

Asked about D, the owner asked: "all viewers will be going through the runtime already, no? so all in a side channel would work? not sure of the tradeoffs here, talk to me about those". Told that D's advantages were exported files keeping a time filter and availability filtered on the GPU, the owner asked: "why do we need to export or serve these transcoded tiles? the runtime is meant to be a client-side viewer runtime". Told that without exported files the remaining difference is small (the runtime already evaluates moving values every tick for CZML), the owner chose "C: all in side channel (Recommended)".

So every time-bound value, availability included, goes in the runtime's time side channel: plain columns, no shader code, one of its versioned payload formats, evaluated at the scene time for every viewer. Writing transcoded tiles to files for export or serving is a non-goal: cesium-runtime is a client-side viewer runtime. Serializing a decoded tile is a test aid only, for the 3D Tiles validator in 2.0's tests.
