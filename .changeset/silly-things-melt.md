---
"@cesium/core": patch
---

Terrain is watertight inside the drawn tiles: neighboring tiles place shared edge vertices identically and are stitched together, so skirts no longer show through a translucent globe or cast bands on cliffs under vertical exaggeration.
