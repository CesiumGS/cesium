---
"@cesium/crs": minor
"@cesium/measure": patch
---

An engineering frame with both a geoidFallback and allowBallpark now never takes a ballpark operation. Where PROJ relates its CRS to the ellipsoid only by a ballpark, such as NOAA's MLLW depth, it reads heights against the fallback model and states the fallback's uncertainty, or that it isn't known; `fallback.cause` says which case applied. A geoidFallback alone still applies only when grids are missing, and allowBallpark alone works as before.
