---
"@cesium/core": patch
"@cesium/crs": patch
---

A point's height from `Ellipsoid.cartesianToCartographic` is now within a few nanometers of the exact distance to the surface (it was off by up to 3 micrometers near the equator). A thrown error from a snap server now ends the count of out-of-sight answers, so a server is no longer called "always out of sight" across an error.
