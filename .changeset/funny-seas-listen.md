---
"@cesium/core": patch
---

Destroying a tileset now also removes it from the engine, so removing its anchor afterwards no longer breaks later ticks. `Engine.removeTileset` still removes and destroys.
