---
id: CS-1862
title: "Design: views beyond 32, by per-view draw lists or a wider view mask, measured in Dyno"
kind: work
state: planned
created: 2026-12-05
project: CS-198
needs: [CS-1861]
---

> **Source:** CS-1861, answer 3 (the owner, 2026-12-05): "why not support as many views as the memory budget would allow?"

## Done when

- A design note says how 2.0 supports more than 32 views, with options and a recommendation: per-view draw lists (each view keeps the draws it selected, which CS-1649's session already returns per view), a wider view mask (64 bits or an array of words in every draw record), or both.
- For each: what it costs a single-view app, the draw record's size (176 bytes today), the cull kernel's work, picks and shadow casters, measured in Dyno on a scene with many views.
- It says whether view numbers can then keep growing instead of being reused (CS-1861, answer 4).
- Decisions for the owner come back as decision items, and the note settles none of them.
