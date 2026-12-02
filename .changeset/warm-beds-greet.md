---
"@cesium/core": patch
---

Engine.create no longer waits for the kernels of features a first frame doesn't show (ambient occlusion, FXAA, overlays, picks, ray casts, point sets, patch draws, translucency, occlusion culling): they compile after it, with the rest of the later pipelines, once the content workers have started. A feature turned on sooner waits for its kernels, and whenReady waits with it.
