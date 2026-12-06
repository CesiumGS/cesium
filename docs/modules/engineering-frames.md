# Engineering frames, grids, placement and snapping

Moved from the `cesium` package's README (CS-932), which now says what the package is for people who install it. The text is unchanged except for the links that the move broke. Paths such as `src/frames` are the ones the notes were first written with.

## Engineering frames

**Engineering frames** (`src/engineering`). An `EngineeringFrame` is a design
CRS on a body: a projected CRS such as a State Plane zone, with an optional
site transform, in the CRS's own units. PROJ does the projection and datum
work. The engine's `Ellipsoid` does geodetic to body-fixed, and body-fixed
coordinates are in meters, as everywhere else. The proj entry
(`cesium/proj`, `src/proj/index.ts`) exports all of it: the frame,
placement and alignment types, and `loadProj`,
`gridFactors`, `resolveOperation`, `listOperations`, `crsUnits`,
`crsDefinition` and `MOON_GEOGRAPHIC_CRS` with their types (`CrsRef`,
`CrsUnits`, `RecordedOperation`, `OperationCandidate`, `GridFactors`,
`ProjApi`, `LoadProjOptions` and `ResolveOptions`).

```ts
import { EARTH } from "./src/index.ts";
import {
  EngineeringFrame,
  designPoint,
  gridFactors,
  loadProj,
} from "./src/proj/index.ts";

// Browser: base is where the dev server serves the store's `proj/`. Name the
// grid files the frame will need. Node: base is the store's `proj/` path.
const proj = await loadProj({
  base: "/frames-data/proj/",
  grids: ["us_noaa_g2018u0.tif"],
});
const site = EngineeringFrame.create(
  {
    name: "Site",
    body: EARTH,
    // California zone 3 (US survey feet) with NAVD88 heights (US survey feet).
    crs: { format: "wkid", authority: "EPSG", wkid: 6420, vcsWkid: 6360 },
    site: {
      origin: [6_000_000, 2_100_000, 0],
      rotation: 0.2182,
      scale: 1.0000375,
    },
  },
  proj,
);
const p = designPoint(site, [1200, 800, 35]); // e, n, u in design units
const xyz = site.toBodyFixed(p.design); // ITRF meters
site.fromBodyFixed(xyz); // back to design coordinates
site.operation.accuracy; // 2.015 m: PROJ's stated accuracy, undefined if none
gridFactors(site, p.design).combinedFactor; // grid = ground x this
```

- **CRS references** (`CrsRef`) follow the 3D Tiles 2.0 draft's
  `EXT_geospatial_crs`: `{ format: "wkid", authority, wkid, vcsWkid?, epoch? }`
  or `{ format: "wkt2", wkt2 }`. The draft has no site transform, placement
  mode or alignment. Those live on `EngineeringFrameDefinition` here.
  `epoch` (a decimal year) is the coordinate time of a time-dependent
  operation.
- **Recorded operations.** PROJ picks its "best" operation by which grids are
  installed, and can pick one whose grid is missing. A frame resolves its
  operation once, at creation (`resolveOperation`). It takes the first
  candidate whose grids are all loaded, or the `pipeline` you pin. It keeps
  that operation's PROJ string (`frame.operation.pipeline`) and uses it in
  both directions. If every candidate needs a grid that is not loaded,
  `create` throws and names the file (NAVD88 heights without
  `us_noaa_g2018u0.tif`, for example). It never falls back to a ballpark
  transform unless you pass `allowBallpark: true`, and then the accuracy is
  undefined. A frame with a `geoidFallback` never takes a ballpark, even with
  `allowBallpark` (with both, the fallback replaces a ballpark where PROJ
  offers only ballparks), and under `tidalSurfaces` its NAVD88 step takes
  neither the fallback nor a ballpark.
  A frame on a bound CRS (a BOUNDCRS or TOWGS84) also reports accuracy as
  undefined, so `meters` is undefined: PROJ states no accuracy for
  transformation parameters the CRS carries itself. The operation's inverse is
  refined against its forward, so `fromBodyFixed` reverses `toBodyFixed` to
  1e-6 m (about three times the PROJ calls), and throws if it cannot.
  `listOperations(proj, source, target)` lists the candidates PROJ offered,
  as plain data: each one's name, PROJ string, accuracy, area of use, the
  grids it reads and which of them are missing, and whether it is a ballpark.
  `resolveOperation` records the first one that qualifies. Both take an
  optional `areaOfInterest` (`{ west, south, east, north }` in degrees):
  without one PROJ keeps only operations whose area covers the whole source
  CRS, so for a large datum such as ED50 only the ballpark is left; with a
  box around your coordinates the transformations that cover them are listed
  and can be recorded.
