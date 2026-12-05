---
"@cesium/core": patch
"@cesium/ui": patch
---

A content resolver's resolved asset can now carry the fetch provider its content uses (`ResolvedAsset.fetch`, experimental), and the Viewer's terrain and tilesets take it too. Every request of that content, a worker's included, goes through it, and no other content's request does, so a provider's files are reachable only from content opened with it.
