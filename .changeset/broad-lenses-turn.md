---
"@cesium/core": major
"@cesium/next": major
"@cesium/crs": major
"@cesium/frames": patch
---

A camera's projection is now one general projective matrix (`CameraProjection`: column-major, WebGPU clip space, reversed depth, with its near and far planes), and the engine derives level of detail, culling, picking and depth from it, so perspective, orthographic and off-axis views all work the same way. Make one with `projectionFromIntrinsics`, `projectionFromOrthographic`, `projectionFromFrustum` or `projectionFromMatrix`, and give it to a camera with `Camera.setProjection`; `Camera.ray` gives a pixel's ray with its origin. These names are experimental until the API review.

`CameraRecord` carries `projection` in place of `fx`, `fy`, `cx` and `cy`, and `PickCamera` (`SnapCamera`) carries `projection` in place of `fovy`, `near` and the intrinsics. A `PickView`'s camera gives its `projection` in place of `fovy`. `projectToPixel` also takes a pick's camera. A view whose rays don't meet at one point gets no occlusion culling, horizon culling or point and spot lights yet.
