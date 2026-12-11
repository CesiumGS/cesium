---
"@cesium/core": patch
---

A view's own value for a curvilinear scale (View.setParameter) no longer becomes terrain's shared height weight when that view is the first to route the draw: every view keeps reading the world's parameter.