- **Units** come from the CRS, never from an assumption. `frame.units` holds
  the horizontal unit's name and meters per unit (a US survey foot is
  1200/3937 m, about 0.3048006096 m; an international foot is 0.3048 m), and
  `frame.metersPerHeightUnit` the height unit's. A design height is in the
  vertical unit, or in the horizontal unit when the CRS has no vertical axis.
  A geographic CRS is refused: design work happens on a grid.
- **Site transforms.** `site` takes local site-grid coordinates `(e, n, u)`
  in design units to the projected CRS's coordinates in the same units:
  `[E, N] = [E0, N0] + scale · R(rotation) · [e, n]` and `U = U0 + u`.
  `rotation` is in radians, counterclockwise from the CRS's grid east.
  `scale` is the site scale factor: an iModel GCS's Helmert scale, or a DOT
  project's ground-to-grid factor. Height is not scaled, and the inverse is
  exact. `origin` is in CRS units.
- **The body.** PROJ stops at the body's geographic CRS: EPSG:4979 for the
  Earth, and `MOON_GEOGRAPHIC_CRS` (IAU_2015:30100) for the Moon. PROJ's
  database has no 3D lunar CRS, so that one is 2D. A lunar height passes
  through unchanged, as height above the 1,737,400 m sphere. ITRF is treated
  as WGS84.
- **Rigid placement.** `RigidPlacement` maps design coordinates to body-fixed
  meters by one rotation, a uniform scale and a translation, as an iModel's
  `ecefLocation` and `EXT_georeference` do. It is exact at its anchor and sags
  away from it as the body curves from the tangent plane: 7.80 m at 10 km
  from the anchor. Its rigid scale ignores the site scale too (it is the
  unit conversion only). Use `frame.toBodyFixed` for anything long.
- **Grid factors.** `gridFactors(frame, design)` gives the projection's
  `pointScale` k, the `elevationFactor` R/(R + h), their product
  `combinedFactor` and the grid `convergence` (radians, from true north to
  grid north, positive east). They come from PROJ's `proj_factors`, evaluated
  at the geodetic position of the design point's grid coordinates. R is the
  ellipsoid's geometric-mean radius there and h is the ellipsoidal height in
  meters. Grid distance = ground distance × combined factor, as CAD practice
  has it. The site scale is separate and not in the factor.
- **Alignments.** An `Alignment` is lines, circular arcs and clothoid spirals
  in design (site-grid) coordinates, with an optional vertical profile of
  grades and parabolas. Pass `alignments` on the definition and read them
  from `frame.alignments`.
  - `pointAt(station, offset?)` gives design E, N (and the elevation, with a
    profile). `stationOffset(point)` gives `{ station, offset, elevation? }`.
    `elevationAt` and `azimuthAt` read the profile and the heading.
  - Azimuth is clockwise from grid north. A positive radius curves left. The
    offset is positive to the right of the direction of travel.
    `azimuthAt` is continuous from `startAzimuth` and is not reduced to
    [0, 2π).
  - Spirals use Fresnel integrals (`fresnel(t)`), exact to float64.
  - A point whose perpendicular foot lies before the start or after the end
    throws "outside the alignment". Nothing is extrapolated. A point
    equidistant from two elements takes the lower station.

