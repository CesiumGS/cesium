# cesium-runtime reads outside sources on the client: vector sources and documents into 3D Tiles, and imagery and terrain services (design note, 2026-12-04)

**What this holds:** The design CS-1755 asks for, and CS-1754's c1. It says how cesium-runtime reads MVT tiles, PMTiles archives, PostGIS (through a server the app names), GeoParquet, GeoJSON, KML and KMZ, and CZML on the client, and turns them into 3D Tiles content that any viewer reading 3D Tiles draws (sections 3 to 7). It covers how CZML's and KML's time-bound values carry over (section 5), which imagery and terrain services the runtime reads and which stay raster overlays (section 8), whether 2.0 reads these sources through the transcoder or keeps direct paths (section 9), how other viewers share it through cesium-runtime's C interface and Cesium Native (section 10), and what 1.x does for MVT today (section 11). Each choice is given as options with a recommendation; the decisions are written out in section 12 so the main session can file them as they stand. **The note settles none of them, and nothing here is built.**

**Read first:** "At a glance" (section 1), "The transcoder's shape" (section 3), "2.0's own path" (section 9), the decisions (section 12) and "Not decided here" (section 17).

**What it read.** Main at `421b9a0848`, 2026-12-04, for the repository's code and design notes; main at `2ff6cf6ec6` the same day for the owner's answers on Cesium Native (CS-1777, CS-1778, CS-1779) and CS-806's drop (every file this note cites from the repository is unchanged between the two, by `git diff`); CS-1457's note on `hitld/CS-1457-native-design` at `597ea142a9`, its fact-checked version (not merged when read); CesiumJS 1.x's `main` at `3a48f70a49` (this repository's `origin/main`, fetched 2026-12-04), read with `git show`. A claim about this repository is marked _checked_ (read on that commit, in the file named) or _unverified_. Every outside fact cites a source in section 16 by its number (S1, S2…), with its URL, the section or lines, and the date read. 1.x's facts cite its files and lines at `3a48f70a49` in place. "Can't tell" means the sources read don't say. Type sketches fix ideas; they aren't an API.

**Marks on each part:**

- _Exists_: built on main, _checked_.
- _Design_: this note's proposal, cheap to change before anything is built on it.
- _Open_: a decision for the owner, in section 12.

**Its inputs:**

- CS-1755's done-when, with the owner's words of 2026-12-04: "i also want it to be the place where to do transcoding of other tile based things into 3D tiles, like MVT PBTiles, PostGIS, GeoParquet, stuff like that. it wouldn't be as full-fledge as the backend tiling service (ion or otherwise), but would cover the usecase that 1.x already does: transcoding MVT into 3D tiles for rendering in CesiumJS. I want the runtime to cover that, too, so it can be shared across viewers". The owner's "PBTiles" is read as PMTiles, and the note covers both MVT tiles and PMTiles archives.
- The owner's later words the same day: "looking at the handbook, czml, kml, and geojson can come in through the new cesium-runtime client-side tiling path", and, on imagery and terrain, "Into the transcoding design" (CS-1755's notes).
- CS-1754 (the milestone, alpha.1), its clauses c1 to c5 and its check.
- [vector-seam.md](vector-seam.md) (CS-1461): layer 1, what to draw; records built in the engine (CS-1681, answered: "engine jobs to start").
- The owner's answers of 2026-12-04 on CS-1457's decisions, which this note follows:
  - **CS-1777 (B):** Cesium Native becomes a thin shell over cesium-runtime, or the runtime replaces it in the plugins. "For purposes of this work, let's assume that cesium-runtime will be adopted by the native team", so the runtime's long-term features are decided in this project. Its starting scope is styling, tile decoding, tile selection and client-side tile transcoding, plus what else helps to share across viewers, math libraries perhaps (CS-1783 proposes that design).
  - **CS-1778:** the plugins go through a thin Native, with direct use of the runtime explored. No shader code goes through the runtime to the renderers: only declarative styling languages, and the output is "gltfs and vectors in a renderer agnostic form". Our own native viewer is 2.0 on a native WebGPU (CS-1782 proposes the spike). And "this project should only concern itself with 2.0 and the cesium-runtime": how Cesium Native changes, and how the plugins use it, is a parallel project.
  - **CS-1779:** a C interface over the same job types and plain-data payloads as the WebAssembly module, with a cbindgen header checked in CI (CS-1781 proposes building it); the interface, the payload formats and the styling languages each carry their own version, with exact pins until 1.0; the runtime moves to its own repository before any outside project links it. Rust in Native's build is the parallel project's.
  - **CS-806** (Cesium Native in WebAssembly) is dropped: 2.0 takes its tiling from the runtime, not from Native.
