---
"@cesium/core": minor
"@cesium/frames": minor
"@cesium/crs": minor
"@cesium/measure": minor
---

A route's accuracy through a curvilinear map that states none is now unstated everywhere: `measureIn` reports an infinite `distanceSigma`, a transform-graph resolver returns `meters: undefined` naming the node, and a `FrameResolver` with no `accuracy()` whose route crosses such a map no longer reads it as 0 m. A switch frame states one figure that covers every view, and `liveEdge` keeps the accuracy of the edge it wraps. The note on a time-dependent operation with no epoch now says what to do, and the time-dependence check also counts `dtheta` and grid shifts that name a time.
