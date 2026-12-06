---
"@cesium/crs": minor
"@cesium/core": patch
"cesium": patch
---

Engineering frames resolve NOAA's tidal datums (MLLW, MLW, MHW and MHHW) when given NOAA/NOS VDatum surfaces built with `tidalSurfaces()`: PROJ reads the CRS as NAVD88 height, the surfaces take it to the datum, and the accuracy is PROJ's and NOAA's published uncertainty combined. Without the surfaces such a frame says the datum is unavailable, and a frame with a `geoidFallback` never takes a ballpark for the NAVD88 step.
