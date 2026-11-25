---
"@cesium/core": patch
---

ModelPlacement.setShader takes { swap: "whenReady" }: the model keeps drawing its current shader until the new shader's pipelines for the passes drawn are ready, then changes in one step, instead of showing the default material meanwhile. A newer change replaces one still waiting, and a shader that fails to compile is never swapped to (Engine.errors reports it).
