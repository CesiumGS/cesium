---
"@cesium/core": patch
---

A tile's content now decodes as a job at the priority its tile was requested at, and is put in the upload queue in the engine's apply phase, most urgent first. The apply phase now runs at the start of each tick, so content that arrives between ticks is uploaded in the next one. A decode is canceled when its tile is deselected or its tileset is destroyed, and a decoded result that is never used has its images closed.
