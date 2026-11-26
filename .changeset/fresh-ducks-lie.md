---
"@cesium/core": minor
"@cesium/frames": minor
---

`affine()` and `AffineEdge` take an optional `accuracy` (1σ, m; 0 declares exact). A transform-graph affine node that declares none is unstated, as a curvilinear one is, so `accuracyAlong`, `pointIn`, `measureIn` and a node resolver no longer read it as exact. A ray query over several targets states a figure only when every target states one. `heightOffset` states no accuracy unless given one.
