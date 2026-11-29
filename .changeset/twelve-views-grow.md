---
"@cesium/core": patch
---

Adds the experimental declaration of the inputs a style can read from the viewer (camera, view scale, time, terrain heights and gradients, per-feature state columns), versioned with refusal by name, and samples terrain heights and slopes for it on the engine's workers. Nothing in the public API changes.
