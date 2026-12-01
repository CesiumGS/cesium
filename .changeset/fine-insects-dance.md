---
"@cesium/core": patch
---

Engine.create starts the atmosphere's, the sky's and the render context's pipeline compiles together instead of in three rounds, so the engine is ready sooner on a cold start. What it resolves with and what is drawn are unchanged.
