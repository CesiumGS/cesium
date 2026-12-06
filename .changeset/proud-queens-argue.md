---
"@cesium/core": patch
---

Tileset JSON is parsed and flattened off the page by the runtime's decoder into a tile table, and the engine builds its tiles from that table within each tick's budget. A worker gives back the memory a large tileset's decode took, a corrupt or oversized table is refused with a TileTableError, and tileHeaderKey now keys a bounding volume in a canonical form (box, region and sphere in that order, each kind's first numbers only).
