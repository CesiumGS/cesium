---
"@cesium/core": minor
---

Orthographic views, and any view whose rays don't meet at one eye point, now get occlusion culling, the occlusion feedback that holds back hidden tiles, and point and spot lights, as perspective views do: each is derived from the view's projection matrix.
