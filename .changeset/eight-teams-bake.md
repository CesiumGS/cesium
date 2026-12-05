---
"@cesium/core": patch
---

The core entry loads 14 fewer modules, so a page that draws no b-rep loads less code. B-reps still come from the `@cesium/core/brep` entry, as before; a page that draws them imports that entry (or the caps entry) first.
