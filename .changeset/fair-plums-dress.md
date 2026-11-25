---
"@cesium/core": patch
"@cesium/frames": patch
---

Mars is a known body (`MARS`): a tileset whose `3DTILES_ellipsoid` declares Mars's radii loads on Mars's ellipsoid, with horizon culling and selection on it, instead of refusing. The frame tree has no Mars reference frame yet, and asking it for one now says so. A view on Mars (`ViewOptions.body`) is lit with the Earth's sun as a placeholder, and the engine reports that once.
