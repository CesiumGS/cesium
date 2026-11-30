---
"@cesium/core": patch
---

A pick or a ray hit now computes the identity of the one feature it hit, never of the draw's whole property table, so a tile of many primitives that each declare a large table picks at once. Feature IDs are reused as content unloads, so they no longer wrap in a long session, and content unloaded while a pick or a ray cast is in flight still names itself.
