---
"@cesium/core": patch
---

The horizon occluder bounds how far a drawn triangle dips below its vertices on a sphere, rather than from a flat triangle's circumradius, which underestimated the dip of triangles with edges longer than about 1.85 rad. Triangles with edges past about 2.06 rad (118°) now give the occluder no floor.
