---
"@cesium/ui": patch
---

The Viewer's world takes the engine's default capacities within the device's limits, instead of smaller ones of its own, so a large scene has the same room as in a bare engine. A `maxInstances` the device can't give is reported as a `world.maxInstances` limit notice in `engine.errors`.