**Design measurements.** `measure` and `measureSpan` also take a `DesignPoint`
at both ends (a `MeasurePoint` is a `FramePoint` or a `DesignPoint`). Every
result above still applies, because the design points are first placed in the
body-fixed frame. When both ends are design points in one frame, the result
adds `design`:

| Field                       | Meaning                                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| `design.unitName`           | The horizontal unit's name, with `metersPerUnit` (from PROJ)                                 |
| `design.distance`           | Distance between the design coordinates, in design units: what a CAD tool reports            |
| `design.horizontalDistance` | The same for E, N alone, in design units                                                     |
| `design.delta`              | b − a in design coordinates (E, N in the horizontal unit, U in the height unit)              |
| `design.combinedFactor`     | `{ a, b, mean }`: the grid factors at each end and their mean for the line                   |
| `design.convergence`        | `{ a, b }`: the CRS's grid convergence at each end, radians (the site rotation is not in it) |
| `design.siteScale`          | The frame's site scale (1 without a site)                                                    |

The ground (true) distance is about `design.distance × design.siteScale ×
metersPerUnit / combinedFactor.mean`. For 10,000 ftUS in California zone 3
with a site scale of 1.0000375, that predicts 3048.32435 m against a
measured 3048.32434 m. `options.alignment` names one of the frame's alignments
and adds `alignment`: `{ name, a, b }`, the station and offset of each end. A
name the frame lacks throws, and an end outside the alignment makes the call
throw (in `measureSpan`, that sample records the error).

**The `projection` accuracy term.** Each design end adds a term with source
`projection`. Its size, in meters, is PROJ's stated accuracy for the frame's
recorded operation (2.015 m for NAD83(2011) + NAVD88 to WGS 84 with GEOID18).
When PROJ states none (a pinned pipeline, or an operation with no accuracy),
or the operation is a ballpark one, the term's `meters` is `undefined`, and
so is the statement's `meters`. The term's `note` names the frame, the grids
and the ballpark case.

**Where PROJ comes from.** PROJ 9.7.1 is not an npm dependency: proj.js's npm
package downloads its binaries on every install. `npm run setup` fetches
proj.js v0.9.2's GitHub release, checks each tarball against a pinned SHA-256
and keeps `proj_capi.mjs`, `proj_capi.wasm`, `proj_capi.node` and `proj.db`
under `proj/` in the frames store (see the frames data in
[tools/dyno/README.md](../../tools/dyno/README.md)). The WebAssembly build serves
the browser and the native build serves Node. Both expose the same PROJ C API.
Nothing loads PROJ until a frame is created. The only npm dependency is
`@emnapi/runtime` 1.8.1, which the WebAssembly build needs. PROJ's own files
are pinned in `src/engineering/projPins.ts`, which setup and the loader share.
The browser hashes the glue, the WebAssembly and `proj.db` before using them,
and imports the glue from a Blob URL of the bytes it checked, so what runs is
what was hashed. Node re-hashes `proj.db` against the pin and the native
`.node` against setup's manifest entry (its extracted hash differs by
platform). A mismatch is refused, naming the file and both hashes.

**Grids** (`src/engineering/proj.ts`, `gridCatalog.ts`). PROJ reads exactly the
grids loaded explicitly, in the browser and in Node alike; nothing it finds
lying around counts.

- **The catalog is the trust root.** PROJ-data 1.25.0's `files.geojson`
  (331,044 bytes) and `copyright_and_licenses.csv` are pinned by SHA-256
  (`PROJ_DATA_CATALOG`). Every grid's name, size, SHA-256, agency and license
  come from them. A name that isn't a current (not removed) catalog key is
  never fetched or loaded.
