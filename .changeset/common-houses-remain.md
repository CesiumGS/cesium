---
"@cesium/core": minor
"cesium": minor
---

Adds `engine.pipelinesReady` (experimental): a promise that resolves once every pipeline the engine makes at startup is made, including those that compile after `Engine.create` resolves. It rejects with the pipeline's error if one fails to compile, or if the device is lost or the engine is destroyed first. On WebGL 2 it resolves at once. What a destroy rejects with is still being settled, so don't depend on the error's message.
