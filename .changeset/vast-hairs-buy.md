---
"@cesium/core": minor
---

Every pick settles: `View.pick`, `pickPosition` and `pickPoint` resolve `undefined` at once on a disabled or removed view, a view whose world ended, an ended engine, WebGL 2 (which draws no content yet), or a view with 64 picks already waiting, and a pick that fails resolves `undefined` and is reported in `Engine.errors` with the new kind `"pick"`. A view now has up to four picks answered a tick, where the engine answered one.
