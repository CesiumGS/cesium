# The camera's projection

The camera record carries one general projective transform, not a kind of projection (CS-1117, the owner's answer CS-1122 A). A perspective, an orthographic and an off-axis view are all one 4 × 4 matrix, and the engine derives what it needs from that matrix with the same arithmetic for each. Physical camera models (a sensor with real area, a thin lens, distortion, a fisheye) are a separate, optional ray model for ray-traced products (CS-1125); raster views keep the matrix.

## The matrix

`CameraProjection` (`packages/core/src/scene/projection.ts`) is `{ matrix, near, far }`:

- `matrix`: 16 numbers, column-major (element `[column * 4 + row]`), as every matrix in the engine is.
- From view space (the camera at the origin, x right, y up, looking down −z: `Camera.viewRotation`) to WebGPU's clip space: after the divide by w, x and y run from −1 to 1 (y up), and depth from 0 to 1.
- Depth is reversed: 1 at `near`, 0 at `far`. `far` may be `Infinity` where w grows with distance (a perspective); it is finite otherwise.
- `near` and `far` are the planes' distances along the view direction, in meters. An orthographic near plane may be behind the camera.

The matrix may be any projective one the engine can derive rays, depth and planes from (`projectionFromMatrix` checks it, and says why when it can't):

- the image is not sheared or turned (x and y don't mix: turn the camera instead);
- the near and far planes face the camera (depth and w read only the view depth);
- the rays either meet at one point on the view axis or are parallel to it (no oblique projection).

Pinhole intrinsics, orthographic extents, off-axis frusta, and tiles of any of them all qualify.

Constructors: `projectionFromIntrinsics` (CS-814's `CameraIntrinsics`), `projectionFromOrthographic` (extents in the view's plane), `projectionFromFrustum` (a window on the near plane, as OpenGL's `glFrustum`), `projectionFromMatrix`, and `projectionWithPlanes` (new near and far planes, the rest kept). All are `@experimental` until the API review (CS-102).

A `Camera` keeps its field of view by default, which fits any view's aspect, as 1.x's does. `setProjection` gives it a matrix, used as given at any aspect: a host that gives one sizes it to its view. Setting `fov` or `setIntrinsics` goes back to the field of view. `Camera.record` reports the matrix for the image's size (`CameraRecord.projection`), and a pick's camera reports the same (`PickCamera.projection`).

## What the engine derives

`Camera.lens` gives a `CameraLens`, derived from the matrix:

- **Rays.** A ray through NDC (x, y) starts at `right · (x · spanX + offsetX) + up · (y · spanY + offsetY)` from the camera's position, and runs along `forward + right · (x − shiftX) · tanX + up · (y − shiftY) · tanY`. Through one eye point the spans and offsets are 0; for parallel rays the slopes are. That start is on the camera's plane; an orthographic near plane may be behind it, so whatever traces a ray (`Camera.ray`, the translucent-terrain pick, the snap's lines of sight) starts it at the near plane where that is behind the camera (`lensStart`). Everything drawn on a ray is then past its start, at nonnegative distances along it, which is all a triangle test (`hitTriangle`, from 0 to 1) counts. For a perspective the start is the eye, as before.
- **Depth.** A depth d is at distance `(zw − d · ww) / (zz − d · wz)` along the view, the four being the matrix's depth and w terms (`lensDistance`, and `lensDepth` back). For a perspective with an infinite far plane this is `near / d`, bit for bit.
- **Planes.** The side planes pass through the edge rays, so their offsets are the spans (`lensPlanes`); the near plane is `near`; the far plane is left out of the five, and selection adds the matrix's far plane (or 1.x's 5 × 10⁸ m, whichever is nearer).
- **Size on screen.** The view's half height at a distance is `spanY + tanY · distance`, so a geometric error's screen-space error is `error · height ÷ (distance · 2 tanY + 2 spanY)`: 1.x's formula for a perspective, and constant with distance for an orthographic.

The field of view's lens gives its slopes as it always has, so a perspective view renders as before.

## Where perspective was assumed

Each site, and what it does now:

| Site | Before | Now |
| --- | --- | --- |
| `Camera.projection`, `CameraRecord` | a field of view and intrinsics | the matrix, given or from the field of view |
| `Camera.frustumPlanes` | side planes through the eye | `lensPlanes`, offset by the spans |
| `Camera.rayDirection`, `Camera.ray` | rays from the eye | the lens's rays; `ray` gives the origin too |
| `projectToPixel` with a record, `View.toPixel` | intrinsics | the matrix |
| Tile selection's screen-space error (`Stepwise`, `GlobeStepwise`, `tileSelection`) | 2 tan(fovy ÷ 2) | `selectionLens`: `sseDenominator` and `sseOffset` |
| Motion benefit (`Budgeted.worthLoading`) | the field of view's angle | the view's angular size at the tile |
| Horizon culling and occluders (`Budgeted`, `GlobeStepwise`, `tileSelection`) | seen from the camera's position | only where the rays meet there (`noEyePoint` otherwise: nothing culled) |
| The occlusion feedback (`tileSelection`, `occlusionPass.ts`) | asked only where the rays meet at the eye | any view: its boxes go through the pyramid test below (CS-1297) |
| Core picks, `pickPosition`, translucent terrain picks (`pick.ts`, `picks.ts`) | `near / depth` along rays from the eye | `depthDistance` and `alongRay` through the lens; the terrain ray from `lensStart` |
| The pick variant's window (`render/view/pickDomain.ts` `windowPlanes`) | side planes through the eye | `lensPlanes` of the window as a view of its own (`lensWindow`) |
| A pick's footprint and depth accuracy (`@cesium/frames`, `@cesium/crs` picks) | 2 tan(fovy ÷ 2) and `near / z` | `pixelSizeAt`, and the depth's slope through the matrix |
| Client snapping (`@cesium/crs` `snap.ts`) | the eye's lines of sight, fovy or intrinsics | the matrix's clip space, and lines of sight along each point's ray from `lensStart` (`sightOrigin`) |
| `ViewLink`'s ground footprint | rays from the eye | `Camera.ray` |
| Shadow cascade fitting (`shadows.ts`) | corners at slope × distance, from 1 m or more | corners at slope × distance plus the spans; the first cascade from a near plane behind the camera |
| Globe fog (`GlobeStepwise`, `GlobeBudgeted`) | distance from the camera's position | the same where the rays meet there; none otherwise |
| The point cull's slack (`pointCull.slang`) | a 90° view's pixel at the point's distance | that, plus the view's extent where its rays start across it |
| Prefetch planes' widening (`lensPlanes`) | slopes scaled about the principal point | edges moved to NDC ±widen, about the view's center |
| The view block (`common.slang` `View`) | `near` | `lensRays`, `lensOrigins` and `depthMap` too |
| A placed draw's position (`surface.slang` `drawnPosition`) | w = near ÷ depth along the eye's ray | `lensDistance` and `lensPoint` |
| Section caps (`sectionCap.slang`) | rays from the eye, `near / t` | rays from their origins, `lensDepth` |
| Ambient occlusion (`ao.slang`) | `near / depth` along rays from the eye | the depth map and the rays' origins |
| The depth range for the cascades (`depthRange.slang`) | `near / depth` | the depth map |
| Stars and glare (`sky.slang`, `glare.slang`) | a direction's pixel through the eye | the same where the rays meet at the eye; none for parallel rays |
| Occlusion culling (`hzbTest.slang` and its CPU twin `occlusionMath.ts`) | boxes projected from the eye, depth `near / z` | corners projected through the lens (`lensProject`'s arithmetic: slopes, spans, offsets) and depth through the matrix's depth terms, with a margin for those terms' rounding where they cancel (CS-1297) |
| Point and spot lights (`lights.ts`, `lights.slang`, the froxels in `surface.slang`) | froxels sliced from the eye | froxels whose side planes pass through their edge rays (where those start and how they lean), sliced logarithmically from the eye point where the rays meet, or from as far before the near plane as the grid is deep where they don't (`froxelDepth`, CS-1297) |

Still assumed, and left to their own items:

- The orbit, globe and inspect controllers turn a pixel into an angle with `fovy` and cast rays from the camera's position. They move to `@cesium/navigation` (CS-1124); the orthographic camera's controller is CS-218.
- The sky's rays all start at the camera's position. For an orthographic view the rays' origins differ by its extent, kilometers at most, which the atmosphere's scale doesn't show.
- `@cesium/measure`'s screen-space curve sampling and the Viewer's screen-space error probe take a field of view.
- Horizon culling, the body occluders and globe fog still see from the camera's position, so a view whose rays don't meet there has none of them (`noEyePoint`). Occlusion culling, the occlusion feedback and the light grid have the general form (CS-1297).
- Translucency's moments order layers by distance from the camera's position (`surface.slang` `momentDepth`, on a logarithmic scale from the near plane). Along an orthographic ray, layers the same distance either side of the camera's position tie, and layers behind it order wrongly. The general order is the distance along the pixel's ray from its start (`lensStart`), which through one eye point is `length(relPosition)` itself, so a perspective image needn't change; it waits on its own item, after CS-1117.

`test/projectiveCamera.test.ts` checks that no package's sources or shaders branch on a projection kind. It is a lexical guard only: it catches names and strings for a kind and tests of the matrix's w row, not a branch written another way.
