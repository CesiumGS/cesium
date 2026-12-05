---
"@cesium/core": patch
---

Document how views, view masks and anchors behave: `Engine.viewBit` is the mask `1 << n`, `TilesetStats.selected` is keyed by that `n`, a disabled view selects and fetches nothing, `World.addAnchor` names needn't be unique, and `maxViews` defaults to 16 (at most 32).
