---
"@cesium/core": minor
---

glTF and GLB files open through the content-source seam: `engine.open({ url: "model.glb" })` gives content that `world.add` places, and its `EXT_mesh_features` features carry stable IDs that picks return. The seam gains an experimental model sink (`ContentSinks.models`) and `SourceHost.textureTarget`.
