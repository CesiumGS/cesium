---
"@cesium/core": minor
---

Render features: a module can register its own passes in named slots (opaque, translucent and the post slots), declaring whether it writes IDs, gives a ray adapter and casts shadows. Splat features are picked where the accumulated opacity first reaches 0.5, with coverage and the top IDs (experimental).
