---
"@cesium/core": minor
"@cesium/ui": minor
"@cesium/crs": minor
---

Every content request now goes through one request path: a content's requests share a scope that holds its root's keys and credentials, each resource keeps its own address, and the keys a resource inherits are added when it is sent, on its parent's origin and a template's own hosts only. `Credential.query` and `CredentialValue.query` are removed: a key a service wants in the query is part of the address as given, and Bing's key is in its metadata URL. An `AssetResolver` may answer refused requests with `onAuthFailure` (a new `Credential` per origin, or a new root query), a request is sent at most twice, every request sends `referrerPolicy: "no-referrer"` unless `OriginRule.referrerPolicy` names another, and `fetchTile` and `SourceHost.fetch` get a `ScopedFetch` bound to their content. `Tileset3D.url`, `QuantizedMeshTerrain.url` and `TerrainSource.url` hold the root without its query, the tileset's `"request"` event's `url` and a georeferenced tileset's URL-made reference frame name show the URL with its query values elided, and the decoders' WebAssembly is fetched through the page.
