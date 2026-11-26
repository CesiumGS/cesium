---
"@cesium/core": minor
"@cesium/ui": patch
---

The setting `View.lodTransitions` is now `"smooth" | "pop"`, with `"smooth"` the default: it replaces `"morph"`, with no alias, and `&lod=smooth` in a page URL sets it. Terrain still morphs in as before and nothing else changes on screen. The tick reason `"morph"` in `TICK_REASONS` is now `"transition"`, so the recorder's "why" column reads that.

The shader clock is rebased about once an hour, so that long sessions keep exact times in the shaders. `fsInput.time`, `vsInput.time` and `${view.time}` are interim and experimental (they go away when declared IR time inputs replace them) and are seconds since the engine started, less the whole hours its rebases took off: they drop by 3,600 s (or a whole number of hours) about once an hour. An animation that reads them directly jumps then. To keep one continuous, use a period that divides 3,600 (1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30 or 60 s, and so on), or pass `Engine.time` through a uniform. `Engine.time`, and the clocks of points, tracks and sources, are unchanged: seconds since the engine started, in float64, only counting up.
