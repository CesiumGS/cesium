---
"@cesium/core": patch
"@cesium/ion": patch
"@cesium/ui": minor
"cesium": minor
---

The Viewer's warning for content that didn't load now says why and what to do: the token was refused (check it), the asset isn't in the token's account (both read only from ion's account lookup), or the network couldn't reach it (try again). It never shows the URL, an asset ID or the token. A host application can read the same `role` and `reason` from `ViewerWarning` to offer its own fallback.
