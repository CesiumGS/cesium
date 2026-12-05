---
"@cesium/core": minor
---

Experimental, pending the API review: a placed glTF model's nodes are now parts named by path (`placement.part("/body/Door")`), each with a matrix, show, tint and opacity that the placement holds, and its animations play per placement on the world's scene clock (`placement.animations`: play, pause, stop, rate, timeOffset and loop; the time offset is in scene seconds on the clock, so two placements of one model can animate apart). Node translation, rotation and scale play; skins and morph targets don't yet. An animation that doesn't loop stops playing at its end, and one whose time can't change draws nothing more.
