---
"@cesium/core": minor
"@cesium/frames": minor
"@cesium/crs": minor
"@cesium/measure": minor
---

A curvilinear map that states no accuracy now reads as unstated ("can't tell") instead of exact, in route accuracy, in curvilinear frames and in blends; built-in edges state 0 m, and a host's map that is exact says `accuracy: { sigma: 0 }`. A time-dependent coordinate operation (a dynamic datum's Helmert with rates, a deformation model) resolved for a source with no epoch now has an undefined `accuracy`, with an `accuracyNote` that names the missing epoch.
