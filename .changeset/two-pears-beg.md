---
"@cesium/core": patch
---

The style stage's outputs (color, opacity, show, size, offset) are reserved: their names, types and the order a style writes them and a custom shader reads them. They take no room between a draw's stages until a style uses them, so a custom shader's named attributes and metadata keep all 16 float components.