- CS-1457's note, `docs/design/cesium-runtime-and-cesium-native.md` on its branch at `597ea142a9`, for the rules its answers kept: the host owns threads, memory and I/O (its sections 4.3 and 4.4), ownership and errors at the C interface (its section 5.2), and versioning (its section 5.3).
- [wgsl-input.md](wgsl-input.md) and [styling-runtime.md](styling-runtime.md): the runtime's front ends, its private tree, evaluation by columns, its output primitives.
- [content-source-seam.md](content-source-seam.md): `SourceKind`, `ContentSource`, selection kinds, sinks, Jobs, the shared budget.
- CS-1649 (planned; its note isn't written): which parts of tile selection and content decoding move into the runtime. This note doesn't decide it (section 17).
- The direct-path items CS-557 (MVT), CS-661 (GeoJSON), CS-659 (KML and KMZ), CS-658 (CZML), CS-663 (PostGIS), CS-664 (GeoParquet); the imagery and terrain items CS-279, CS-810 (done), CS-818 and CS-1319 (proposals); CS-1683 (vectors at ten million features, planned), which consumes section 7's tiler.

## 1. At a glance

```text
                         cesium-runtime, on the client (WebAssembly in browsers; C natively, CS-1779)
  outside sources        ---------------------------------------------------------------------------
  MVT  {z}/{x}/{y}  --+   readers      feature columns      tiler                 writers
  PMTiles (ranges)    |   (one crate   (float64 geometry,   (a tree for           A: 3D Tiles 1.1: tileset JSON,
  PostGIS via a       +-> per format) -> typed properties, ->  untiled sources;  ->    glb + EXT_mesh_features +
    server (MVT or    |                identity, time)        overzoom)               EXT_structural_metadata
    OGC API Features) |                                                               -> any 3D Tiles viewer
  GeoParquet (ranges) |   the host fetches every byte the runtime asks for        B: layer-1 rows
  GeoJSON, KML, KMZ,  |   (2.0's host.fetch; Native's IAssetAccessor)                -> 2.0's vector seam
  CZML             ---+
                          imagery and terrain (12.4's C): the runtime decodes COG, LERC and height grids,
                          then plans each service's requests; images stay raster overlays each renderer blends
```

| Choice | Recommendation | Status | Where |
| --- | --- | --- | --- |
| The transcoder's shape | Readers into one columnar form, a tiler, and two writers (3D Tiles, and rows for 2.0); the host does all I/O | Design | 3 |
| How 2.0 reads these sources | B: through the runtime's readers and rows; the 3D Tiles writer for other viewers, held to the same features by a parity test | Open | 9, 12.1 |
| CS-557, CS-661, CS-659, CS-658 | Narrow to 2.0's source kinds over the runtime's jobs | Open | 9.6, 12.1 |
| CS-663, CS-664 | Replaced by the runtime's readers | Open | 9.6, 12.1 |
| CZML's and KML's time-bound values | D: a split. Availability as feature metadata in the tiles; sampled values (positions, orientations, articulations) in a side channel the viewer evaluates through the runtime | Open | 5, 12.2 |
| Vector content in glTF | The drafts Cesium's own readers already take: `3DTILES_content_gltf_vector`, `EXT_mesh_polygon`, line strips with primitive restart; no extension of our own | Open | 6.3, 12.3 |
| Imagery and terrain | C, staged: imagery stays raster overlays, never 3D Tiles; the runtime decodes COG, LERC and height grids first, then takes the services' protocol logic as plain-data jobs, so every viewer shares it. CS-279 moves | Open | 8, 12.4 |
| The second viewer (c4) | CesiumJS 1.x, through the same WebAssembly job types, as 1.x's first dependency on the runtime, after CS-1439 says how 1.x loads it. Cesium Native is a parallel project (CS-1778): offered the same job types through the C interface, asked nothing here | Open | 10, 12.5 |
| Cesium Native and the plugins | A parallel project (CS-1778): the note states what the runtime offers them and leaves their changes out of its decisions | Decided (CS-1777 to CS-1779) | 10.2, 17 |
| New dependencies | Own readers for MVT and PMTiles; crates for Parquet, ZIP and XML, each format in a module loaded on first use; the 3D Tiles validator as a test dependency | Open | 12.6 |
| A hosted tiling service | A non-goal: named only as what the client leaves out | Decided (CS-1755) | 3.4 |

## 2. What exists today

All _checked_ on `421b9a0848` unless marked.

- **cesium-runtime** (`cesium-runtime/README.md`, `Cargo.toml`): a Rust workspace with the private style tree, four empty front ends (`front-3d-tiles-style`, `front-maplibre`, `front-shapefile`, `front-mvt`), the shader module, the styling runtime (one job, `scale_column`), the 3D Tiles decoder crate (`cesium-3d-tiles`, empty; CS-1437 fills it with the tile table) and the WebAssembly module. The only third-party crate is naga, and the runtime's own module doesn't link it. Its jobs are pure functions of their payload on a host's worker, with columns transferred in and out ("How a viewer runs it"). No crate reads any source format.
- **2.0's content-source seam** (`packages/core/src/source/`): `SourceKind`, `ContentSource`, the selection kinds `tree`, `whole`, `derived` and `push`, and sinks. `FeatureBatch` (`source/types.ts`) is columnar vector features: geometry kind, float64 positions in EPSG:4979 or EPSG:4978, offsets, holes, property columns and a clamp mode, `none`, `terrain` or `all`.
- **No loader in 2.0** for MVT, PMTiles, GeoJSON, KML, CZML, PostGIS or GeoParquet (content-source-seam.md, "Where today's code stands", and a search of `packages/core/src` for the format names, _checked_).
- **2.0's glTF path and vector content** (`packages/core/src/io/gltfParse.ts`, `buildMesh`): mode 0 is skipped ("points not drawn yet"); modes 1 to 3 become a one-pixel `line-list`, unlit; `EXT_mesh_features` and `EXT_structural_metadata` are read.
- **Imagery and terrain providers** (CS-810, done): `ImageryProvider` (`globe/ImageryProvider.ts`) with `fetchTile`, tile matrix sets and box requests; `TerrainProvider` (`globe/TerrainProvider.ts`) with two formats, `"quantized-mesh"` and `"heightmap"` (a grid of heights over the tile's rectangle), on the geographic quadtree. Quantized mesh decodes in TypeScript (`globe/quantizedMesh.ts`). Imagery is composited per receiver tile into slices (surface-projection.md, section 5.2).
- **The vector seam** (vector-seam.md): records are built in the engine's jobs from `FeatureBatch`-shaped rows (CS-1681); cesium-runtime hands over layer-1 rows.
- **1.x** transcodes MVT into a glb per tile in memory and draws it as vector primitives (section 11).
- **Cesium Native** reads vector 3D Tiles today and rasterizes them into an overlay (`VectorTilesRasterOverlay`, since v0.61.0), and converts GeoJSON into glTF (`CesiumVectorData::GltfConverter`) (S38; section 10.2).

## 3. The transcoder's shape

### 3.1 Four stages, two writers

```text
 host (2.0, Cesium Native, 1.x)                cesium-runtime (Rust; WebAssembly in browsers, C natively)
 -----------------------------                 ---------------------------------------------------------
 fetches every byte it is asked for  --bytes-->  readers, one crate per format: MVT, PMTiles, GeoJSON,
 (host.fetch, IAssetAccessor)        <--needs--    KML and KMZ, CZML, GeoParquet, OGC API Features
                                                      |
                                                      v
                                                 the feature columns: one canonical form (section 3.2)
                                                      |
                                                      v
                                                 the tiler: a tile tree for an untiled source,
                                                 overzoom past a tiled source's last level (section 7)
                                                      |
                                    +-----------------+------------------+
                                    v                                    v
                     writer A: 3D Tiles 1.1                  writer B: layer-1 rows
                     tileset JSON, subtrees, glb             (vector-seam.md, section 3), as
                     with feature metadata (section 6)       FeatureBatch-shaped columns
                     -> any viewer that reads 3D Tiles       -> 2.0's vector seam (section 9)
```

- **Readers** know one format each. A reader never fetches: it says what bytes it needs (a URL, or a byte range of one), and the host fetches them and passes them in (section 3.3). It turns what it reads into the feature columns, keeping each feature's source identity and properties.
- **The feature columns** are the one form every reader writes and every writer reads (section 3.2). A new source is a new reader and nothing else (section 4.9).
- **The tiler** gives an untiled source (a GeoJSON file, a KML document, a GeoParquet file, a page of OGC API Features) a tile tree, and cuts a tiled source's last level into deeper tiles on demand (section 7).
- **Writer A** writes 3D Tiles 1.1: tileset JSON, implicit-tiling subtrees, and one glb per tile with its features' metadata. It is what the owner asked for, and what any viewer that reads 3D Tiles draws.
- **Writer B** hands the same tile's features as the vector seam's layer-1 rows, so a viewer whose vector path takes features (2.0) skips writing a glb and parsing it again. Section 9 weighs it against reading writer A's output.

Both writers read the same columns from the same tiler, so a feature has the same key, the same properties and the same tile in both. A test holds them to that (section 6.5).

_Design._ The runtime's layering rule holds (`cesium-runtime/README.md`, "The layers", _checked_): readers and writers depend on the feature columns' crate only, the tiler on the same, and `cesium-runtime-wasm` on all of them. None depends on the styling crates. Styling an MVT layer stays the front ends' job (`front-mvt`, `front-maplibre`), over the schema the reader reports.

### 3.2 The feature columns

One batch per (source layer, tile), the plain data a job returns. It is the runtime's counterpart of 2.0's `FeatureBatch` (`packages/core/src/source/types.ts`, _checked_), with three additions:

| Part | What it holds |
| --- | --- |
| Geometry | Per feature: point, line or polygon (multi-part as parts); float64 positions in a named CRS (EPSG:4979, degrees and meters, after a reader converts MVT's tile-local integers or a GeoParquet file's CRS); offsets per feature and per part; ring starts per polygon. Straight segments only: no planned source carries curve pieces, so CS-1693's answer ("decide when the first one is planned") stands |
| Properties | Typed columns, one per property name in the layer's schema, with a validity bit set for a missing value (CS-1142) |
| Identity | Per feature: the source's own ID where it has one (MVT's `id`, GeoJSON's `id`, KML's `id`, CZML's packet `id`), else its row in the source; and the content key it came from. 2.0 makes the stable ID from these (CS-815) |
| Time (addition) | Optional per feature: an availability as intervals (begin, end, in TAI seconds from a stated epoch), for KML's `TimeSpan` and `TimeStamp` and CZML's `availability` (section 5) |
| Clamp intent (addition) | `none`, `terrain` or `all`, as `FeatureBatch.clamp` |
| Source extras (addition) | What a writer may carry but the columns don't model: a KML style's ID, a folder path, a CZML packet's sampled parts (section 5). Each reader lists its extras by name |

**The schema** is per source layer: property names and types. A format whose values are typed per feature (MVT's values, GeoJSON's properties) gets its column type from the values seen: one type if they agree, a string column if they don't, with the reader's notice naming the property. A schema can grow as tiles arrive (MVT layers differ per tile); 2.0's schema already grows additively (`content-source-seam.md`, "A schema that grows additively, live", _checked_).

### 3.3 The host does the I/O

The runtime does no I/O (CS-1457's design, section 4.4, on `hitld/CS-1457-native-design` at `597ea142a9`; CS-1779's answer keeps the C interface over the same job types and plain-data payloads). So a source is a small state machine the host drives:

1. **Open.** The host passes the source's options (its URL template or URL, its kind, the layers wanted, a CRS where the format leaves it open). The runtime answers with what it needs first: a TileJSON, a PMTiles header (a byte range at the file's start), a GeoParquet footer (a byte range at its end), or a whole document.
2. **Feed.** The host fetches each need through its own fetch (2.0's `host.fetch`, so credentials, proxies and the origin's request window apply; Native's `IAssetAccessor`) and passes the bytes in. The runtime answers with more needs, or with the source's index: the tree's shape, the schema, the extent, the credits it found.
3. **Per tile.** The host asks for a tile by key, the runtime answers with the bytes that tile needs (an MVT URL, a PMTiles range, a GeoParquet row group's ranges, or nothing for a tile cut from data it already has), and the host feeds them back and receives the tile's output from writer A or B.

**State stays plain data.** A job is a pure function of its payload (`cesium-runtime/README.md`, "How a viewer runs it", _checked_), so the index a source builds (a PMTiles directory, a GeoParquet file's row-group boxes, an untiled source's tile index) is returned to the host as buffers, counted against its byte budget, and passed back with each tile's job. A worker never holds a source's state between jobs. For an untiled source this means the whole document is parsed once, into columns cut to a coarse tile index; a deeper tile's job takes only its parent's slice (section 7.1). _Design._

**Cancellation** is the host's: a tile it no longer wants is a job it doesn't run, or a result it drops (CS-1457, section 4.3).

### 3.4 What the transcoder is not

It covers what a client can do with one view's data, as the owner framed it. **A hosted or backend tiling service is a non-goal.** What the client transcoder leaves to one, and doesn't attempt:

- sources larger than a client can hold or index (section 7.3 says where the client stops);
- generalization that needs the whole dataset at once (merging features across tiles at low levels, building overviews ahead of time);
- results kept and shared across users or sessions;
- direct database connections: PostGIS only through a server the app names (section 4.3).

### 3.5 What the outputs carry (CS-1778)

The owner's answer on CS-1778 bounds every output of the transcoder: no shader code goes through the runtime to a renderer, only declarative styling languages are supported, and the output is glTF and vectors in a renderer-agnostic form. So:

- **Writer A** writes glTF in 3D Tiles: geometry and feature metadata, with no material shader, width or paint in the content (section 6.3).
- **Writer B** hands vector rows: float64 geometry, typed properties and identity, as plain columns (section 3.2).
- **The time side channel** (section 5.3) holds samples and their interpolation as plain columns, and its evaluator returns values as columns.
- **Imagery and terrain** (section 8) leave the runtime as request plans and, for the formats it decodes, pixel arrays or terrain meshes; blending imagery layers is each renderer's shading.
- **Styling** of transcoded content goes through the runtime's declarative front ends (3D Tiles styling, MapLibre expressions), over the schema a reader reports. A source's own styles, such as KML's, become properties a declarative default style reads (section 5.1), never shader text. Each renderer does its own material shading.

None of this changes the transcoder's shape: it was already data only. The answer makes it a rule.

## 4. The sources

Each source below says what it is, how the runtime reads it, whether it comes tiled, and what carries over. Every reader writes the feature columns of section 3.2.

| Source | Arrives as | Tiled? | Reads by | What doesn't carry over |
| --- | --- | --- | --- | --- |
| MVT | One protobuf tile per URL | Yes, by its server | URL per tile | Nothing of the geometry; layer order and styles live in a separate style document |
| PMTiles | One archive; tiles by byte range | Yes | Header, directories, tile ranges | Raster tile types (they are imagery, section 8) |
| PostGIS | Through a server: MVT tiles, or OGC API Features pages | Tiles: yes. Features: no | URL per tile, or pages by box | Anything the server doesn't expose |
| GeoParquet | One file; row groups by byte range | No | Footer, then row groups | Rows a viewer can't hold (section 7.3) |
| GeoJSON | One document | No | The whole document | Foreign members (kept as named extras) |
| KML and KMZ | One document, or a ZIP of one | No | The whole document | Tours, screen overlays, photo overlays (section 5.1) |
| CZML | A document or a stream of packets | No | Whole, or packet by packet | Sampled values go to the side channel (section 5.3) |

### 4.1 MVT

What it is (S1): Google Protocol Buffers; a tile is a set of named layers, each with features, a key list, a value list and an `extent` (default 4096) in integer tile coordinates, origin at the upper left, Y down. Geometry types are UNKNOWN, POINT, LINESTRING and POLYGON, each covering its multi form; "Geometry collections are not supported." Commands are MoveTo, LineTo and ClosePath, with zigzag parameters relative to a cursor. An exterior ring has positive area by the surveyor's formula in tile coordinates. A feature's `id` is an optional uint64 that "SHOULD be unique among the features of the parent layer". Values are string, float, double, int64, uint64, sint64 or bool. On projection: "A Vector Tile SHOULD NOT contain information about its bounds and projection"; "Web Mercator is the projection of reference"; and "Vector Tiles MAY be used to represent data with any projection and tile extent scheme".

How the runtime reads it:

- **Where the tiles are** comes from the host: a URL template with `{z}`, `{x}`, `{y}`, or a TileJSON the host fetched, and a tiling scheme: Web Mercator by default, or a tile matrix set the source declares (OGC's 2D Tile Matrix Set covers both top-left and bottom-left row origins, S32). The tile itself never says.
- **Decode:** one job per tile, protobuf to columns. Tile coordinates convert to longitude and latitude by the scheme's inverse, in float64, then to EPSG:4979 at height 0 (MVT has no heights). Rings are grouped into polygons by their signed area, as the spec defines.
- **Geometry past the tile's edge** (the spec's buffer, S1, "MAY extend past the bounds") is kept for clipping by the writer (section 6.3) and dropped from rows to 2.0, which clips nothing it is handed.
- **Identity:** the feature's `id` where present, else its index in the layer for that tile only. A feature with no `id` that spans tiles is two features; that is the source's limit, stated, not fixed.
- **A 404 or 204** is an empty tile, as 1.x does (section 11).

### 4.2 PMTiles

What it is (S2): "a single-file archive format for tiled data": a 127-byte header, a root directory that MUST lie in the first 16,384 bytes "so that latency-optimized clients can retrieve the root directory in advance", JSON metadata, optional leaf directories, and tile data. Tile IDs run along Hilbert curves from zoom 0. Tile types are MVT, PNG, JPEG, WebP, AVIF and MapLibre Vector Tile; compression none, gzip, brotli or zstd. For MVT tiles, the metadata MUST contain `vector_layers` as in TileJSON 3.0. The spec doesn't say "range request"; its 16 KiB rule and per-entry offsets are what make one work (S2: implied, not stated). The specification is public domain, or CC0; the reference code is BSD-3.

How the runtime reads it: the first need is bytes 0 to 16,383; the header and root directory give the zooms, bounds, tile type and compression; a tile's need is its directory's entry (a leaf directory's range first, when the root points to one) and then its byte range. The directories it has read are the source's index, held by the host (section 3.3). MVT tiles then take section 4.1's decode. An archive of raster tiles is imagery (section 8), not this reader's.

### 4.3 PostGIS, through a server the app names

A browser reaches PostGIS only through a server. PostGIS makes MVT itself: `ST_AsMVT` is "An aggregate function which returns a binary Mapbox Vector Tile", with the feature ID from version 3.0, and `ST_AsMVTGeom` "Transforms a geometry into the coordinate space of a MVT (Mapbox Vector Tile) tile, clipping it to the tile bounds if required" (S3). Open-source servers over it serve either form (S4, S5, S6):

- **MVT tiles:** pg_tileserv at `/{schema}.{table}/{z}/{x}/{y}.pbf` (S4), and Martin, which serves PostGIS, PMTiles and MBTiles (S6). These are section 4.1's reader, with a URL template.
- **Features:** pg_featureserv implements OGC API - Features (S5): `/collections/{name}/items` with `bbox` and `limit`. OGC API - Features Part 1 pages by `next` links, takes a four-number `bbox` as WGS 84 longitude and latitude, and lets a server cap `limit` (S7). The runtime reads these pages as GeoJSON (section 4.5) into an untiled source, asked for by box: each tile of the tiler's tree (section 7.1) is one `bbox` query, followed through its `next` links until done.

So **PostGIS is not a reader of its own:** it is the MVT reader against a tile server, or an `ogc-features` reader against a feature server, and the app names the server. Credentials stay the host's (section 3.3). This is what CS-663's "through a server the app names" asks.

### 4.4 GeoParquet

What it is (S8, S9, S10): Apache Parquet with a required `geo` key in the file's key-value metadata. Version 1.1.0 allows WKB or GeoArrow's single-geometry encodings, and a `covering` column holding each row's box. The main branch is now 2.0.0, which requires Parquet's native `GEOMETRY` or `GEOGRAPHY` logical types holding WKB. Parquet has had geospatial types and per-row-group box statistics since format 2.11 (March 2025). The CRS defaults to `OGC:CRS84`, with axis order always (x, y). Parquet's footer is at the file's end: "Readers are expected to first read the file metadata to find all the column chunks they are interested in." GeoParquet has no spatial index: row groups are "the unit at which a reader can skip data spatially", and the distribution guide asks for spatially ordered data in row groups of 50,000 to 150,000 rows.

How the runtime reads it: the first need is the file's tail (the footer length, then the footer); the footer's row groups, each with its box from the native statistics or the covering column, are the source's index. The tiler (section 7.1) maps each tile to the row groups whose boxes meet it, and a tile's need is those row groups' geometry and property column chunks. A file that isn't spatially ordered has row groups whose boxes cover the world, so every tile needs every row group; the reader says so once, naming the file. A CRS other than CRS84 needs a reprojection the runtime doesn't have; that file is refused by name until one exists (2.0's `@cesium/crs` is TypeScript; whether the runtime gets one is not decided here). Both 1.1's encodings and 2.0's native types are read.

### 4.5 GeoJSON

What it is (S11, RFC 7946): Point, MultiPoint, LineString, MultiLineString, Polygon, MultiPolygon and GeometryCollection; Feature and FeatureCollection. Coordinates are always WGS 84 longitude and latitude in decimal degrees, and "An OPTIONAL third-position element SHALL be the height in meters above or below the WGS 84 reference ellipsoid". Exterior rings are counterclockwise. A geometry that crosses the antimeridian "SHOULD be represented by cutting it in two". A feature's `id` is a string or number; "foreign members" MAY appear. It defines no time.

How the runtime reads it: the whole document, in one job, into columns cut to a coarse tile index (section 7.1). A GeometryCollection's parts become features of their own kinds that share one feature key. Nested property objects and arrays become JSON text in a string column. Foreign members are kept as named extras for the host, not drawn.

### 4.6 KML and KMZ

What it is (S12, S13; OGC KML 2.3): an XML grammar "for display in an earth browser". `Document` holds features, shared styles and schemas; `Folder` nests; `Placemark` has a geometry: Point, LineString, LinearRing, Polygon, MultiGeometry, Model, Track and MultiTrack. Altitude modes are `clampToGround`, `relativeToGround` and `absolute` (`altitudeMode`, section 9.20), and KML 2.3 adds `seaFloorAltitudeMode`, with `clampToSeaFloor` and `relativeToSeaFloor`, each falling back to the ground on land (sections 9.21 and 16.2). Time is `TimeStamp` (one `when`) or `TimeSpan` (`begin`, `end`, either open), inherited down the feature hierarchy. `Region` with `Lod` gates content by screen size; `NetworkLink` loads more KML, refreshed `onChange`, `onInterval` or `onExpire`, and by view `never`, `onRequest`, `onStop` or `onRegion`. `ExtendedData` carries `Data` and typed `SchemaData`. Overlays are `GroundOverlay`, `ScreenOverlay` and `PhotoOverlay`; tours exist. A KMZ is a ZIP whose main KML file lies at the archive's root; if more than one KML file is at the root, the first entry (in the archive's own, unsorted order) is the main one. `doc.kml` is only the conventional name and takes no precedence (Annex C). Stored and deflate compression at least.

What carries over, and what doesn't, is section 5.1.

### 4.7 CZML

What it is (S14): "a JSON format for describing a time-dynamic graphical scene", an array of packets, each one object by `id`, which later packets update or `delete`. Any property may hold one value, values over time intervals, or time-tagged samples with `epoch`, `interpolationAlgorithm` (LINEAR, LAGRANGE, HERMITE), `interpolationDegree` and forward and backward extrapolation. `availability` says when an object exists. The document packet holds the clock. Graphics are billboard, box, corridor, cylinder, ellipse, ellipsoid, label, model (with `articulations` and `nodeTransformations`), path, point, polygon, polyline, polylineVolume, rectangle, tileset and wall, and AGI's sensor and analysis types. Documents can stream packet by packet. CZML is not a standard of any standards body (the guide hopes "to one day formalize" it).

What carries over, and what doesn't, is section 5.2.

### 4.8 What none of these readers do

- **Fetch anything:** the host does (section 3.3).
- **Hold a source's state in a worker between jobs:** the host holds the index.
- **Style:** a reader reports the schema; the front ends style (wgsl-input.md, section 6.1).
- **Reproject between arbitrary CRSs:** readers convert only what their format defines (MVT's tile scheme, GeoJSON's fixed CRS84, KML's WGS 84) and refuse the rest by name.

### 4.9 How a new source joins

_Design._ A new format is:

1. **A reader crate** in the runtime, depending only on the feature columns' crate, with three functions: `open` (options in, needs or an index out), `tile` (index and key in, needs out), and `decode` (index, key and bytes in, feature columns out). Its tests decode recorded files with no network.
2. **Its job types** in the WebAssembly module (and later the C interface), with no change to the writers or the tiler.
3. **A thin source kind in 2.0** (section 9.5): it claims assets by kind or media type and names the job types as its decoders.

FlatGeobuf, Shapefile (whose styling front end exists, empty), GPX and GeoPackage would each join this way; none is planned here.

## 5. Time and documents

### 5.1 KML: what carries over

| KML | Carries over as | Why |
| --- | --- | --- |
| Placemark with Point, LineString, LinearRing, Polygon, MultiGeometry | Features in the columns | Geometry the vector path draws |
| `altitudeMode` | `clampToGround` to clamp intent `terrain`; `absolute` to the heights given; `relativeToGround` to clamp intent `terrain` with the heights as offsets, a property the style and the viewer read | The columns carry one clamp intent per batch, so one batch per altitude mode |
| `seaFloorAltitudeMode` (`clampToSeaFloor`, `relativeToSeaFloor`) | Read as `clampToGround` and `relativeToGround`, with the mode kept as a property and the reader's notice naming it. _Design._ | A viewer clamps to the one terrain surface it has, which is the sea floor where its terrain carries bathymetry; the spec's own fallback on land is the ground |
| `Folder` and `Document` nesting | A `folder` property: the path of folder names, and a per-folder show a viewer can toggle through the style | A tree of folders is a document's structure, not a tile's; a property keeps it pickable and stylable |
| `Style`, `StyleMap` and `styleUrl` | The resolved normal style as properties (line color and width, polygon fill and outline, icon reference, label scale) that a default style reads | The styling languages bind to properties (wgsl-input.md, section 6.1), so a KML style becomes data a style expression reads, not a second styling system. StyleMap's highlight style isn't carried |
| `ExtendedData`, `SchemaData` | Typed property columns from the `Schema`'s `SimpleField` types; untyped `Data` as strings | Feature metadata |
| `TimeStamp`, `TimeSpan` (and inherited ones) | Availability intervals on the feature (section 5.3) | Time of visibility |
| `Track`, `MultiTrack` (and `gx:Track`) | The side channel's samples, interpolated linearly (section 5.3) | A moving position over time isn't a static tile |
| `Region` with `Lod` | On a document's features: a minimum and maximum screen size per feature as properties a style reads. On a network link: the host's gate for loading it | Tiles have their own level of detail; Region's is the author's |
| `NetworkLink` | Reported to the host as a link with its refresh modes; the host fetches and opens it as a child source, and re-opens it on refresh | The runtime does no I/O and keeps no timers (section 3.3) |
| `Model` | Reported to the host as a placed glTF reference; the host loads it as a glTF source | A model is its own content, not a feature row |
| `GroundOverlay` | Reported as an image with its footprint; the host opens it as an imagery source | It is a raster (section 8) |
| `ScreenOverlay`, `PhotoOverlay`, tours | Not carried; listed as extras the host may act on | User interface and camera, not content |

### 5.2 CZML: what carries over

| CZML | Carries over as |
| --- | --- |
| `point`, `billboard`, `label` at a constant position | Point features; the billboard's image reference and the label's text as properties |
| `polyline`, `polygon` with constant positions | Line and polygon features |
| `wall`, `corridor`, `rectangle`, `ellipse`, `box`, `cylinder`, `ellipsoid`, `polylineVolume` | Not in the first readers. They are generated geometry, which the runtime's generators make (styling-runtime.md, section 4.4, `mesh`); a later item |
| Constant `properties` (custom) | Typed property columns |
| `availability` | Availability intervals (section 5.3) |
| Values over intervals (a color from 10:00 to 11:00, another after) | Small sets of intervals: as properties over intervals in the side channel; a constant if there is one interval |
| Sampled values: `position`, `orientation`, colors, scales, a model's `articulations` and `nodeTransformations` | The side channel (section 5.3) |
| `path` | A line drawn from the sampled position over its lead and trail times: the viewer's, from the side channel |
| `model` | Reported to the host as a glTF reference, placed by the side channel's position and orientation |
| `tileset` | Reported to the host, which opens a 3D Tiles source |
| `agi_*` sensors | Reported to the host with their pose from the side channel; drawing sensors is CS-673's |
| The document's `clock` | Reported to the host, which may set its clock from it |
| References (`"object1#billboard.scale"`) | Resolved by the reader where they point at constants; the side channel where they point at samples |
| Streaming (packets arriving over time, `delete`) | Feeds to an open source: each packet updates the reader's state, and the tiles it touches are invalidated and written again. The source is a `push` source in 2.0's terms |

### 5.3 How time-bound values carry over: the options

3D Tiles 1.1 has no time in its core (S16). The draft `3DTILES_time_dynamic` marks a whole content with `CONTENT_TIMESTAMP_START` and `CONTENT_TIMESTAMP_STOP`, often with multiple contents as keyframes (S23); its pull request is closed and unmerged. `3DTILES_content_conditional` is a draft too (S23). glTF animation drives node translation, rotation and scale (and, with `KHR_animation_pointer`, other properties) from samplers whose input is "time in seconds" with LINEAR, STEP or CUBICSPLINE (S18, S24). Whether 3D Tiles viewers drive a tile's glTF animation from a scene clock: can't tell; the 3D Tiles spec leaves visualization to the client (S16).

- **A. Feature metadata only.** Availability as two properties per feature (begin and end), and nothing else. Simple; every viewer that styles by properties can hide a feature outside its time. Sampled positions, articulations and interpolation are lost.
- **B. glTF animation.** Each moving object a node; sampled positions and orientations as animation samplers; other values through `KHR_animation_pointer`. It is standard glTF, but CZML's LAGRANGE and HERMITE interpolation, its extrapolation, its inertial reference frame and its availability don't map onto it, an object can't move between tiles, and whether a viewer plays it against its scene clock can't be told (above).
- **C. A side channel for everything time-bound.** Tiles carry only what never changes; all time-bound values, availability included, go in a separate output the viewer evaluates.
- **D. A split** (recommended). Two halves:
  - **Availability rides in the tiles,** as feature metadata: two `FLOAT64` properties, begin and end, in seconds from an epoch the tileset states in its own metadata (3D Metadata has no time type, S16), with no-data for an open end. A style's `show` compares them with the viewer's time (2.0's viewer input `time.seconds`, CS-1206), so a viewer that can't evaluate time still draws the features, and one that can hides them outside their intervals. A feature with several intervals has its intervals in a variable-length array.
  - **Sampled and interval values ride in a side channel:** per object, per property, its times, its values, its interpolation (algorithm and degree), its extrapolation and its reference frame, as plain columns. The runtime evaluates it: a job takes the channel and a scene time (or a run of times) and returns each object's values, by columns, so every viewer gets the same interpolation. 2.0 hands the evaluated poses to its motion model (CS-648) and its track path (real-time-tracks.md), which may interpolate linearly on the GPU between evaluated samples.

**Recommended: D.** It keeps the tiles useful to every viewer, puts only what can't be a tile in the side channel, and gives every viewer one evaluator instead of each writing CZML's interpolation again. Against A: it drops what CS-658 asks for (models, paths, articulations, sensors' poses). Against B: the mismatches above, and a format question no viewer's answer is known for. Against C: availability alone is the common case (KML's time spans), and it needs nothing beyond metadata. If `3DTILES_time_dynamic` is ratified later, per-content timestamps can be written beside D's properties for a tile whose features share one interval.

**The side channel's format, under D:** one of the runtime's payload formats, with its own version as CS-1779 answered (additive minor versions, an unknown version refused by name), and public once an outside host links a runtime release that carries it. Decision 12.2 uses the same wording. It is plain columns of samples and evaluated values, with no shader code (section 3.5).

## 6. The output

### 6.1 The tree: tileset JSON

Writer A writes 3D Tiles 1.1 (S16): a tileset JSON with `asset`, `geometricError` and `root`; glb content ("The primary tile format in 3D Tiles 1.1 is the glTF Tile Format", S16, TileFormats, line 31); `refine` `REPLACE` for sources whose deeper tiles redraw their parents (MVT, PMTiles, the tiler's generalized levels) and `ADD` where a tile adds features its parent lacks (the tiler's option for untiled sources, section 7.1).

- **A geographic tree uses implicit tiling** (S16): `subdivisionScheme` `QUADTREE`, `subtreeLevels`, `availableLevels`, and template URIs with `{level}`, `{x}`, `{y}`. The tiler's tree for untiled sources is geographic, so it fits: a quadtree halves each tile's `x` and `y`, which for a `region` are longitude and latitude (S16, ImplicitTiling, lines 104 and 114, normative); a non-normative example says the same, a child's region comes from "splitting the bounding regions of the respective parent tile at its center" (line 346). Subtrees carry availability, written from the tiler's index.
- **A Web Mercator tree doesn't fit implicit tiling,** since Mercator rows aren't evenly spaced in latitude, and a region splits at its center. So an MVT or PMTiles source is written as an explicit tree, its deeper levels as external tilesets (a content URI may point to "another tileset JSON to create a tileset of tilesets", S16, README line 163), one per subtree of a few levels, written when a viewer first asks for it, as 1.x makes children on first visit (section 11). _Design._ A source declaring a geographic tile matrix set (WorldCRS84Quad, S32) can use implicit tiling.
- **Bounding volumes** are `region`s in radians, EPSG:4979 (S16). Heights: the source's own range where it has heights; for clamped content, a range the host passes, defaulting to 1.x's −1,000 to 10,000 meters (section 11).
- **Geometric error:** for a tiled source, 1.x's rule, the ground size of one pixel of a 256-pixel tile at that level (`Scene/UrlTemplate3DTilesDataProvider.js:430-436`), halving per level, so selection matches what the source's server designed for. For the tiler's tree, the simplification tolerance used at that level (section 7.1).
- **URIs are the host's to serve:** writer A's output is answered from memory (a blob URL, or a host's request hook) when a viewer asks for a tile, and is written to files only if a host saves it.

### 6.2 Properties to feature metadata

Per tile, `EXT_mesh_features` and `EXT_structural_metadata` (S17): a `_FEATURE_ID_0` vertex attribute, one feature ID set per primitive pointing at a property table, and one class per source layer, with the schema embedded in each glb, as 1.x's MVT builder does. Both extensions are Cesium's ("Status: Draft" in their READMEs on Cesium's glTF fork; the Khronos pull requests are open, S17), and are what 3D Tiles 1.1 links for feature metadata (S16) and what 2.0, 1.x and Cesium Native read today (section 2, section 11, S38).

| Source type | Metadata type |
| --- | --- |
| MVT `string` | `STRING` |
| MVT `float` | `SCALAR` `FLOAT32` |
| MVT `double`; JSON numbers; KML `float`, `double` | `SCALAR` `FLOAT64` |
| MVT `int64`, `sint64`; KML `int`, `short` | `SCALAR` `INT64` (`INT32` where the declared type is narrower) |
| MVT `uint64`; KML `uint`, `ushort` | `SCALAR` `UINT64` (`UINT32` where narrower) |
| `bool` | `BOOLEAN`, unless a feature lacks it (below) |
| Mixed types across features | `STRING`, with the reader's notice naming the property |
| JSON objects and arrays | `STRING`, as JSON text |
| Parquet columns | Their own type, where 3D Metadata has it; `STRING` otherwise |
| Availability (section 5.3) | Two `FLOAT64` properties, or variable-length arrays for several intervals |

**A missing value** is the property's `noData`. 3D Metadata allows `noData` "for any `type` except `BOOLEAN`" (S16), so a boolean that some feature lacks is written as `UINT8` with 0, 1 and a `noData` of 255. 1.x writes missing numbers as NaN (section 11); this writer uses `noData`, which is the spec's way.

**The class's name** is the source layer's name (MVT layer, KML document, GeoParquet file), made a valid identifier. 1.x adds a `_layer` property instead; here the layer is the class, so nothing is added to every row.

### 6.3 Geometry, and which vector extensions

**What glTF says** (S18): modes 0 POINTS to 6 TRIANGLE_FAN, and "This specification does not define size or style of non-triangular primitives (such as points or lines)... Points and Lines SHOULD have widths of 1px". Draco compresses only TRIANGLES and TRIANGLE_STRIP (S19), so it can't carry points or lines; `KHR_mesh_quantization` and `EXT_meshopt_compression` are ratified and can (S19).

**What exists for vector content**, all drafts:

- `3DTILES_content_gltf_vector` (S22): on a content, `{"vector": true, "clip": bool}`. Points are mode 0, polylines mode 3 with primitive restart between lines, polygons mode 4 with `EXT_mesh_polygon`; with `clip`, the content's bounding volume may extend past the tile's (a buffer), and clients SHOULD clip at the tile's edge. "Visual representation of vector data in 3D Tiles is left undefined by this specification." Status Draft; its pull request is open; its README says it is written against 3D Tiles 2.0, its tracking issue says 1.1 (a conflict in the sources, S22).
- `EXT_mesh_polygon` (S22): polygons as triangles with each polygon's triangle range. Draft, pull request open.
- Primitive restart: `EXT_mesh_primitive_restart` is "Complete" in Khronos's repository; `KHR_mesh_primitive_restart` is an open proposal (S21). The vector draft names the KHR one (S22).
- `BENTLEY_materials_line_style` (Draft: width in screen pixels and a 16-bit pattern) and `BENTLEY_materials_point_style` (Complete: a diameter in CSS pixels), on Cesium's glTF fork's `vendor-extensions` branch (S20).
- `CESIUM_mesh_vector`: written by 1.x's MVT builder and marked deprecated in 1.x's own loader (section 11). Not found in either glTF repository (S22).

**Who reads them today:** 1.x reads `3DTILES_content_gltf_vector`, `EXT_mesh_polygon` and `CESIUM_mesh_vector` (section 11). Cesium Native's `VectorTilesRasterOverlay` reads points, line strips and polygons with `EXT_mesh_polygon` (an older form in TRIANGLES, the current in LINE_LOOP, by its own comment) and rasterizes them into an overlay (S38). 2.0 reads none of them (section 2).

**The options** (decision 12.3):

- **A. Cesium's drafts, as they stand** (recommended): `3DTILES_content_gltf_vector` on each content, `vector: true`, `clip: true`; POINTS; LINE_STRIP with primitive restart; TRIANGLES with `EXT_mesh_polygon`; the features' metadata as 6.2. No width or style in the content: styling is the viewer's, from the properties.
- **B. 1.x's MVT shape** (`CESIUM_mesh_vector`): readable by 1.x now, deprecated by 1.x itself.
- **C. Plain glTF only:** lines and triangles every viewer draws as meshes, with no vector meaning, so no viewer clips at tile edges or treats a polygon as one feature.
- **D. A new extension of our own** for what the drafts lack (clamp intent, widths in meters, curve pieces).

Recommended: **A.** Two readers (1.x, and Native's overlay) take it today, it is where Cesium's own vector work is going, and the transcoder's output is made on the client each time it is asked for, not stored, so following a draft as it changes costs a writer change, not a migration of data. The writer records which draft text it follows in the tileset's `asset` (`generator`, or its version), so a viewer can tell. **Clamp intent stays out of the content:** draping is a viewer's load option (1.x's `heightReference`, 2.0's `FeatureBatch.clamp`), as it is in 1.x today. Against D: a public format of our own is a one-way door the drafts make unnecessary for now. CS-1778's answer (glTF and vectors in a renderer-agnostic form, no shader code) fits A as it stood, so the recommendation is unchanged. Under CS-1778, nothing is asked here of the Cesium Native team: Native's `VectorTilesRasterOverlay` reads A's drafts today (S38), which the parallel project can use as it chooses.

**The geometry written:**

- Positions as float32 offsets from the tile's center in EPSG:4978, with the center in the node's `translation`, as 1.x does; `KHR_mesh_quantization` where it fits the tile's size.
- Polygons triangulated in the runtime (an ear-clipping triangulator, as 2.0's fills use `earcut`, vector-seam.md, section 2), after densifying long edges so they follow the ellipsoid at the tile's tolerance (2.0's fills do this at 100 meters by default, vector-seam.md, section 6.2).
- Lines across the antimeridian are cut, as RFC 7946 asks of GeoJSON (S11), for every source.
- Clipping: with `clip: true`, geometry is kept a buffer past the tile's edge and the content's bounding volume grows to hold it (S22); the reader of the content clips.

### 6.4 Validation

- **The 3D Tiles validator** (S25): Apache-2.0, npm `3d-tiles-validator` 0.6.1, a command line tool and a library; "supports version 1.0 and version 1.1"; checks tileset JSON, implicit tiling, 3D Metadata including binary property tables, `EXT_mesh_features` and `EXT_structural_metadata`, and runs glTF content through the glTF Validator. Whether it accepts `3DTILES_content_gltf_vector` and `EXT_mesh_polygon` without errors: can't tell; it doesn't name them (S25).
- **The glTF Validator** (S26): Apache-2.0, npm `gltf-validator`, compiled to JavaScript; it doesn't check `EXT_mesh_features` or `EXT_structural_metadata` (the 3D Tiles validator does).
- **How it runs:** in 2.0's tests (Node), over writer A's output for recorded sources, a tileset written to a temporary folder outside the repository. A failure names the file and the validator's message. CS-1754's c2 asks that it pass. If the validator refuses the draft vector extensions, the test lists those messages as expected, by name, and nothing else passes silently.
- **In the runtime's own tests** (Rust): each writer's output is read back by a small glb reader in the tests, and checked for the features, keys and properties the reader produced.

### 6.5 Parity between the writers

One test reads the same recorded tiles through writer A and writer B and checks, per tile: the same features by key, the same properties and types, and positions that agree within writer A's float32 bound (half a float32 step at the tile's largest offset from its center, about a millimeter or less for tiles a few kilometers across: to be stated by the test, not assumed). It runs in 2.0's unit project, with no GPU. This is what lets 2.0 draw from writer B while other viewers read writer A.

## 7. Tiling on the client

### 7.1 A tile tree for an untiled source

_Design._ For GeoJSON, KML, CZML's static parts, GeoParquet and OGC API Features:

- **The scheme:** the geographic quadtree, "two tiles at level 0" with rows from the north, as 2.0's `TilingScheme.geographic` has it (_checked_, `globe/TilingScheme.ts`), so it fits implicit tiling (section 6.1): an explicit root whose two children are each the root of an implicit quadtree.
- **Open:** the whole document (or GeoParquet's row-group boxes, or nothing for a feature server) is read once; features are cut to the tiles of a coarse level, the first level where no tile holds more than a bound of bytes (a host option), and the slices are returned to the host as the source's index.
- **Deeper tiles, on demand:** a tile's job takes its parent's slice and cuts its own: geometry clipped to the tile with a buffer, and simplified to the level's tolerance. Points are kept or thinned by a rule the host chooses (keep all; or keep one per grid cell at coarse levels, refining `ADD`).
- **Stopping:** a tile stops dividing when its slice is under a vertex bound, or at a maximum level; its geometric error is then 0.
- **Identity:** a feature keeps its source key in every tile and at every level, since all tiles are cut from one index: a pick, an edit or a style state names the same feature at any level (CS-815).
- This is the mechanism; how far it must scale, and its memory targets, are CS-1683's.

### 7.2 Overzoom past a tiled source's last level

- The source's last level (MVT's server maximum, PMTiles' max zoom) is known at open (PMTiles' header; a TileJSON's `maxzoom`; or a host option for a bare template).
- Below it, a child tile is cut from its ancestor at the last level: its features clipped to the child's box with a buffer, no new detail, and its geometric error halving per level until a host's maximum overzoom (for example six levels). The child's content is new; its source bytes are the ancestor's, fetched once.
- **The limit:** an MVT tile's coordinates are integers in its extent (4,096 by default, S1), so overzooming _n_ levels leaves 4,096 / 2ⁿ units across the child; at six levels, 64. The reader says so: overzoom adds no precision.
- 1.x has none (section 11).

### 7.2.1 Built (CS-1796)

The tiler is `cesium-runtime/crates/tiler` (`cesium-tiler`); its README is the full account. Where it differs from 7.1 and 7.2, or settles what they left open:

- **Slices are exact.** A slice holds whole source segments, the anchors beyond each run (each position more important than everything between it and the run), and for each stretch left out its largest importance and, for a ring, the angle it turns around the box. So every tile's content is what cutting the whole source at that tile gives, bit for bit, whichever slice it was cut from, and neighbors simplify the same way where they overlap. Simplification is Douglas and Peucker's by an importance computed once per whole part.
- **Above the coarse level** the tiles read one generalized slice, the source with what the coarse level's parent tolerance drops left out, since the coarse level's slices can't be joined back exactly.
- **Small features** are dropped per level by their whole part's length (lines) or area (rings), so a part kept at a level is kept below it.
- **Points** are all kept; 7.1's thinning per grid cell, refining `ADD`, isn't built.
- **Web Mercator trees** are explicit: their regions don't halve in latitude. The geographic tree is an explicit root over two implicit quadtrees, as 7.1 has it.
- **Overzoom** cuts each tile from the last level's content directly, as 7.2 has it; its geometric error is the last level's halved per level, 0 at the host's maximum.
- **What a tile's rings can be.** The tiler doesn't repair what it cuts. A simplified ring can cross itself, and a hole can cross its outer ring; a clipped ring can run along the tile's edge and back with no area; winding is the input's, not normalized. CS-1799's triangulator, the first, must take all of it.
- **The coarse level is the same across the whole source**, and the index is charged what it holds at once: 600,000 positions of a city's short lines build in 115 MiB, 1.5 million in 289 MiB. A polygon over the world puts a slice in every coarse tile, 2 × 4^level of them; a coarse level that adapts to the source is CS-1683's.
- **Not built:** writing decoded tiles from a tile's content (points, lines, triangulated polygons), which is the readers'; and the antimeridian, which isn't handled: positions aren't wrapped, so a reader splits a feature that crosses it first.
- No reader uses it yet, and it has no job type of its own: the readers' jobs call it (CS-1799 first). Its tests run on generated data; recorded data comes with that reader.

### 7.3 Where the client stops

What a client can do is bounded by what one view needs and what one machine holds:

- An untiled source must fit the host's byte budget once read: a GeoJSON document is read whole; a GeoParquet file is read by row groups but its index (the footer) whole.
- Generalization is per tile, from what the tile holds; nothing merges features across tiles or builds coarse levels from the whole dataset.
- Nothing is kept between sessions or shared between users.

Beyond that is a **hosted or backend tiling service, a non-goal** of this design (section 3.4). The note names it only as what the client leaves out.

## 8. Imagery and terrain sources

### 8.1 Each service: what reads it, and what it becomes

The last two columns say what the runtime does under decision 12.4's B (decoders only) and its C (decoders, then the protocol logic). "Protocol logic" is reading the service's description, tile matrix arithmetic, request URLs, and which overlay tiles cover a receiver tile (the bullets below the table).

| Service | What it is | Becomes | Runtime under B | Runtime under C |
| --- | --- | --- | --- | --- |
| WMS 1.3.0 | GetMap for a box at a pixel size; untiled; EPSG:4326 boxes latitude first; TIME and ELEVATION dimensions (S28) | A raster overlay; PNG or JPEG decoded by the host's platform | None | Capabilities, boxes per receiver tile, request URLs |
| WMTS 1.0.0 | Tiles in tile matrix sets, KVP or RESTful templates, dimensions (S29) | A raster overlay; the platform decodes | None | Capabilities, tile matrix sets, URLs |
| TMS and XYZ | TMS counts rows from the bottom left; XYZ from the top left; not an official standard (S30) | A raster overlay; the platform decodes | None | Row order and URLs |
| ArcGIS MapServer | `export` (a box, untiled) and `/tile/{level}/{row}/{column}` with a per-service `tileInfo` (S31) | A raster overlay; the platform decodes | None | `tileInfo`, URLs |
| ArcGIS ImageServer | `exportImage` with formats including TIFF and LERC, and float pixel types (S31) | A raster overlay, or heights | TIFF and LERC decode | Also its requests |
| OGC API - Tiles | Approved 1.0; tilesets of type map, vector or coverage. Its encodings are examples and optional classes, none mandatory: for instance PNG or JPEG map tiles, MVT or GeoJSON vector tiles, GeoTIFF or netCDF coverage tiles (S32) | Overlay; vector features (the MVT reader); heights | MVT; GeoTIFF | Also the tileset metadata and URLs |
| OGC API - Coverages | A draft (Candidate SWG Draft, 1.0.0rc4); subsetting by box, time and fields; GeoTIFF, COG, netCDF, CoverageJSON and others (S33) | Heights, or a raster overlay | GeoTIFF decode | Also its subsetting requests |
| Cloud-optimized GeoTIFF | OGC 21-026, approved 1.0: tiled IFDs, overviews, range requests; LZW and JPEG compression, with others possible, such as DEFLATE, ZSTD, WEBP and LERC (S35; a list of examples) | A raster overlay, or heights | Reading by ranges, and decoding | The same |
| STAC and other catalogs | STAC 1.1.0: Catalogs, Collections and Items, each Item a GeoJSON Feature with assets by role; STAC API 1.0.0 item search (S34). OGC API - Records Part 1 is a standard; CSW 2.0.2 (S34) | Not a source: asset references that a source opens | None | Follows decision 12.4 when CS-818 is committed (section 8.3) |
| heightmap-1.0 | 65 × 65 heights, 16-bit, in fifths of a meter above −1,000 meters, plus child flags and a water mask (S36) | Terrain | The height-grid mesh | The same, and `layer.json` |
| Quantized mesh 1.0 | A quadtree of meshes with zigzag-delta vertices, edge indices for skirts, optional normals, water mask and metadata; `layer.json` (S36) | Terrain | None: decoded by 2.0's TypeScript today (`globe/quantizedMesh.ts`); CS-1649 decides whether it moves | `layer.json`; the decoder as CS-1649 decides |

**So:**

- **Imagery stays raster overlays,** never 3D Tiles, under every option. An image draped over whatever lies beneath it isn't geometry: its tiles follow the receivers' tiles (`derived` selection, content-source-seam.md), and 2.0 composites it per receiver tile (surface-projection.md, section 5.2), as Native maps overlay tiles onto geometry tiles (S37). Writing imagery as textured 3D Tiles would fix it to one surface.
- **The runtime decodes what needs decoding,** under B and C: TIFF (COG, OGC API coverage tiles, ImageServer), LERC, and height grids into terrain meshes with skirts. Those are byte-level decoders with no browser equivalent, worth one implementation for every viewer.
- **Where the protocols live is open again** (decision 12.4). Each viewer has its own today: 2.0's `UrlTemplateImagery` on CS-810's seam (`globe/ImageryProvider.ts`, _checked_), 1.x's providers in JavaScript (`Scene/WebMapServiceImageryProvider.js`, `WebMapTileServiceImageryProvider.js`, `TileMapServiceImageryProvider.js`, `ArcGisMapServerImageryProvider.js`, `UrlTemplateImageryProvider.js` and others, at `3a48f70a49`), and Native's WMS, WMTS, TMS, URL-template, Bing, Azure, Google and ion overlays in C++ (S37). CS-1777's answer makes Native a thin shell over the runtime, or replaces it in the plugins with the runtime, and puts tile selection in the runtime's starting scope. A thin shell that kept C++ overlays would not be thin, and a replacement without imagery providers would leave the plugins without imagery. So the protocols' logic, which is pure (a service's description in, request plans and tile mappings out), is a candidate for the runtime under C. Standard images stay the host's to decode under every option: the browser's decoder in 2.0, and the platform's in a native host.
- **The overlay mapping:** which overlay tiles cover a receiver tile, and the texture-coordinate transform for each, is what Native keeps in `RasterMappedTo3DTile` today, with texture coordinates per projection made on a worker (S37), and what 2.0's `derived` selection does in TypeScript. Under C it becomes plain data from the runtime, placed with tile selection as CS-1649 decides.
- **Terrain stays terrain,** read by its own tiling (`layer.json`), not as 3D Tiles. 2.0's terrain source and Native's `LayerJsonTerrainLoader` both read quantized mesh directly (S37: Native drives terrain through its `Tileset` class, decoding quantized mesh into glTF). 3D Tiles has no ratified terrain form: a mapping from quantized mesh onto implicit tiling, `CESIUM_tile_edges` for skirts and property textures for water is an open issue with draft pieces (S27). Writing terrain as 3D Tiles is left out until a viewer needs it.

### 8.2 How several imagery layers combine

- **In 2.0:** the globe's ordered list of layers (CS-279's "a globe that takes more than one imagery layer"), each with show, opacity and targets (which receivers it drapes on, surface-projection.md, section 3.2), composited in order into each receiver tile's slice by the compositor that exists for one layer today (`GlobeImagery`, surface-projection.md, section 5.2). Layer order, opacity and blending are the globe's, not the source's (content-source-seam.md, "The globe's imagery", _checked_).
- **In 1.x:** an ordered collection, blended by each layer's alpha, with brightness, contrast, hue, saturation, gamma, split and color-to-alpha per layer; the base layer covers the globe (S39).
- **In Cesium Native:** a tileset's `RasterOverlayCollection`; each geometry tile gets one set of overlay texture coordinates per projection, made on a worker, and an ordered list of mapped overlay tiles; overlays are "usually alpha-blended together in a layered fashion" (S37). Who blends: the integration's material, by that phrase and the attach callback; the code read doesn't say outright (S37: can't tell for sure).
- **Common ground:** all three put layers in order and blend by opacity. Blending stays each renderer's under every option of decision 12.4: it is material shading, which CS-1778's answer leaves to each engine. What a layer list needs from the runtime under 12.4's C is only the overlay mapping per layer (section 8.1); the order, opacity and blend are the globe's.

### 8.3 Where CS-818, CS-1319 and CS-279 go

- **CS-818** (catalogs, a proposal): a query seam beside the geocoder: a query in, asset references out, which `AssetResolver` and the source kinds then open (a COG asset through the runtime's reader, a map service through its provider). Recommended to stay a proposal under CS-191, unchanged, until a catalog is wanted. Whether its query parsing joins the runtime too is decided when the owner commits it, by decision 12.4's answer for the protocols.
- **CS-1319** (a heightmap decoder, a proposal): under B or C, becomes the runtime's height-grid job: a grid of heights, its tile's extent, scale, offset and no-data value in; a terrain mesh with skirts out, as `TerrainTile`'s `"heightmap"` format describes the grid (_checked_, `globe/TerrainProvider.ts`). heightmap-1.0, OGC API Coverages, COG heights and ArcGIS's LERC elevation all feed it. Every viewer that links the runtime can call the same job. It joins CS-279's work, in CS-191.
- **CS-279** (more terrain and imagery providers, alpha.4): **moves, staged** (recommended, decision 12.4's C). Stage one is B's: the decoders become runtime items (TIFF and COG, LERC, CS-1319's height grid). Stage two moves the providers' protocol logic (ArcGIS, WMS, WMTS, TMS, OGC API Tiles' map tiles, Google, Azure, `layer.json`) into the runtime as plain-data jobs, and 2.0's providers, `UrlTemplateImagery` included, become thin source kinds over them, as section 9's B does for vectors. CS-279 keeps 2.0's halves: those source kinds, several imagery layers on one globe, and the compositor. Its "terrain as 3D Tiles" is dropped until a viewer needs it (8.1). Under B it narrows instead: the protocols stay TypeScript on CS-810's seam. The options are decision 12.4.

## 9. 2.0's own path

### 9.1 What 2.0's glTF path does with vector content today

_Checked_ (`packages/core/src/io/gltfParse.ts`, `buildMesh`): a glTF primitive in mode 0 (points) is skipped with the warning "points not drawn yet"; modes 1 to 3 (lines) become a `line-list` mesh, drawn unlit, one pixel wide; triangles draw as meshes. `EXT_mesh_features` and `EXT_structural_metadata` are read (the extension list near the top of the file). So 2.0 reading writer A's output as plain 3D Tiles today would draw polygons as flat meshes, lines as hairlines, no points, and nothing draped, and its picks would return the features' properties. That is short of what CS-557's done-when asks (wide lines, draped fills, a style through cesium-runtime), and short of the vector seam's paint and algorithms ([vector-seam.md](vector-seam.md)).

### 9.2 The options

- **A. Through 3D Tiles.** 2.0 reads writer A's output through its `3d-tiles` source kind. Its glTF decode learns to route vector primitives (lines, points, and polygons marked as vector features by the extension section 6.3 picks) into `FeatureSink` rows instead of meshes, so the vector seam draws them. Per tile: the runtime writes a glb, 2.0 parses it, and turns its accessors back into rows. One path for every viewer, and 2.0 is a reader of its own transcoder's output, which tests it.
- **B. Through the readers' rows** (writer B). 2.0's source kinds for these formats are thin TypeScript sources on the tile-tree kit whose decode jobs are the runtime's: open, feed and tile (section 3.3), returning layer-1 rows that go into `FeatureSink`. No glb is written or parsed on 2.0's path. The same readers, tiler and feature keys serve writer A for other viewers, and a parity test holds the two writers to the same features (section 6.5).
- **C. Direct TypeScript paths.** CS-557, CS-661, CS-659, CS-658, CS-663 and CS-664 as planned: each format decoded in TypeScript on Jobs into `FeatureSink` rows, and the transcoder serves other viewers only. Two implementations of every format.

| | A. Through 3D Tiles | B. Readers' rows | C. Direct TypeScript |
| --- | --- | --- | --- |
| Implementations of each format | One (the runtime's) | One (the runtime's) | Two (the runtime's and 2.0's) |
| Work per tile on 2.0's path | Read, tile, triangulate, write glb, parse glb, rebuild rows, build records | Read, tile, build records | Read, build records |
| Copies across the WebAssembly boundary | The glb, out | The rows, out | None |
| What 2.0 draws | Whatever survives the glb: wide lines and draping need an extension's hints (section 6.3) | Everything the vector seam draws | Everything the vector seam draws |
| Exact source for snaps and measures | Lost in the glb's float32 positions unless kept beside it | Kept: float64 rows | Kept |
| Same features as other viewers see | Yes, by construction | Yes, by the parity test (6.5) | Only by a cross-format test |
| What 2.0's 3D Tiles path must learn | Vector primitives to `FeatureSink` | Nothing | Nothing |

### 9.3 The costs, measured or cited

No transcoder exists, so no run measures one, and none is cited as if it did. What is known:

- **Crossing the boundary is a copy.** Two WebAssembly modules and the engine share no memory, so rows cross as transferred typed arrays, out of the module's memory (wgsl-input.md, section 6.5, _checked_). Writer A's glb crosses the same way, then 2.0's glTF parse reads it in its own content worker (`io/worker.ts`, _checked_ by content-source-seam.md's "Where today's code stands"). Option A pays one more parse per tile than B, and a triangulation the vector seam may redo (its fills triangulate in their own job, `FILL_TRIANGULATE_JOB`, vector-seam.md section 2).
- **Evaluating by columns in the runtime is cheap beside per-feature work:** CS-1413's spike measured evaluation by column, with the browser's `Math`, at 0.12 to 0.15 of a per-feature interpreter's time over 100,000 features (with pxfm 0.09, with CORE-MATH 0.40 to 0.56). This note cites the figure and its runs (`2026-11-26T01-12-13-855Z-apple-metal-3` and `2026-11-26T01-23-16-343Z-apple-metal-3`) only through wgsl-input.md, section 6.4; the runs aren't in this machine's results store. That is styling's cost, not decoding's: it says a runtime job by columns is not a slow path, nothing more.
- **Decode time, memory and records built** per tile for A, B and C: _can't tell_. The first build item (section 13, item 1) measures them in Dyno on recorded MVT tiles and one GeoJSON file before CS-557's rescoped build starts: decode time per tile, bytes held on the CPU per feature, records built, and the WebAssembly module's added size and start time.

### 9.4 Recommended: B, with A kept honest

**B** for every format here, for 2.0's own drawing, with writer A built in the same milestone for other viewers and checked by the validator. Reasons:

- It meets the owner's aim, one shared implementation, without making 2.0 decode its own output: the formats are read once, in the runtime, for every viewer.
- 2.0's vector seam needs float64 features, not triangles: draping (CS-1334), paint (vector-seam.md, section 4) and the exact source for snaps all start from rows.
- A's one advantage, that 2.0 reads exactly what other viewers read, is what the parity test of section 6.5 buys at less cost.
- It is reversible: if a viewer-agnostic test later wants 2.0 to read writer A's output, A is an addition to 2.0's 3D Tiles kind, not a change to the transcoder.
- It fits CS-1778's answer as it stands: writer A's glTF and writer B's rows are both "gltfs and vectors in a renderer agnostic form", and neither carries shader code (section 3.5). The answers on Cesium Native don't change this recommendation.

Against C: two implementations of seven formats is what the owner's direction removes.

**B and CS-1754's wording.** CS-1754's c2 reads "transcode ... into 3D Tiles content that passes the 3D Tiles validator, and 2.0 draws it, styled and picked"; c3 and c5 say "transcode the same way"; and its check has the gallery draw each source "through the transcoder". Under B, 2.0 draws writer B's rows from the same readers and tiler, not the 3D Tiles content, while the validator runs on writer A's output and the parity test holds the two together. So under B, c2, c3, c5 and the check would need rewording, which is the owner's. This note doesn't settle the wording; decision 12.1 names it.

### 9.5 How it fits the content-source seam

- **One source kind per format** (`mvt`, `pmtiles`, `geojson`, `kml`, `czml`, `geoparquet`, `ogc-features`), each a thin module: it claims assets by kind and media type (`SourceKind.accepts`), and its `decoders` are the runtime's job types (`cesium-runtime:source-open`, `:source-feed`, `:source-tile`, names to be fixed by the build). _Design._
- **Selection is `tree` for all of them,** on the tile-tree kit: a tiled source's tree is its own (z, x, y), and an untiled one's is the tiler's (section 7). content-source-seam.md lists GeoJSON and CZML as `whole` sources; under this design they become `tree` sources over the tiler's tree, so a large GeoJSON file loads by view and its records are the tiles' (which is what CS-1683's scale design asks of an untiled source). Where tile selection runs is CS-1649's (2.0's tile-tree kit today; the runtime under CS-1651, in the scope CS-1777's answer gives it). The source kinds keep their shape either way, since the tree's index already comes from the runtime.
- **Output is `FeatureSink` rows,** with stable IDs from section 3.2's identity, and credits riding with content.
- **Fetching is the host's** (section 3.3), through `host.fetch`, so CS-809's credentials and the request path apply unchanged.
- **Styling binds through the schema** the reader reports, through cesium-runtime's front ends (wgsl-input.md, section 6.1).
- **Records are built in the engine's jobs** from those rows, as CS-1681 answered ("engine jobs to start").

### 9.6 What happens to each direct-path item (for the owner)

| Item | Under B (recommended) | Under A | Under C |
| --- | --- | --- | --- |
| CS-557 (MVT) | **Narrows:** the `mvt` and `pmtiles` source kinds over the runtime's jobs, overzoom by the tiler; its drawing, draping and styling stay | Narrows to 2.0's 3D Tiles kind routing vector primitives | Stays |
| CS-661 (GeoJSON) | **Narrows:** the `geojson` kind over the runtime's reader and tiler | Narrows as CS-557 | Stays |
| CS-659 (KML and KMZ) | **Narrows:** the `kml` kind over the runtime's reader; network links, overlays and tours stay 2.0's (section 5.1) | Narrows as CS-557 | Stays |
| CS-658 (CZML) | **Narrows:** static parts through the runtime's reader; time-sampled parts through the side channel of section 5.3 into 2.0's motion model (CS-648) | Narrows; time as section 5.3 decides | Stays |
| CS-663 (PostGIS) | **Replaced** by the MVT and OGC API Features readers against a server the app names (section 4.3) | Replaced | Stays |
| CS-664 (GeoParquet) | **Replaced** by the `geoparquet` kind over the runtime's reader and tiler | Replaced | Stays |

"Narrows" means the item keeps its 2.0 half (the source kind, drawing, styling, tests with recorded data) and drops the decoding. "Replaced" means the build items of section 13 cover all of it, and the item closes as superseded.

## 10. Sharing across viewers

### 10.1 One interface, two bindings

The transcoder is the runtime's job types (open, feed, tile; section 3.3) and their plain-data payloads. In a browser they run as WebAssembly job types on the host's worker pool, as today's `cesium-runtime:scale` does (`cesium-runtime/README.md`, _checked_). Natively they are the same calls behind the C interface the owner chose on CS-1779: a C interface over the same job types and plain-data payloads as the WebAssembly module, with a cbindgen header checked in CI, which CS-1781 proposes to build. Its done-when exports the WebAssembly module's job types, so the transcoder's job types need no item of CS-1781's own. Each later job-type item (build items 2, 5, 7, 9 to 12 and 19) adds its own C export once CS-1781 exists, since CS-1781's cbindgen check catches header drift, not a job type missing from the C crate. CS-1457's note gives the rules it keeps: the host owns threads, memory and I/O; inputs are borrowed for a call; outputs are the runtime's until released; errors are values, and no panic crosses the boundary (its sections 4.3, 4.4 and 5.2, at `597ea142a9`). The transcoder's payloads, the feature columns, the rows, writer A's output and the time side channel, are payload formats, each with its own version (CS-1779). As a sketch, to fix ideas:

```c
// Sketch, not an API. Names follow CS-1457's sketch (cr_*).
typedef struct cr_source cr_source;        // an open source's index: plain data, host-held
cr_status cr_source_open(const cr_source_options* options, cr_needs** needs, cr_message* error);
cr_status cr_source_feed(cr_source** source, const cr_need* need, const uint8_t* bytes, size_t length,
                         cr_needs** more, cr_message* error);
cr_status cr_source_tile_needs(const cr_source* source, cr_tile_key key, cr_needs** needs);
cr_status cr_source_tile(const cr_source* source, cr_tile_key key, const cr_fed_bytes* bytes,
                         cr_output output,   // CR_OUTPUT_GLB (writer A) or CR_OUTPUT_ROWS (writer B)
                         cr_result** out, cr_message* error);
cr_status cr_source_tileset_json(const cr_source* source, cr_tile_key subtree, cr_result** out);
cr_status cr_time_evaluate(const cr_result* channel, const double* times, size_t count, cr_result** out);
```

So "the same interface" in CS-1754's c4 is the job types: a browser viewer calls them as job types, a native one through the C interface, and both get the same bytes.

Our own native viewer is 2.0 on a native WebGPU (CS-1778; CS-1782 proposes the spike). It reads the transcoder as 2.0 does, so it isn't c4's viewer other than 2.0.

### 10.2 Cesium Native and the plugins: what the runtime offers them

Under CS-1778's answer, how Cesium Native changes, and how Cesium for Unreal, Unity and Omniverse use it, is a parallel project. This section states what the runtime offers them and what exists on Native's side today. It plans none of Native's or the plugins' changes, and this note's decisions leave them out: nothing is asked of those teams here.

What Native has (S37, S38, at `7564c75`):

- **A loader seam:** `Tileset` takes a `TilesetContentLoaderFactory` (`Tileset.h`, lines 91 to 103), and `TilesetContentLoader` has `loadTileContent` and `createTileChildren` (`TilesetContentLoader.h`, lines 141 to 173). Terrain from `layer.json` is one such loader (`LayerJsonTerrainLoader`).
- **Vector 3D Tiles, as an overlay:** `CesiumVectorOverlays::VectorTilesRasterOverlay`, "A raster overlay made from rasterizing a vector tiles tileset", added in v0.61.0 (2026-06-01) as "supporting vector data loaded from 3D Tiles tilesets" (CHANGES.md). It reads POINTS, LINE_STRIP and polygons with `EXT_mesh_polygon`, with feature IDs from `EXT_mesh_features` (`VectorTilesRasterOverlay.cpp`, lines 168 to 262).
- **GeoJSON to glTF:** `CesiumVectorData::GltfConverter`, "Convert GeoJSON documents to glTF", with feature properties into `EXT_structural_metadata` (`GltfConverter.h`).
- No MVT or PMTiles reader: a search of Native's tree for `mapbox-vector`, `vnd.mapbox` and `pmtiles` outside `extern/` finds none (S38).

What the runtime offers them, under CS-1777's B (a thin Native shell over the runtime, or the runtime in its place in the plugins):

- **The same job types, through the C interface:** open, feed and tile for every source, with writer A's output (tileset JSON and glb with feature metadata) as renderer-agnostic glTF, and the time side channel with its evaluator. A native host fetches the needs itself, as Native's `IAssetAccessor` does today (section 3.3).
- **A transcoded source as one more tileset.** Under CS-1777's B, tile selection and decoding are in the runtime's starting scope, and CS-1649 decides what moves (CS-1651). If selection moves, an outside source would sit in the runtime's tile table beside any 3D Tiles tileset, and a thin shell would see decoded glTF for it as for any tile. Until selection moves, Native's existing loader seam (`TilesetContentLoaderFactory`, above) is where a runtime-backed loader could sit. Which way Native goes, and when, is the parallel project's.
- **Content its own code reads today:** Native's `VectorTilesRasterOverlay` reads the drafts that decision 12.3's A writes (S38).
- **One GeoJSON reader:** Native's `GltfConverter` is a GeoJSON path of its own (S38); whether it gives way to the runtime's reader is the parallel project's.
- **No shader code** in any of it (section 3.5): each engine shades the glTF and vectors it receives, as CS-1778 answered.

What this note asks of the Cesium Native team and the plugins: nothing. The C interface itself is this project's (CS-1779, CS-1781); taking it into Native's build and the plugins is theirs.

### 10.3 What a viewer other than 2.0 needs to load writer A's output

- 3D Tiles 1.1: tileset JSON, external tilesets, implicit tiling and glb content (S16).
- `EXT_mesh_features` and `EXT_structural_metadata`, for picks and styling (S17).
- POINTS and LINE_STRIP primitives, and primitive restart; for polygons as polygons, `EXT_mesh_polygon` and `3DTILES_content_gltf_vector` (S22). A viewer without them still draws the triangles and lines as meshes.
- For time: a style that reads the availability properties, and, for sampled values, the runtime's evaluator.
- For draping: its own clamping, as a load option.
- A host that answers the tileset's requests from the runtime (a blob URL, a request hook, or Native's loader seam), since the output is made on demand.

### 10.4 Which viewer goes first (CS-1754's c4)

- **A. CesiumJS 1.x,** through the runtime's WebAssembly job types. 1.x already has the seam: `UrlTemplate3DTilesDataProvider` makes a tile tree in memory and sets a content codec, and `Cesium3DTile.makeContent` calls `codec.createContent(...)` before sniffing content types (`Scene/UrlTemplate3DTilesDataProvider.js:210`; `Scene/Cesium3DTile.js:1440-1451`). A codec backed by the runtime's jobs would hand 1.x writer A's glb in the shape its `VectorGltf3DTileContent` reads (section 11). It is the owner's stated case ("the usecase that 1.x already does"), uses the same WebAssembly package as 2.0, and needs no native build. **It would be 1.x's first dependency on cesium-runtime:** 1.x at `3a48f70a49` has no reference to cesium-runtime (`git grep cesium-runtime` over `packages/engine/Source` finds none). CS-1439 plans 1.x as a viewer of the runtime, styling first, and its done-when asks how 1.x loads the runtime's WebAssembly package, pins its version and runs it on 1.x's workers; it is planned, and its design isn't written. So A waits on CS-1439's loading part.
- **B. Cesium Native,** through the C interface (CS-1781). Under CS-1778, Native's changes are a parallel project, so this project can offer the job types (section 10.2) but can't plan Native's side, and c4 would wait on that project.
- **C. A generic 3D Tiles viewer** reading writer A's output saved to files. It proves the format but not the shared interface, which is what c4 asks.

Recommended: **A,** after CS-1439 says how 1.x loads and pins the runtime. It is the one option inside this project that meets c4 as written. What changed: the first version recommended A first, then B, leaning on two things that no longer hold. It said 1.x already took the runtime's GLSL writer (CS-1439), which was wrong: 1.x takes nothing from the runtime yet, so A is a new dependency for 1.x, not a small step. And it planned B as a Native loader under CS-1457's E, which CS-1778's answer moves to a parallel project.

## 11. 1.x's MVT case today

Read on 2026-12-04 from CesiumJS's `main` at `3a48f70a49` (the repository's `origin/main`, fetched that day), with `git show`. Paths are under `packages/engine/Source/`; line numbers are at that commit.

### 11.1 What it does

- **The entry point** is `MVTDataProvider.fromUrl(url, options)`, a URL template with `{z}`, `{x}` and `{y}`, and options `minZoom` (0), `maxZoom` (14), `extent`, `featureIdProperty` and `heightReference` (`Scene/MVTDataProvider.js:36-54`; defaults in `Scene/UrlTemplate3DTilesDataProvider.js:25-26`). It is marked `@experimental` (`Scene/MVTDataProvider.js:30`). CHANGES.md, 1.142 (2026-06-01): "Added `MVTDataProvider` for loading Mapbox Vector Tiles (MVT) directly into CesiumJS as 3D Tiles" (#13404).
- **The tile tree is made up in memory.** A tileset JSON with only a root (`asset.version` "1.1", `refine` "REPLACE", a `region` from the extent with heights from −1,000 to 10,000 meters) is loaded from a blob URL (`Scene/UrlTemplate3DTilesDataProvider.js:304-321`, `:443-452`, `:189-199`), and each tile's four children are made when it is first visited (`:221-233`, `:347-411`). It isn't 3D Tiles implicit tiling. Web Mercator only, y counted from the north (`:187`; `Scene/buildVectorGltfFromMVT.js:981-984`).
- **No overzoom.** Children exist only while `level < maxZoom` (`Scene/UrlTemplate3DTilesDataProvider.js:389`), and the last level's geometric error is 0 (`:365-370`), so the deepest tiles stay selected at any distance. Missing tiles (HTTP 404, 204) are empty (`Scene/MVTDataProvider.js:102`).
- **Decoding is its own,** a hand-written protobuf reader for MVT 2.1 (`Scene/decodeMVT.js:4-5`), with no library, on the main thread: a search for `Worker` and `TaskProcessor` in the MVT files finds none, and `createContent` calls the decoder and the glTF builder synchronously (`Scene/MVTDataProvider.js:111-132`). It reads points, lines and polygons (`Scene/decodeMVT.js:66-71`, `:302-395`), and every MVT value type (`:94-103`). It doesn't read the feature's `id` field (`:88-92`).
- **It writes a glb in memory per tile** (`Scene/buildVectorGltfFromMVT.js:80`): one node and mesh per MVT layer, positions as float32 offsets from the tile's center at height 0, held in the node's `translation` (`:86-92`, `:447`, `:788-792`). Points as `POINTS`; lines as `LINE_STRIP` with primitive restart between lines; polygons triangulated (`PolygonPipeline.triangulate`) as `TRIANGLES`, with rings sorted into outer rings and holes by signed area (`:642-780`, `:912-928`, `:587-590`).
- **The extensions it writes** (`:803-809`): `CESIUM_mesh_vector` on every primitive, `EXT_mesh_features` (one feature-ID attribute, `_FEATURE_ID_0`, pointing at property table 0) and `EXT_structural_metadata`. The loader marks `CESIUM_mesh_vector` deprecated, "to be removed after v1.142 release" (`Scene/Cesium3DTileContentFactory.js:116`, `:133`; `Scene/GltfLoader.js:2347`), while the MVT builder still writes it at 1.149's head.
- **Properties become a property table:** class `mvt_feature`, with strings as `STRING`, numbers as `FLOAT64` scalars, booleans as `BOOLEAN`, and anything mixed as `STRING`, plus a `_layer` property naming the source layer (`Scene/buildVectorGltfFromMVT.js:292-342`, `:425-440`, `:497-499`). Missing numbers become NaN (`:355-356`).
- **The glb isn't drawn as a model.** `VectorGltf3DTileContent` loads it as a `Model`, hides it, and builds `BufferPointCollection`, `BufferPolylineCollection` and `BufferPolygonCollection` from its primitives (`Scene/VectorGltf3DTileContent.js:469-477`, `:652-685`; `Scene/Model/createVectorTileBuffersFromModelComponents.js:52-69`, `:588-611`). Styling is `Cesium3DTileStyle` per feature (`Scene/VectorGltf3DTileContent.js:301-330`), picks return the property table's values, and each MVT layer is a `FeatureLayer` (`Scene/MVTDataProvider.js:56-66`).
- **Draping** is `heightReference` (terrain, 3D Tiles or both), added in 1.145 (#13727): clamped lines and polygons are baked per terrain tile into lookup textures by `VectorProvider` and `VectorPipeline` (`Core/VectorPipeline.js:126-130`), and sampled by the globe and by models (`Scene/Model/ModelVectorLookupPipelineStage.js`).
- **Other vector tilesets take the same path:** a glb whose tileset declares `3DTILES_content_gltf_vector` (3D Tiles 1.1) or `3DTILES_tileset_vectors` (3D Tiles 2.0), or that uses `CESIUM_mesh_vector`, goes to `VectorGltf3DTileContent` (`Scene/Cesium3DTileset.js:4261-4274`; `Scene/Cesium3DTileContentFactory.js:101-142`). CHANGES.md, 1.142: "experimental support for `EXT_mesh_polygon` draft glTF extension and `3DTILES_content_gltf_vector` draft 3D Tiles extension" (#13478); 1.148.1 (2026-12-02): `3DTILES_tileset_vectors` and `3DTILES_shape_ellipsoid_region`, "3D Tiles 2.0" extensions (#13916).
- **Not in 1.x:** PMTiles, GeoParquet and PostGIS. A search of `origin/main` for `pmtiles`, `geoparquet`, `parquet` and `postgis` over `packages` finds no source (the command and result in the reading's notes: none).
- **GeoJSON, KML and CZML don't go through 3D Tiles in 1.x.** `GeoJsonPrimitive` turns GeoJSON straight into the buffer collections, "Unlike GeoJsonDataSource, this path does not create entities" (`Scene/GeoJsonPrimitive.js:48-56`), and `KmlDataSource` and `CzmlDataSource` make entities, with time as entity availability and sampled properties (`DataSources/KmlDataSource.js:726-789`, `:1764-1830`; `DataSources/CzmlDataSource.js:606-623`, `:1980-1997`).

### 11.2 What the transcoder covers of it

| 1.x today | The transcoder |
| --- | --- |
| MVT by URL template, Web Mercator | The same, plus a TileJSON, PMTiles archives and tile matrix sets the source declares (section 4.1) |
| A tile tree made up in memory, children on first visit | The same idea, written as 3D Tiles 1.1 implicit tiling (section 6.1), so other viewers read it too |
| No overzoom past `maxZoom` | Overzoom by the tiler (section 7.2) |
| Decoded on the main thread, in JavaScript | Decoded in a runtime job, on the host's worker pool |
| A glb per tile with `CESIUM_mesh_vector` (deprecated in its own loader), `EXT_mesh_features`, `EXT_structural_metadata` | A glb per tile with `EXT_mesh_features` and `EXT_structural_metadata`; the vector extension is section 6.3's decision |
| Properties as a property table, numbers as `FLOAT64`, mixed as `STRING`, a `_layer` property | The same mapping rules in spirit (section 6.2); the layer is the class, not a property |
| The MVT `id` not read | Read, and used for the feature's key (section 3.2) |
| Styling by `Cesium3DTileStyle`, per feature | Styling by cesium-runtime's declarative front ends (3D Tiles styling, MapLibre expressions), by columns, with no shader code from the runtime (section 3.5). 1.x takes nothing from the runtime today (1.x at `3a48f70a49` has no reference to cesium-runtime); how it would consume the runtime's styling is CS-1439's design, planned and not yet written |
| Draping by baked lookup textures | Not the transcoder's: it marks the clamp intent (section 6.3), and each viewer drapes its own way |

So the transcoder covers 1.x's MVT case and its glb shape, and goes past it in four places: PMTiles, overzoom, decoding off the main thread, and a tree other viewers can read. Whether 1.x itself would switch to it is section 12.5's question.

## 12. Decisions for the owner

Each is written so the main session can file it as it stands: kind `decision`, `decider: owner`, project CS-1648, joining CS-1754's constraints. Each was checked again after the owner's answers on CS-1777 to CS-1779, with `hitld rights who` and `hitld precedent match` on 2026-12-04: the decider is the owner, with no precedent candidates, on the basis named.

Under CS-1778's answer, Cesium Native's and the plugins' changes are a parallel project. So each decision says what it asks of the teams in this project's reach (the CesiumJS team, where it does: the owner committed CS-1439 on 2026-11-25 to make 1.x a viewer of the runtime "even if we have to modify 1.x"), and says where it asks nothing of Native or the plugins. Where a recommendation changed with the answers, it says what changed and why.

### 12.1 How does 2.0 read MVT, PMTiles, PostGIS, GeoParquet, GeoJSON, KML and CZML?

**Question.** Does 2.0 read these sources through the transcoder's 3D Tiles output, through the runtime's readers as rows for its vector seam, or through direct TypeScript loaders? And with that, does each direct-path item (CS-557 MVT, CS-661 GeoJSON, CS-659 KML and KMZ, CS-658 CZML, CS-663 PostGIS, CS-664 GeoParquet) stay, narrow or get replaced? Basis: blast radius (six planned items across the source seam, the vector path and the runtime, and the wording of CS-1754's clauses). Source: `docs/design/outside-sources-in-cesium-runtime.md`, section 9 (CS-1755).

**Options:**

- A. Through 3D Tiles: 2.0's 3D Tiles kind reads writer A's glb and routes vector primitives into `FeatureSink` rows. All six items narrow to that routing, and CS-663 and CS-664 are replaced.
- B. Through the readers' rows: 2.0's source kinds call the runtime's jobs and take writer B's rows; writer A serves other viewers, and a parity test holds the two writers to the same features. CS-557, CS-661, CS-659 and CS-658 narrow to their 2.0 halves (source kind, drawing, styling, tests); CS-663 and CS-664 are replaced by the runtime's readers.
- C. Direct TypeScript loaders: the six items stay as planned, and the transcoder serves other viewers only.

**Recommended:** B. One implementation of each format for every viewer, without 2.0 writing and parsing a glb per tile, and with float64 features for draping, paint and exact snaps. The Dyno spike (section 13, item 1) measures the three paths' costs before CS-557's rescoped build starts; if it finds B costly beside C, this comes back. Unchanged by the answers on Cesium Native: both writers' outputs are glTF and vectors in a renderer-agnostic form, as CS-1778 asks.

**A conflict to reword, not settled here.** Under B, CS-1754's c2 ("into 3D Tiles content that passes the 3D Tiles validator, and 2.0 draws it, styled and picked"), c3 and c5 ("transcode the same way") and its check ("through the transcoder") don't hold as worded: 2.0 draws writer B's rows, and the validator runs on writer A's output, held to the same features by the parity test (section 9.4). If the owner answers B, those clauses need the owner's rewording. Under A they hold as worded; under C, c2's "2.0 draws it" doesn't hold either.

**What it asks:** nothing of the Cesium Native team or the plugins.

### 12.2 How do CZML's and KML's time-bound values carry over?

**Question.** When CZML and KML are transcoded, where do their time-bound values go: KML's time stamps, time spans and tracks; CZML's availability, interval values and sampled values (positions, orientations, articulations, sensors' poses)? Basis: public commitment (the output other viewers read carries or leaves out time) and novelty (3D Tiles has no ratified time form). Source: the same note, section 5.

**Options:**

- A. Feature metadata only: availability as properties; sampled values dropped.
- B. glTF animation: sampled positions and orientations as animation samplers, other values through `KHR_animation_pointer`.
- C. A side channel for every time-bound value, availability included.
- D. A split: availability as feature metadata in the tiles (begin and end in seconds from a stated epoch); sampled and interval values in a side channel the runtime evaluates for every viewer. The side channel is one of the runtime's payload formats, with its own version as CS-1779 answered, and public once an outside host links a runtime release that carries it.

**Recommended:** D. Tiles stay useful to every viewer, and one evaluator in the runtime keeps CZML's interpolation the same everywhere. Unchanged by the answers on Cesium Native: the side channel is plain columns of samples and evaluated values, renderer-agnostic and with no shader code (CS-1778).

**What it asks:** nothing of the Cesium Native team or the plugins. The side channel and its evaluator reach native hosts through the C interface like any payload (CS-1779); whether Native or the plugins use them to play CZML is the parallel project's. Under D, the format becomes a public commitment of the runtime's once an outside host links it, which is why this is the owner's.

### 12.3 Which glTF extensions does the transcoder write for vector content?

**Question.** For points, lines and polygons in writer A's glb, which extensions: Cesium's drafts, 1.x's deprecated MVT shape, plain glTF, or a new extension of our own? Basis: one-way door and public commitment (a content format other viewers and the Cesium Native team read). Source: the same note, section 6.3.

**Options:**

- A. Cesium's drafts as they stand: `3DTILES_content_gltf_vector` (`vector`, `clip`), POINTS, LINE_STRIP with primitive restart, TRIANGLES with `EXT_mesh_polygon`; `EXT_mesh_features` and `EXT_structural_metadata`; no style or clamp in the content. The writer follows the drafts as they change.
- B. 1.x's MVT shape, `CESIUM_mesh_vector`.
- C. Plain glTF: lines and triangles with no vector meaning.
- D. A new extension of our own, for clamp intent, widths in meters and curve pieces.

**Recommended:** A. 1.x and Native's overlay read it today; the output is made on the client each time, so following a draft costs a writer change, not a data migration. Unchanged by the answers on Cesium Native: it is glTF with no style or shader in the content, as CS-1778 asks.

**What it asks:** nothing of the Cesium Native team or the plugins; Native's overlay already reads it (S38).

### 12.4 Imagery and terrain: what does cesium-runtime read, and what happens to CS-279, CS-818 and CS-1319?

**Question.** For WMS, WMTS, TMS, ArcGIS, OGC API Tiles, OGC API Coverages, COG, STAC and other catalogs, heightmaps and quantized mesh: which does cesium-runtime read and decode, which become 3D Tiles, and which stay raster overlays? Does CS-279 (alpha.4) keep its scope, narrow, or move into the runtime; and where do CS-818 and CS-1319 go? Basis: blast radius (the globe, the source seam and the runtime), and public commitment (under C). Source: the same note, section 8.

**Options:**

Under every option, imagery stays raster overlays, never 3D Tiles; terrain stays terrain, and "terrain as 3D Tiles" is dropped until a viewer needs it; layer order, opacity and blending stay each renderer's; and CS-818 stays a proposal.

- A. **CS-279 stays:** every provider and decoder in 2.0's TypeScript, as planned; the runtime reads no imagery or terrain.
- B. **CS-279 narrows:** the runtime gains the decoders with no browser equivalent (TIFF and COG, LERC, and the height-grid mesh, which is CS-1319). The protocol providers (ArcGIS, WMS, WMTS, TMS, OGC API Tiles' map tiles, Google, Azure) and several layers per globe stay CS-279's TypeScript on CS-810's seam. Each other viewer keeps its own protocols.
- C. **CS-279 moves, staged:** stage one is B's decoders. Stage two moves the providers' protocol logic into the runtime as plain-data jobs, shared by every viewer that links it: reading each service's description (WMS and WMTS capabilities, ArcGIS `tileInfo`, OGC API Tiles' tileset metadata, TileJSON, `layer.json`), tile matrix arithmetic, request URLs, and which overlay tiles cover a receiver tile, with their texture transforms. The host fetches, and standard images are decoded by the host's platform. Credentials (ion tokens, Google and Azure keys or session tokens) stay out of the runtime's request plans: the host adds them when it fetches. 2.0's providers, `UrlTemplateImagery` included, become thin source kinds over those jobs, and CS-279 keeps them, several layers per globe and the compositor. Stage two's placement follows CS-1649's answer on where tile selection runs.

**Recommended:** C, staged. What changed: the first version recommended B because CS-1457's recommended E left Native's C++ overlays with Native, so sharing the protocols needed an agreement no one needed. CS-1777's answer is B instead: Native becomes a thin shell over the runtime, or the runtime replaces it in the plugins, and the runtime's starting scope includes tile selection. A thin shell that kept C++ overlays would not be thin, and a replacement without imagery providers would leave the plugins without imagery. The protocols exist twice today (1.x's JavaScript and Native's C++), and 2.0 has only its generic URL template so far (CS-279 plans the rest), which is what one shared implementation avoids repeating. They are pure (a service's description in, request plans out), so they fit the runtime's job model, and they carry no shader code (CS-1778). The cost on 2.0's path, a WebAssembly call per batch of request plans, is measured in Dyno by build item 19 before 2.0's TypeScript providers give way; if it is high beside B, this comes back.

**What it asks:** nothing of the Cesium Native team or the plugins. Whether Native's thin shell, or the plugins, take the runtime's imagery jobs in place of Native's C++ overlays is the parallel project's.

### 12.5 Which viewer other than 2.0 loads the transcoder's output first?

**Question.** CS-1754's c4 asks that a viewer other than 2.0 load the transcoder's output through the same interface. Which one, and what does it ask of that viewer's team? Basis: public commitment (the interface that viewer calls becomes public, and under A, 1.x takes its first dependency on cesium-runtime). Source: the same note, section 10.

**Options:**

- A. CesiumJS 1.x, through the runtime's WebAssembly job types and a content codec in 1.x's existing hook. This is 1.x's first dependency on cesium-runtime: 1.x at `3a48f70a49` has none, and CS-1439, which plans how 1.x loads and pins the runtime, is planned with its design unwritten.
- B. Cesium Native, through the C interface (CS-1781). Under CS-1778, Native's changes are a parallel project, so c4 would wait on that project's plan.
- C. A generic 3D Tiles viewer reading saved output: it proves the format, not the shared interface c4 asks for.

**Recommended:** A, after CS-1439's design says how 1.x loads and pins the runtime's package. What changed: the first version recommended A first, then B. Its A leaned on "1.x already takes the runtime's GLSL writer (CS-1439)", which was wrong: CS-1439 is planned, and 1.x references no part of the runtime, so A is a new dependency for 1.x, and waits on CS-1439. Its B planned a Native loader under CS-1457's E, which CS-1778's answer moves to a parallel project. A stays recommended: it is the owner's stated case, and the one option inside this project that meets c4 as written.

**What it asks:** of the CesiumJS team, to take cesium-runtime's WebAssembly package as 1.x's first dependency on the runtime, loaded and pinned as CS-1439 designs, with a content codec for MVT beside 1.x's own decoder and glb builder. Of the Cesium Native team and the plugins: nothing; the C interface offers them the same job types (section 10.2).

### 12.6 New dependencies for the transcoder

**Question.** Which third-party code may the transcoder use? Every reader parses fetched, untrusted bytes. Basis: security (new dependencies at a trust boundary). Source: the same note, sections 4 and 6.4, and S15.

**Options:**

- A. Own readers for the small formats (MVT's protobuf subset, PMTiles' header and directories, CZML and GeoJSON over one JSON crate), crates for the large ones (`parquet` for GeoParquet, Apache-2.0; `zip` for KMZ, MIT; `quick-xml` for KML, MIT), each heavy format in a WebAssembly module of its own loaded on first use; and `3d-tiles-validator` (Apache-2.0) as a test dependency of 2.0 only.
- B. Crates throughout: also `mvt-reader` (MIT) or `prost` (Apache-2.0) for MVT, and `pmtiles` (MIT or Apache-2.0).
- C. No third-party crates: own readers for every format, Parquet and ZIP included.

**Recommended:** A. The small formats are a few hundred lines each, as 1.x's own MVT decoder shows (`Scene/decodeMVT.js`), and owning them keeps untrusted parsing in code the runtime's fuzz tests cover; Parquet and ZIP are too large to write again. Each crate's version, license and wasm32 build is checked by its build item (S15 lists what was read: `parquet` builds for wasm32 in its own CI; `zip` works with some features off; `quick-xml`'s wasm32 support can't be told from its README). Unchanged by the answers on Cesium Native; under 12.4's C, `quick-xml` also reads WMS and WMTS capabilities.

**What it asks:** nothing of the Cesium Native team or the plugins here. The crates go into every build that links the runtime, so they reach Native's build and its license notices whichever way it takes the runtime; how it does (a prebuilt library, or Rust in its CMake build) is the parallel project's, as CS-1779's answer left it.

## 13. The build items

For the main session to file, with their needs. "Decision 12.n" is the decision item filed from section 12. Project CS-1648 unless noted; each joins milestone CS-1754 unless noted.

1. **work:** "Spike: decode time, memory and records built for MVT tiles and a GeoJSON file through the runtime's rows, through its glb and 2.0's glTF parse, and through a TypeScript decoder, measured in Dyno". Needs: none. The runtime's readers (items 5 and 7) wait on decision 12.1, which this spike informs, so it builds throwaway readers under `spikes/`: a Rust MVT and GeoJSON reader built to WebAssembly, a minimal glb writer, and a TypeScript decoder, none of them kept. Its result is read with decision 12.1.
2. **work:** "cesium-runtime's source framework: the feature columns, host-driven reads (open, feed, tile), the job types in the WebAssembly module, and writer B's rows". Needs: decision 12.1.
3. **work:** "The client tiler in cesium-runtime: a geographic tile tree for untiled sources, clipping with a buffer, simplification per level, and overzoom past a tiled source's last level". Needs: item 2.
4. **work:** "The 3D Tiles writer: tileset JSON with implicit and external tilesets, glb with `EXT_mesh_features`, `EXT_structural_metadata` and the vector extensions decision 12.3 picks, the 3D Tiles validator in 2.0's tests, and the parity test between the two writers". Needs: items 2 and 3, decisions 12.3 and 12.6.
5. **work:** "MVT and PMTiles readers in cesium-runtime, with recorded tiles and an archive". Needs: item 2, decision 12.6.
6. **rescope of CS-557:** "MVT and PMTiles load through the content-source seam as source kinds over cesium-runtime's jobs, drawn by the vector seam". Needs: items 3 and 5 (in place of its own decoding), and its existing needs.
7. **work:** "The GeoJSON and OGC API Features readers in cesium-runtime". Needs: items 2 and 3. **Rescope of CS-661** to its 2.0 half, needing this item.
8. **work:** "PostGIS through a server the app names: tests against recorded responses of an MVT tile server and an OGC API Features server". Needs: items 5 and 7. CS-663 closes as superseded.
9. **work:** "The GeoParquet reader in cesium-runtime: the footer, row-group boxes as the tile index, WKB and native encodings, in its own WebAssembly module". Needs: items 2 and 3, decision 12.6. The 2.0 `geoparquet` source kind is part of this item, and CS-664 closes as superseded.
10. **work:** "The KML and KMZ reader in cesium-runtime: placemarks, folders, resolved styles and extended data as properties, time spans as availability, tracks to the time side channel, and network links, models and overlays reported to the host". Needs: items 2 and 3, decisions 12.2 and 12.6. **Rescope of CS-659** to its 2.0 half (network links, overlays, drawing), needing this item.
11. **work:** "The CZML reader in cesium-runtime: packets, intervals, availability and references; static graphics as features; sampled values to the time side channel; streaming updates". Needs: items 2 and 3, decision 12.2. **Rescope of CS-658** to its 2.0 half, needing this item and CS-648.
12. **work:** "The time side channel and its evaluator in cesium-runtime: sampled properties with CZML's interpolation and extrapolation, evaluated by columns at a scene time". Needs: item 2, decision 12.2.
13. **work:** "A viewer other than 2.0 loads the transcoder's output through the same job types (decision 12.5's answer)". Needs: item 4, decision 12.5; under 12.5's A, also CS-1439 (how 1.x loads and pins the runtime). Under 12.5's B it would be the parallel project's, and isn't filed here.
14. **work:** "The gallery page CS-1754's check names: MVT, PMTiles, PostGIS, GeoParquet, GeoJSON, KML and CZML through the transcoder, validator passing, a second viewer loading the same output". Needs: items 4 and 6 to 13. Its `DESIGN.md` and UX review follow AGENTS.md's UI rules.

For imagery and terrain, project CS-191, under CS-279's release (alpha.4). Items 15 to 17 if decision 12.4 is B or C; item 19 only if it is C; item 18 either way, worded by the answer:

- **15. work:** "TIFF and cloud-optimized GeoTIFF in cesium-runtime: tiles and overviews by byte ranges, DEFLATE, LZW and JPEG first, as imagery or as heights". Needs: decisions 12.4 and 12.6.
- **16. rescope of CS-1319** (stays a proposal until the owner commits it): "The height-grid job in cesium-runtime: heights, extent, scale, offset and no-data in; a terrain mesh with skirts out; heightmap-1.0 first". Needs: decision 12.4.
- **17. work:** "LERC decoding in cesium-runtime, for ArcGIS ImageServer and elevation". Needs: decision 12.4, CS-811. Why CS-811: LERC needs the same choice CS-811 makes for Basis and Draco (build an upstream decoder to WebAssembly from pinned source, take a Rust implementation, or write one), and its answer sets the path for this decoder too.
- **18. rescope of CS-279:** under C, to 2.0's thin imagery and terrain source kinds over item 19's jobs, several imagery layers on one globe, and the compositor; under B, to the imagery protocol providers in TypeScript, several imagery layers on one globe, and the terrain providers over items 15 to 17. Needs: decision 12.4; under C, item 19.
- **19. work** (only under C): "Imagery and terrain protocols in cesium-runtime: each service's description (WMS and WMTS capabilities, ArcGIS `tileInfo`, OGC API Tiles' tileset metadata, TileJSON, `layer.json`), tile matrix arithmetic, request URLs, and which overlay tiles cover a receiver tile with their texture transforms, as plain-data jobs; measured in Dyno against 2.0's TypeScript providers before they give way". Needs: decisions 12.4 and 12.6, CS-1649, items 15 to 17.

CS-818 stays as it is (a proposal), with a note that whether its query joins the runtime follows decision 12.4.

## 14. Risks

- **Drafts move.** `3DTILES_content_gltf_vector` and `EXT_mesh_polygon` are drafts with open pull requests, and their sources disagree on the 3D Tiles version (S22). The writer follows them; since output is made on demand, a change is a writer change. A viewer that cached output across a writer change would see two forms: hosts that save output are told the writer's version.
- **The validator and the drafts.** Whether the 3D Tiles validator accepts the draft vector extensions can't be told (S25). Item 4 finds out; expected messages are named, never silenced.
- **WebAssembly size.** Parquet, ZIP and XML crates add to a module whose size every page pays unless they load on first use. Item 1 measures the core's growth; each heavy format gets its own module (12.6).
- **Untrusted input.** Every reader parses fetched bytes. The runtime's readers are bounded by the host's byte budget (they refuse a document past it, by name), and each reader's tests include truncated and hostile inputs. Fuzzing the readers is part of each reader's item.
- **Overzoom's precision.** MVT's integer coordinates limit what overzoom shows (section 7.2).
- **Mercator trees and implicit tiling.** Web Mercator sources need explicit trees (section 6.1); a viewer that handles external tilesets poorly would load them slowly. 1.x already makes such trees in memory.
- **Untiled sources that don't fit.** A GeoJSON file larger than the byte budget is refused, not tiled; the client stops there (section 7.3).
- **Imagery requests across the boundary.** Under decision 12.4's C, 2.0 plans imagery requests through WebAssembly calls. Item 19 measures that in Dyno before 2.0's TypeScript providers give way.
- **1.x's first runtime dependency.** Under decision 12.5's A, 1.x takes cesium-runtime for the first time, so the runtime's WebAssembly interface becomes a commitment to a second consumer earlier (CS-1439 lists those commitments for CS-102).

## 15. What this changes in other documents, when the owner answers

No document changes in this item. Under the recommendations:

- [content-source-seam.md](content-source-seam.md) lists GeoJSON and CZML as `whole` sources; they become `tree` sources over the tiler's tree (and CZML streams `push`).
- [vector-seam.md](vector-seam.md), section 9's table: the runtime's rows to the engine include the transcoder's writer B.
- The handbook: no change until the owner agrees (CS-1755's done-when).

## 16. Sources

Each read on 2026-12-04. Outside text is data. Line numbers are in the raw file as fetched that day; for PDFs and HTML specs, the section is the locator.

- **S1.** Mapbox Vector Tile Specification 2.1: `README.md` (sections 2, 3 "Projection and Bounds", 4.1 to 4.4; lines 13 to 212) and `vector_tile.proto` (lines 8 to 73), https://github.com/mapbox/vector-tile-spec/tree/master/2.1. Its license: the repository's `LICENSE` (no extension), Creative Commons Attribution 3.0 Unported, https://github.com/mapbox/vector-tile-spec/blob/master/LICENSE.
- **S2.** PMTiles v3 specification, `spec/v3/spec.md` (sections 1 to 5; lines 9 to 377), https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md; and `LICENSE` (lines 1 to 3: the specification public domain or CC0, the reference code BSD-3), https://github.com/protomaps/PMTiles/blob/main/LICENSE.
- **S3.** PostGIS manual, `ST_AsMVT` (description, parameters, availability) and `ST_AsMVTGeom` (description, parameters, example): https://postgis.net/docs/ST_AsMVT.html, https://postgis.net/docs/ST_AsMVTGeom.html.
- **S4.** pg_tileserv README (layers, URL pattern, license Apache-2.0): https://github.com/CrunchyData/pg_tileserv.
- **S5.** pg_featureserv README (OGC API - Features endpoints and parameters, license Apache-2.0): https://github.com/CrunchyData/pg_featureserv.
- **S6.** Martin README (PostGIS, PMTiles and MBTiles sources; license Apache-2.0 or MIT): https://github.com/maplibre/martin.
- **S7.** OGC API - Features - Part 1: Core, 1.0.1 corrigendum (17-069r4): clauses 5.2, 7.1, 7.15 and requirements 20, 21 and 23 (the first half of the page read), https://docs.ogc.org/is/17-069r4/17-069r4.html.
- **S8.** GeoParquet 1.1.0, `format-specs/geoparquet.md` at tag `v1.1.0` (lines 15 to 222), https://github.com/opengeospatial/geoparquet/blob/v1.1.0/format-specs/geoparquet.md.
- **S9.** GeoParquet 2.0.0 on `main`, `format-specs/geoparquet.md` (lines 5 to 331) and `format-specs/distributing-geoparquet.md` (lines 17 to 119), https://github.com/opengeospatial/geoparquet/tree/main/format-specs.
- **S10.** Apache Parquet format: `LogicalTypes.md` (lines 631 to 662, `GEOMETRY` and `GEOGRAPHY`), `Geospatial.md` (lines 23 to 162), `README.md` ("File format", lines 92 to 122), https://github.com/apache/parquet-format.
- **S11.** RFC 7946, "The GeoJSON Format" (August 2016): sections 1.4, 3.1.1, 3.1.6, 3.1.9, 3.2, 4, 5, 6.1, https://www.rfc-editor.org/rfc/rfc7946.
- **S12.** OGC KML 2.3 (OGC 12-007r2, approved 2015-05-18): sections 9.3 to 9.22, 10.2 to 10.16, 11, 12.3, 13.2, 13.3, 15.1 to 15.3, 16.1, 16.2, 16.21, 16.27 and Annex C (KMZ), https://docs.ogc.org/is/12-007r2/12-007r2.html. KML 2.2 (07-147r2) was not read: its link returned a redirect page.
- **S13.** Google, KML Reference (`gx:Track`, `gx:MultiTrack`, `TimeSpan`, `gx:Tour`; page last updated 2023-11-03), https://developers.google.com/kml/documentation/kmlreference.
- **S14.** CZML, on the czml-writer wiki: "CZML Guide", "CZML Structure", "Packet", "InterpolatableProperty", "Model", "ReferenceValue", https://github.com/AnalyticalGraphicsInc/czml-writer/wiki/CZML-Guide and the pages it links.
- **S15.** crates.io, each crate's page and repository README: `prost` 0.14.6 (Apache-2.0), `mvt-reader` 2.5.0 (MIT; a `wasm` feature), `pmtiles` 0.28.1 (MIT or Apache-2.0; "build for `wasm32-unknown-unknown`"), `parquet` 60.2.0 (Apache-2.0; arrow-rs CI's `parquet.yml` builds it for `wasm32-unknown-unknown`), `geoparquet` 0.10.0 (MIT or Apache-2.0), `zip` 9.9.0 (MIT; "can work in a Wasm environment but you may need to disable certain features"), `quick-xml` 0.42.0 (MIT), `kml` 0.15.0 (MIT or Apache-2.0), `geojson` 1.0.0 (MIT or Apache-2.0), `czml` 4.1.0 (MIT, community); `https://crates.io/crates/` followed by the crate's name.
- **S16.** 3D Tiles 1.1, the specification's AsciiDoc on `main`: `specification/README.adoc` (line 49 "a client may visualize 3D Tiles data however it sees fit"; lines 148 to 310 bounding volumes; line 163 external tilesets; lines 183 to 187 refinement; lines 713 to 728 tileset JSON; lines 893 to 911 metadata; lines 1252 to 1268 legacy formats), `ImplicitTiling/README.adoc` (lines 41 to 98; lines 104 and 114, normative: a quadtree halves `x` and `y`, which for a `region` are longitude and latitude; 231; 239 to 316; line 346, a non-normative example), `Metadata/README.adoc` (lines 280 to 490, line 479 `noData`), `TileFormats/README.adoc` (line 31, "The primary tile format in 3D Tiles 1.1 is the glTF Tile Format"), https://github.com/CesiumGS/3d-tiles/tree/main/specification.
- **S17.** `EXT_mesh_features`, `EXT_structural_metadata` and `EXT_instance_features`, READMEs on Cesium's glTF fork, branch `3d-tiles-next` ("Status: Draft"), https://github.com/CesiumGS/glTF/tree/3d-tiles-next/extensions/2.0/Vendor; Khronos pull requests #2082 and #2151 (open), https://github.com/KhronosGroup/glTF/pull/2082, https://github.com/KhronosGroup/glTF/pull/2151.
- **S18.** glTF 2.0 specification: sections 3.9.7 ("Point and Line Materials"), 5.7, 5.8 (animation samplers), 5.24.4 (`mode`), https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html.
- **S19.** `KHR_mesh_quantization`, `EXT_meshopt_compression` and `KHR_draco_mesh_compression` READMEs (README line 115: TRIANGLES or TRIANGLE_STRIP only), https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0.
- **S20.** `BENTLEY_materials_line_style` ("Status: Draft") and `BENTLEY_materials_point_style` ("Status: Complete"), on Cesium's glTF fork, branch `vendor-extensions`, https://github.com/CesiumGS/glTF/tree/vendor-extensions/extensions/2.0/Vendor.
- **S21.** `EXT_mesh_primitive_restart` ("Status: Complete") and `EXT_mesh_primitive_edge_visibility` ("Status: Draft") on Khronos `main`, https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Vendor; the `KHR_mesh_primitive_restart` proposal, pull request #2569 (open).
- **S22.** `3DTILES_content_gltf_vector`: README on branch `donmccurdy/3DTILES_content_gltf_vector` ("Status: Draft", "Written against the 3D Tiles 2.0 specification"), https://github.com/CesiumGS/3d-tiles/blob/donmccurdy/3DTILES_content_gltf_vector/extensions/3DTILES_content_gltf_vector/README.md, pull request #838 (open); tracking issue #825 (says 1.1), https://github.com/CesiumGS/3d-tiles/issues/825; `EXT_mesh_polygon`, Khronos pull request #2570 (open) and its README on Cesium's glTF fork, branch `donmccurdy/EXT_mesh_polygon`. Searched and not found in either repository: `CESIUM_mesh_vector`, `EXT_mesh_vector`, `3DTILES_vector`.
- **S23.** `3DTILES_time_dynamic`, README on branch `3DTILES_time_dynamic` ("Status: Draft"; `CONTENT_TIMESTAMP_START`, `CONTENT_TIMESTAMP_STOP`), https://github.com/CesiumGS/3d-tiles/blob/3DTILES_time_dynamic/extensions/3DTILES_time_dynamic/README.md, pull request #817 (closed, not merged); `3DTILES_content_conditional` on branch `3DTILES_dynamic` ("Status: Draft").
- **S24.** `KHR_animation_pointer` ("Complete, Ratified by the Khronos Group"), https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_animation_pointer/README.md.
- **S25.** 3D Tiles validator: README (lines 15 to 79) and CHANGES.md (lines 52 to 54); npm `3d-tiles-validator` 0.6.1 (2026-01-25), Apache-2.0, https://github.com/CesiumGS/3d-tiles-validator.
- **S26.** Khronos glTF Validator README ("Implemented features", the validated extensions), npm `gltf-validator` 2.0.0-dev.3.10, Apache-2.0, https://github.com/KhronosGroup/glTF-Validator.
- **S27.** 3D Tiles issue #586, "Parity with quantized mesh" (open), https://github.com/CesiumGS/3d-tiles/issues/586; `CESIUM_tile_edges` (Draft), https://github.com/CesiumGS/glTF/tree/3d-tiles-next/extensions/2.0/Vendor/CESIUM_tile_edges.
- **S28.** OGC Web Map Service 1.3.0 (OGC 06-042): 6.7.3.3, 6.7.4, 7.3 (Table 8), 7.4 (Table 12), Annex C, https://docs.ogc.org/is/06-042/06-042.pdf.
- **S29.** OGC Web Map Tile Service 1.0.0 (OGC 07-057r7): 6.1, 7.1 to 7.3, 8, 10.2, Table 9, https://docs.ogc.org/is/07-057r7/07-057r7.pdf.
- **S30.** OSGeo, "Tile Map Service Specification" (introduction, TileMap resource), https://wiki.osgeo.org/wiki/Tile_Map_Service_Specification; OpenStreetMap wiki, "Slippy map tilenames", https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames.
- **S31.** Esri ArcGIS REST API: "Export Map", "Map Tile", "Map Service" (`tileInfo`), "Export Image", https://developers.arcgis.com/rest/services-reference/enterprise/export-map/ and its sibling pages.
- **S32.** OGC API - Tiles - Part 1: Core 1.0 (OGC 20-057): section 2, 4.1.1, clause 13, the media types (examples and optional encoding classes, none mandatory), https://docs.ogc.org/is/20-057/20-057.html; OGC Two Dimensional Tile Matrix Set 2.0 (OGC 17-083r4): `cornerOfOrigin`, Annex D, https://docs.ogc.org/is/17-083r4/17-083r4.html.
- **S33.** OGC API - Coverages - Part 1: Core, Candidate SWG Draft 1.0.0rc4 (19-087): Table 3, clauses 16 to 23, https://docs.ogc.org/DRAFTS/19-087.html; https://ogcapi.ogc.org/coverages/.
- **S34.** STAC 1.1.0, `overview.md`, `item-spec.md`, `catalog-spec.md`, `collection-spec.md`, `commons/assets.md`, https://github.com/radiantearth/stac-spec; STAC API 1.0.0, `item-search/README.md`, https://github.com/radiantearth/stac-api-spec; OGC API - Records, https://ogcapi.ogc.org/records/; OGC Catalogue Service, https://www.ogc.org/standards/cat/.
- **S35.** OGC Cloud Optimized GeoTIFF 1.0 (OGC 21-026): clauses 7 and 8, 7.1.3 (compression: LZW and JPEG, and other possible ones), https://docs.ogc.org/is/21-026/21-026.html; https://cogeo.org.
- **S36.** quantized-mesh 1.0: `README.md` and `SPECIFICATION.md` (layer.json; the two disagree on whether `scheme` may be `slippyMap`), https://github.com/CesiumGS/quantized-mesh at `50f791a`; heightmap-1.0, https://github.com/CesiumGS/cesium/wiki/heightmap-1.0.
- **S37.** Cesium Native `main` at `7564c75`: the headers in `CesiumRasterOverlays/include/CesiumRasterOverlays/`; `doc/topics/raster-overlays.md` (lines 3 to 17) and `doc/topics/how-raster-overlays-work.md` ("Texture Coordinates"); `Cesium3DTilesSelection/include/Cesium3DTilesSelection/RasterMappedTo3DTile.h` (lines 124 to 156); `WebMapServiceRasterOverlay.cpp`, `WebMapTileServiceRasterOverlay.cpp`, `TileMapServiceRasterOverlay.cpp`; `Tileset.h` (line 44: "as well as `layer.json` quantized-mesh assets"); `TilesetContentManager.cpp` (lines 911 to 925); `LayerJsonTerrainLoader.cpp`; https://github.com/CesiumGS/cesium-native.
- **S38.** Cesium Native `main` at `7564c75`: `Cesium3DTilesSelection/include/Cesium3DTilesSelection/Tileset.h` (lines 91 to 103), `TilesetContentLoader.h` (lines 141 to 173), `TilesetContentLoaderFactory.h`; `CesiumVectorOverlays/include/CesiumVectorOverlays/VectorTilesRasterOverlay.h` (line 33) and `src/VectorTilesRasterOverlay.cpp` (lines 168 to 262); `CesiumVectorData/include/CesiumVectorData/GltfConverter.h`; CHANGES.md, v0.61.0 (2026-06-01), "Added `CesiumVectorOverlays::VectorTilesRasterOverlay` supporting vector data loaded from 3D Tiles tilesets"; a search with `git grep -liE 'mapbox.vector|vnd.mapbox-vector|pmtiles'` outside `extern/`: none.
- **S39.** CesiumJS reference documentation, `ImageryLayer` and `ImageryLayerCollection`, https://cesium.com/learn/cesiumjs/ref-doc/ImageryLayer.html.

## 17. Not decided here

The owner's scope fence. This note proposes; it settles none of these:

- **The six decisions of section 12.**
- **The vector seam's contract and drawing** (CS-1461, CS-261), and where records are built (CS-1681, answered).
- **What moves into cesium-runtime for tile selection and decoding in general** (CS-1649), including whether quantized mesh's decoder moves.
- **How Cesium Native and the plugins change to take the runtime:** a parallel project (CS-1778). That includes whether the plugins call the runtime directly, how Native's build takes the runtime (CS-1779), and whether Native's GeoJSON `GltfConverter` and C++ raster overlays give way to the runtime's. Section 10.2 states only what the runtime offers them, and nothing here asks of those teams. (How cesium-runtime and Native relate, and the C interface's form, are answered: CS-1777, CS-1779. Section 10.1's sketch follows the answer and is not an API.)
- **The wording of CS-1754's c2, c3, c5 and check** under decision 12.1's B: the owner's (section 9.4).
- **How 1.x loads the runtime and consumes its styling** (CS-1439), which decision 12.5's A waits on.
- **What else the runtime shares across viewers,** math libraries first (CS-1783), which the transcoder's projections would use.
- **The scale targets for vectors** (CS-1683), which section 7's tiler serves.
- **The motion model and time-dynamic content in general** (CS-648), which section 5.3's side channel feeds.
- **Any hosted or backend tiling service:** a non-goal, named only as what the client transcoder leaves out (section 3.4).
- **Anything about markets, buyers or commercial plans.** The note is architecture only.
- **The handbook.** No tab changes until the owner agrees.
