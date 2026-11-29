# Viewer inputs

**Experimental.** The declaration is at `cesium-viewer-inputs/0.1`, and any 0.x release may change it. It is the engine's side of a contract with the styling runtime (`docs/design/styling-runtime.md`, section 4.3), not application API: nothing here is exported from the package's entry points. The API review (CS-102) settles its public form. CS-1206 built it.

The declaration is `VIEWER_INPUTS` in `viewerInputs.ts`. A style's plan names the inputs it reads, and `resolveViewerInputs` checks them against the declaration and against what one content supplies.

## An input

Each input has:

- **A name:** dotted, each part lower camel case, as `view.metersPerPixel`.
- **A type:** an IR type (`ir/types.ts`): `bool`, `int`, `float`, `float2`, `float3` or `float4`.
- **A unit:** `none`, `ratio`, `meters`, `radians`, `seconds`, `pixels`, `metersPerPixel` or `metersPerMeter`. Units are IR types (CS-1139), so a style that reads an input in another unit is refused, never converted. Today's IR has no unit types yet, so this list stands in for them: when CS-1139 builds them, the two lists become one.
- **A reference,** where the unit alone doesn't say what the value is measured from: a datum, a reference frame or a time scale.
- **A rate:** where it varies, the IR's rate (`uniform`, `feature`, `vertex`, `fragment`).
- **A cadence:** when it changes. `load` is when content loads or unloads, `cameraMove` is when a view's camera or viewport changes, `tick` is possibly every pass of the engine loop, and `write` is when an application or a runtime job writes it.
- **A side:** where the viewer supplies it, `cpu`, `gpu` or `both`.
- **`since`:** the declaration version that added it.

A family is a set of inputs whose members the content declares. Its prefix fixes the rate, cadence and side, and each member's type and unit come from the content.

## The entries in 0.1

| Input                     | Type         | Unit             | Rate    | Cadence    | Side | Reference                                                       |
| ------------------------- | ------------ | ---------------- | ------- | ---------- | ---- | --------------------------------------------------------------- |
| `camera.position`         | `float3`     | `meters`         | uniform | cameraMove | cpu  | the world's body-fixed reference frame (Earth-fixed for Earth)  |
| `camera.direction`        | `float3`     | `none`           | uniform | cameraMove | both | the same reference frame                                        |
| `camera.up`               | `float3`     | `none`           | uniform | cameraMove | both | the same reference frame                                        |
| `camera.fieldOfView`      | `float`      | `radians`        | uniform | cameraMove | both | across the viewport's larger dimension                          |
| `camera.near`             | `float`      | `meters`         | uniform | cameraMove | both |                                                                 |
| `camera.viewportSize`     | `float2`     | `pixels`         | uniform | cameraMove | both |                                                                 |
| `view.metersPerPixel`     | `float`      | `metersPerPixel` | vertex  | cameraMove | both | ground meters one pixel spans at the point                      |
| `view.scaleDenominator`   | `float`      | `ratio`          | vertex  | cameraMove | both | meters per pixel over the standard 0.28 mm pixel                |
| `time.seconds`            | `float`      | `seconds`        | uniform | tick       | cpu  | UTC, seconds since 1970 without leap seconds (the scene clock)  |
| `terrain.height`          | `float`      | `meters`         | vertex  | load       | both | height above the body's ellipsoid (WGS84 for the Earth)         |
| `terrain.gradient`        | `float2`     | `metersPerMeter` | vertex  | load       | both | rise per meter east and per meter north along that ellipsoid    |
| `state.<column>` (family) | the column's | the column's     | feature | write      | both | per-feature state columns, keyed by stable ID (CS-1108, CS-338) |

- **The camera's position and time are CPU only.** Uniform-rate work is evaluated once on the CPU in float64 (`ir/rates.ts`), and neither Earth-fixed meters nor seconds since 1970 survive float32. A GPU form, in render space, would be a new entry.
- **The map scale** uses the OGC standardized rendering pixel, 0.28 mm (`STANDARD_PIXEL_METERS`), for paper units.
- **Terrain on the CPU** is sampled by two jobs on the engine's workers, `TerrainSource.sampleJob` (`globe/terrainSample.ts`). Every step per point runs on a worker:
  - the first job finds each point's finest loaded tile from an index of the tile tree that holds addresses only, walking each point's path by address, so a point costs its path's depth;
  - the second job reads only the tiles the points use, each sent once and without normals, for the height, the slope and the clip regions.

  The page walks the tile tree once per call to build the index, copies the points once, and copies each used tile's surface once. It does nothing per point. The answers are those of `TerrainSource.sampleHeight`: height above the body's ellipsoid (WGS84 for the Earth; a terrain source today is the Earth's), and the gradient is the slope of the tile's triangle, constant over the triangle. Where nothing is loaded, inside a clip region, within about 6 micrometers of a pole (where east has no direction), or where a tile unloads between the two jobs, the sample is missing (a `found` flag of 0, and NaN). The jobs register nothing; the signal cancels both.

- **Terrain on the GPU** (a texture) is declared, and nothing supplies it yet: `NOT_YET_SUPPLIED` lists it, and every content refuses it, whatever its own supply says.

## Versioning

The rules are the IR's (`ir/FORMAT.md`, "Versioning").

- **A version** is `cesium-viewer-inputs/<major>.<minor>`.
- **In 0.x**, a viewer reads its own version only, and refuses every other, naming both.
- **From 1.0, a minor version only adds** entries, families or optional fields. A released entry never changes its name, type, unit, reference, rate, cadence or side; a change is a new entry under a new name. `test/viewerInputs.test.ts` holds 0.1's entries as released.
- **A request of a newer minor** is read by what the viewer knows: its unknown fields are ignored, and an input the viewer doesn't declare is refused by name.
- **A request of the viewer's minor or older** is read strictly: an unknown field is refused, and so is an input added after the request's version.
- **Another major version** is refused, naming both.

## Refusals

`resolveViewerInputs` throws a `ViewerInputError` that names the input, and the content's kind where one is given, never a declared content name (CS-1101). It refuses:

- an input the declaration doesn't have, or a state column the content doesn't declare;
- an input in another type or another unit than its own;
- an input on a side the viewer doesn't declare, one this content doesn't supply, or one in `NOT_YET_SUPPLIED`;
- an input requested twice.

## Lifetime

Nothing here registers with the engine. A standing query over these inputs, when one exists, belongs to its world and ends with it (CS-1049).
