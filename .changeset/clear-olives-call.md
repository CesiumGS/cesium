---
"@cesium/core": patch
"cesium": patch
---

A destroy now settles every pending readiness promise instead of leaving it pending. `engine.whenReady(view)` rejects with an `AbortError` (a `DOMException`) when the engine, the view or the view's world is destroyed first or already was; before, it resolved when a world was destroyed and stayed pending when the engine was. `engine.pipelinesReady` rejects with an `AbortError` on a destroy too, where it rejected with a plain `Error`. Test `error.name === "AbortError"`, not the message, and catch it where a cleanup can destroy the engine under an `await`. A shader swap still waiting when its world is destroyed ends, and no listener or timer of a wait outlives the destroy.
