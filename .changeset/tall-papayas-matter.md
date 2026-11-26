---
"@cesium/core": minor
"@cesium/frames": minor
"@cesium/crs": minor
"@cesium/measure": minor
---

Exactness is declared, never inferred. A `FrameResolver` with no `accuracy()` now reports an affine route as unstated, naming the step, instead of 0 m. The projections, conversions and display deformations declare 0 m per descriptor; `velocityModel`, `radialDistortion` and `lattice` read as unstated unless given an `accuracy` (1σ, m), and so does `heightOffset`, which takes an optional `accuracy` (unstated by default; 0 declares a lift exact). The seismic example says its velocity model states no accuracy.
