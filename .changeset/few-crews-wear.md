---
"@cesium/core": patch
---

Positions picked from the depth buffer (`CorePick.position`, `View.pickPosition`) now use the depth at the pixel's center, fitted from the multisamples on the picked feature. Before, the first sample's depth, 0.4 px off the center, put positions on sloped surfaces tens of millimeters along the ray at 50 m. Where the samples show a depth step inside one feature, such as a terrain ridge in front of its valley, the pick keeps the first sample's depth rather than a point between the two surfaces.
