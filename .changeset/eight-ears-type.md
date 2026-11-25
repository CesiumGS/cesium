---
"@cesium/core": major
"@cesium/next": major
---

Imagery and terrain providers sit on one seam. `ImageryProvider.tilingScheme` is now a `TilingScheme` (`TilingScheme.webMercator`, `TilingScheme.geographic`, or one read from an OGC tile matrix set with `fromTileMatrixSet`) in place of a string, and a provider may fetch its own tiles (`fetchTile`). `UrlTemplateImagery` takes a `tilingScheme`, `headers` (a renewable `Credential`'s) and the tags `{reverseY}`, `{tileMatrix}`, `{bbox}`, `{width}` and `{height}`. Terrain has a public `TerrainProvider`: `engine.addTerrain(world, provider)` streams any provider's quantized-mesh tiles, and `QuantizedMeshTerrain` reads a `layer.json`. A terrain provider's attributions show with the globe, and its per-tile credits with each tile drawn.