- **`GridSource` and its layout.** `gridSource({ base })` reads
  `<base>files.geojson` and `<base>copyright_and_licenses.csv`, checks both
  against the pins and parses the catalog. Grids are then `<base><name>`:
  cdn.proj.org's own layout, so any mirror with that layout is a source.
  cdn.proj.org sends no CORS headers, so in the browser grids come from your
  own server (the dev server's `/proj-grids/`, or a mirror). A newer catalog
  is taken with `catalogSha256`, `licensesSha256` and `version`.
- **`loadGrids(proj, source, names)`** checks every name first, then fetches
  (browser) or reads (Node) each grid, checks its length and SHA-256, and puts
  it where PROJ looks: the WebAssembly file system, or a private per-process
  staging directory beside `proj.db` in Node. PROJ must then find it at
  exactly that path. A TIN or deformation-model `.json` is confirmed by
  building the operation that reads it. `loadedGrids(proj)` lists what is
  loaded. A Node process supports one PROJ base. `loadProj`'s `grids` option
  is `loadGrids` over `gridSource({ base })`, and omitted it loads none.
- **One rule for every operation.** An operation may read only plain-named
  grids that `loadGrids` verified, whether it came from PROJ's own choice, a
  pinned pipeline or a tileset's declaration. Anything else is refused before
  PROJ creates it.
- **`/proj-grids/`** is the dev server's grid endpoint
  (`scripts/projGrids.mjs`). It mounts only when the store's catalog matches
  the pin. It serves the store's `grids/`, and the first time a page on the
  same site asks for a grid that isn't stored it fetches it from
  cdn.proj.org, verifies it against the catalog, caches it and serves it.
  Only a name that is exactly a current catalog key is served: there is no
  path traversal, no other origin, no redirect followed, the catalog's size
  is the cap, at most two fetches run at once, a request from another origin
  on the same site gets only stored grids and one from another site gets
  nothing, and error bodies say nothing (details go to the server log).
  `/frames-data/` doesn't serve `grids/` or `*.partial` files; its `proj/`
  serves only the pinned GEOID18 grid, which setup verified.

**`EngineeringFrame.load`** is `create` after fetching the grids the best
operation needs: `EngineeringFrame.load(definition, { proj, grids })`. It
lists PROJ's candidates within `definition.areaOfInterest`, loads the missing
grids of the first accurate (not ballpark) candidate whose grids the catalog
has (for a pinned pipeline, the grids it names), then resolves as `create`
does. Without `grids` it is `create`. `frame.gridCredits` names the agency,
license and PROJ-data version of each grid the operation reads.

- **Better candidates.** A candidate skipped because its grids aren't loaded
  is recorded in `operation.betterCandidates`, with the grids it needs, when
  it is better: not a ballpark, a strictly smaller stated accuracy, and the
  same vertical grids as the chosen operation (PROJ's stated accuracies don't
  compare geoid models, so one that swaps GEOID18 for GEOID99 isn't better).
  A design measurement then warns `coarser-operation`, and the `projection`
  term's note names them.
- **Pinned pipelines** are structured: a `Pipeline` (global parameters and
  steps), with `parsePipeline` and `formatPipeline`, values held to a
  character allowlist both ways. `pipelineGrids` reads every grid key
  (`grids`, `nadgrids`, `geoidgrids`, `xy_grids`, `z_grids`, `file`,
  `model`), with `@` marking an optional grid. A pin that matches one of
  PROJ's candidates keeps that candidate's stated accuracy; one that matches
  none states none. The corridor and Phoenix pin GEOID18 this way, because
  PROJ ranks NADCON5 with GEOID99 (±1.14 m) ahead of GEOID18 (±2.015 m).
- **Geoid fallbacks are opt-in and named.** `geoidFallback: "EGM96" |
"EGM2008"` applies only when the compound CRS's horizontal part resolves
  with no missing grids and its vertical part does not. Design heights are
  then read as that model's heights, `frame.fallback` says which model
  replaced which vertical CRS and why, and the operation is the fallback
  CRS's. The `geoidFallback` accuracy term is undefined, never small, unless
  you give `fallbackSigma` (meters), and a measurement warns
  `geoid-fallback`. EGM2008's grid is 80.6 MB and loads whole.
- **A height system with no grid** throws, naming the vertical CRS and what
  was checked: for example "no PROJ-data grid relates it to the ellipsoid"
  for MLLW depth (EPSG:5866) unless `tidalSurfaces` is given, or that its
  grids are on another horizontal datum, naming the CRS to use instead.
- **Depth axes.** `CrsUnits.verticalDirection` is `"down"` for a depth CRS:
  a depth of +10 lies 10 units below 0, and a rigid placement's up axis
  points down. **Tidal and chart datums** work where PROJ-data has a grid:
  Denmark's lowest astronomical tide, DKLAT(2023) (EPSG:25832+10550,
  `dk_sdfi_dklat_2023.tif`), is tested. `proj.db` 9.7.1 relates the Dutch LAT
  depth only by a ballpark.
- **NOAA's tidal datums are an optional dataset.** MLLW depth (EPSG:5866), MLW
  depth (5867), MHW height (5868) and MHHW height (5869) aren't in PROJ-data.
  `npm run setup -- --tidal` (off by default; `--tidal=<region>,…` for fewer
  regions, `npm run setup -- --help` for the flags) downloads NOAA's VDatum
  regional zips to `~/.cesium-bench/tidal` (or `TIDAL_DATA_DIR`), each pinned
  by length and SHA-256; nothing is committed or re-hosted. Hand a frame the
  surfaces (`tidalSurfaces: loadTidalSurfaces(…)` from
  `scripts/tidalData.mjs`, an interim home until the loader moves into
  `@cesium/crs` (CS-1986), or `tidalSurfaces(regions)` from your own reads of
  NOAA's GTX grids) and it resolves the CRS as NAVD88 height through PROJ,
  then adds NOAA's sea-surface topography and the datum's surface. The
  accuracy is PROJ's for the NAVD88 height (it holds about 2 m for
  NAD83(2011) to WGS 84) and NOAA's published maximum cumulative uncertainty
  (one standard deviation, random errors only: NOAA's study leaves out
  subsidence and sea level rise) for the loaded regions that have the datum
  within `areaOfInterest`, or all of them without one, as the root of the sum
  of squares; `frame.tidal` records NOAA's part, and NOAA's caveats for those
  regions (near Bath, Maine; the Mississippi River Delta to Lake
  Pontchartrain) in `notes` and the operation's description. A
  `geoidFallback` doesn't apply to the NAVD88 step: without GEOID18 the frame
  throws. Where two regions overlap, the finer grid wins; NOAA's software
  uses a priority list this doesn't read. A position no loaded region covers
  throws. Without the surfaces the frame fails as before, saying the datum is
  unavailable and to run setup with its flag. MTL, DTL and local mean sea
  level have no EPSG vertical CRS and aren't reachable. Puerto Rico and the
  Virgin Islands (whose base datum isn't NAVD88) aren't fetched.

**Placement modes** (`src/engineering/placement.ts`). A `TilesetPlacement` says
how a tileset's design coordinates become drawn positions, and the exact way
back:

- `placeRigid(frame, anchor)`: one rigid transform at the anchor, as an
  iModel's `ecefLocation` does. It is exact at the anchor and sags away from
  it: 7.96 m at 10 km and 31.6 m at 20 km on the corridor.
- `placeReprojected(frame)`: every vertex through the frame's recorded
  operation, with no sag.

Each has `displayed(design)` (body-fixed meters, as drawn), `designOf(position)`
(its exact inverse, so a measurement agrees with the design data in either
mode) and `displayError(design)` (how far the placement draws the point from
where it truly is; 0 when reprojected).

`georeferenceTileset(tileset, { proj, grids })` places a tileset by its
declaration (below): it loads the frame with `EngineeringFrame.load`, builds
the declared placement, checks a rigid one against the tileset's root
transform (`checkRigidTransform`) and sets `tileset.placement`.
`Tileset3D.load` only parses the declaration (`tileset.georeference`); PROJ
loads when `georeferenceTileset` is called. Each refusal is an error and a
`tileset.warnings` entry: a tileset that declares nothing (no placement is
guessed), a `modelMatrix` other than the identity, a WKT2 PROJ's strict parser
refuses, two declared CRSs that aren't the same CRS, a declared grid that
isn't a current catalog key, a frame that doesn't load, or a rigid anchor the
root transform disagrees with. `tileset.placement` is the whole tileset's
design placement; `Tile.placement` is still a content's model placement.

**Picking design coordinates.** `pickDesign(view, x, y, tilesets)` takes CSS
pixels from the view's top-left and resolves a `DesignPick`: the body-fixed
`position`, the listed tileset and feature hit, and `design` coordinates when
that tileset has a placement. Design coordinates come only when the position,
the feature and the camera all come from one frame and the hit tile's bounds
contain the position; if the camera moved during the pick it is tried once
more, then only the position returns. Over the sky it resolves undefined.
`tolerance` is one CSS pixel's footprint at the hit, in meters.

**Snapping**, split as CesiumJS 1.x splits it (`src/engineering/snap.ts`):

- **The client side, `ClientSnapService`** (1.x's `Scene#snap`), snaps at once
  to what is drawn, on the CPU over the triangles that tiles keep with
  `retainGeometry: true`. From `pickDesign`'s hit it takes the nearest vertex
  within the aperture (`point`), else the nearest edge point (`segment`), else
  the surface. Points the hit draw's own triangles hide from the camera are
  passed over. The tolerance is the tile's geometric error, and no client snap
  is exact. A 200,000-vertex draw snaps in about 3 ms. Plan 5 replaces it with
  a GPU snap pass.
- **The server side, `SnapService`** (1.x's `SnapService`), snaps against the
  source design data. It takes a `ServiceSnapRequest` (the tileset, the
  feature, `testPoint`, `closePoint`, the camera, the canvas size and the
  aperture) and an `AbortSignal`. The design globe's exact alignment snap is
  one.
- **`refiningSnap(request, client, server, onUpdate, signal)`** shows the
  client's snap at once (`provisional`), then updates it with the server's.
  A server answer that is malformed, claims `exact` with a tolerance, puts
  `design` anywhere but where the placement draws `snapPoint`, lands outside
  the aperture or behind the camera, or is hidden by the hit draw is refused,
  with a warning on the tileset, and the client snap stands. Aborting stops
  further updates.
- **A `SnapResult`** has `snapPoint` (the answer to use; with `design`, the
  exact design point), `hitPoint` (where the cursor hit), `kind`, `normal`,
  `curve`, `tolerance`, `exact` and `source`. `shownPoint`, at most 2 m from
  `snapPoint`, is where to draw the marker when the exact point lies inside
  the drawn mesh, such as an alignment's profile grade line under a median
  barrier. Readouts use `snapPoint` and `design`.

**The pick term.** A design point made from a pick or a snap carries
`obtained: { how: "pick" | "snap", tolerance, kind? }`, and `measure` adds a
`pick` accuracy term for it: the pick's pixel footprint, the client snap's
geometric error, or 0 for an exact snap.

**`BENTLEY_engineering_frame`** (`src/engineering/georeference.ts`) is a vendor
extension in `tileset.json`'s `extensions` that declares a tileset's design
CRS and placement:

```json
"extensions": {
  "BENTLEY_engineering_frame": {
    "name": "Mainline",
    "body": "EARTH",
    "crs": {
      "format": "wkid",
      "extensions": {
        "EXT_geospatial_crs_wkid": { "authority": "EPSG", "wkid": 6420, "vcsWkid": 6360 }
      }
    },
    "site": { "origin": [6082000, 2111500, 0], "rotation": 0.218, "scale": 1.0000375 },
    "areaOfInterest": { "west": -122.5, "south": 37.5, "east": -121.5, "north": 38.2 },
    "placement": { "mode": "rigid", "anchor": [0, 0, 0] },
    "pipeline": "+proj=pipeline +step …"
  },
  "BENTLEY_alignments": { "alignments": [ … ] }
}
```

- **It builds on `EXT_geospatial_crs`.** `crs` has the 3D Tiles 2.0 draft's
  object shape: `format` plus an `EXT_geospatial_crs_wkid` or
  `EXT_geospatial_crs_wkt2` companion (the draft's `epoch` is a decimal-year
  string). It maps to `CrsRef` unchanged.
- **It composes with what exists.** The source CRS comes from
  `EXT_geospatial_crs_source` (CesiumGS/glTF#131, an open draft), else
  `ESRI_crs` (3D Tiles 1.1), else our `crs`. All present must agree, judged by
  PROJ, or the tileset is refused naming both. The body comes from
  `3DTILES_ellipsoid` when present. The area of interest comes from the root
  bounding volume unless `areaOfInterest` overrides it. A tileset with only
  `ESRI_crs` gets a warning and no placement, because nothing says which mode.
- **What the draft lacks, and this adds:** the placement mode (`rigid` with
  an `anchor` in design coordinates, or `reprojected`), the site transform
  with its scale (`site`: origin, rotation and scale, as IFC 4.3's
  `IfcMapConversionScaled`), a declared pinned `pipeline` (only catalog grids,
  and only allowlisted operations and keys) or `geoidFallback` with
  `fallbackSigma`, and alignments, as their own extension,
  `BENTLEY_alignments`, beside it. Alignment segments use IFC 4.3's
  `IfcAlignment` segment types (`LINE`, `CIRCULARARC`, `CLOTHOID`,
  `CONSTANTGRADIENT`, `PARABOLICARC`); the field names are ours, and
  `georeference.ts` maps each to IFC's.
- **A rigid tileset uses the standard root `transform`,** equal to the rigid
  placement's matrix, and a reprojected one is plain Earth-fixed tiles, so
  both draw in any 3D Tiles 1.1 viewer.
- **Every string is untrusted.** A WKT2 must start with a WKT2 CRS keyword,
  may hold no PROJ tokens or `PARAMETERFILE` paths outside the catalog, is at
  most 65,536 characters and goes through PROJ's strict WKT parser. There are
  at most 64 alignments of at most 4,096 segments each. A malformed field
  throws a `GeoreferenceError` naming its JSON path, and nothing is guessed.
  The old name, `EXT_engineering_frame`, is still read, with a warning.

## Credits

**Credits.** The EPSG Dataset in `proj.db` is credited to IOGP, under its
terms of use (https://epsg.org/terms-of-use.html). PROJ and proj.js are MIT.
Each PROJ-data grid carries its own license, from the pinned
`copyright_and_licenses.csv`, and a frame names them in `gridCredits` as
`"<agency> (<license>), via PROJ-data 1.25.0"`; a page that shows a grid's
result credits it. The grids setup stores by default:

| Grids                                   | Agency                                                          | License       |
| --------------------------------------- | --------------------------------------------------------------- | ------------- |
| GEOID18, CONUS NADCON, California HPGN  | US National Oceanographic and Atmospheric Administration (NOAA) | Public domain |
| EGM96, EGM2008 (opt-in)                 | US National Geospatial Intelligence Agency (NGA)                | Public domain |
| OSTN15, OSGM15                          | Ordnance Survey                                                 | BSD-2-Clause  |
| AUSGeoid2020                            | Geoscience Australia                                            | CC-BY-4.0     |
| JPGEO2024, GSIGEO2011                   | Geospatial Information Authority of Japan                       | CC-BY-4.0     |
| RDNAPTRANS2018 (rdtrans2018, nlgeo2018) | Nederlandse Samenwerking Geodetische Infrastructuur (NSGI)      | CC-BY-4.0     |
| FIN2000, YKJ to ETRS-TM35FIN            | National Land Survey of Finland (MML)                           | CC-BY-4.0     |
| DKLAT(2023)                             | Danish Agency for Data Supply and Infrastructure                | CC-BY-4.0     |

NOAA's VDatum tidal surfaces (opt-in, `--tidal`) are credited to NOAA/NOS
(NGS, Office of Coast Survey and CO-OPS), as NOAA's terms ask, and a frame
that reads them lists that credit last in `gridCredits`.

Other grids in the catalog carry other licenses: OGL-Canada-2.0, the Etalab
Open Licence (France), CC-BY-SA-4.0, CC0-1.0 and the Data licence Germany,
among others. `GridCatalog.credit` reads each from the CSV.
