---
"@cesium/ui": patch
"cesium": patch
---

The Viewer's warning for content that didn't load also covers a tileset added by an ion asset: `addTileset` of one that fails warns with the role `"tileset"` and why, once per failed tileset with its own reason (the token was refused, the asset isn't in the token's account, or the network couldn't reach it), never the URL, an asset ID or the token, and still rejects.
