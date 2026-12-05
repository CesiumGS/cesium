# The content-source seam: `ContentSource` (design, 2026-11-21)

**What this holds:** The design of the one interface every content source implements, `ContentSource`, for CS-552. The owner's call is CS-551 ([content sources as modules](../decisions/2026-11-16-content-sources-as-modules.md)): 3D Tiles, the globe's terrain and imagery, glTF files, MVT, Esri services, USD, PostGIS and code an application writes all load through it, built now. The plan that builds it is [2026-11-21-content-source-seam.md](../superpowers/plans/2026-11-21-content-source-seam.md). The seam's core is built (CS-847, `packages/core/src/source/`, experimental API), and every inlet a source reaches goes through one trust boundary (CS-1188, [trust-boundary.md](trust-boundary.md)); glTF files are the first source behind it (CS-556, `packages/core/src/gltf/`). Where the built names differ from this note's working names, the code is right: the raster sink is `ContentSinks.images`, `ResolvedAsset.kind` is optional (the registry asks each kind when a plain URL names none), and `SourceTick` also carries the invalidations applied since a source's last update.

> **Superseded in part (2026-11-29, [wgsl-input.md](wgsl-input.md)):** styling languages don't lower to Cesium IR in core; cesium-runtime's front ends lower them to its private tree and hand the engine WGSL bound through the source's schema. Shaders that arrive with content never skip the loop check in that design; whether a host may trust a source's shaders is a later design (section 4.6 of that note), separate from this note's trust model, where every registered source is trusted code.

**What it supersedes.** [modular-renderer.md](modular-renderer.md), whose "don't introduce a module system, a package split or dynamic registration yet" no longer holds. Three of its parts carry over: the import-boundary tiers, data-only contracts between tiers, and the styling language's compiler kept apart from 3D Tiles' binding (`FeatureStyle`). The bundle check (`scripts/checkBundle.mjs`) stays as the baseline (CS-553), not as a gate.

**What it read.** Main at `f112dc0903`, 2026-11-21. CS-809 (the fetch and credential provider), CS-814 (camera records) and CS-49 (`src/ir/`) were changing `src/io/`, `src/streaming/`, `src/globe/`, `src/tiles/` and `src/ir/` while this was written, so line numbers are as of that commit.

**What to read first.** "The interface in one page", then "The model: keyed components, and answers that refine (CS-1338)", then "Decisions for the owner" at the end. The rest is detail for each source and each requirement.

## Where today's code stands

Read on `f112dc0903`. Counts are rough. Paths are under `packages/core/src/`.

- **Content and its place are already apart, for tilesets only.** `engine.loadTileset(url)` gives the content (tree, selection, cache), and `world.add(tileset, { placement, opacity, tint, viewMask })` gives a `SceneItem` ([scene-items.md](scene-items.md)). A tileset can have several items, with one selection and one cache. `World.add` takes only a `Tileset3D` (`scene/World.ts:898`), and refuses a globe (`streaming/Tileset3D.ts:729`).
- **Streaming writes through two narrow interfaces.** `DrawSink` (meshes, transforms, draws, materials, clips, pool pressure) and `TilesetHost` (the request scheduler, the other tilesets, the upload budget, `loadGltf`, `uploadModel`, `wake`), both in `streaming/DrawSink.ts`. The import-boundary test (`test/importBoundary.test.ts`) keeps the content tier off the renderer and the GPU.
- **A tile source exists, inside the tileset.** `TileSource` (`streaming/tilesetTypes.ts:23-61`) owns a tree's root, loader and placement, and its optional members (heights, rays, clips, `unloadTile`, `createSelection`) are all terrain's. Its one implementation is `TerrainSource`. A 3D Tiles tileset has no source object: `undefined` means 3D Tiles.
- **The globe is a tileset.** `Globe extends Tileset3D`. About 18 lines of `Tileset3D.ts` branch on the source, and 8 call sites outside it test `isGlobe` (height captures, clamping, the engine, the terrain query backend). The globe's `imagery` and `lights` fields live on `Tileset3D`. CS-554's first done-when undoes this.
- **Imagery is a thin provider, composited outside the frame graph.** `ImageryProvider` (`globe/ImageryProvider.ts:9-25`) is a URL per tile with fixed headers, two tiling schemes and attributions. `GlobeImagery` keeps one slice per terrain tile in a texture array from `SlicePool`, and `WebGpuImageryCompositor` (`render/world/contentResources.ts:350`) composites it in its own command encoder. Those are among the boundary test's named exceptions.
- **Decode runs in one content worker; only terrain's runs on Jobs.** The worker (`io/worker.ts`) knows a fixed set of message types: terrain, its deviation, imagery, glTF (b3dm, i3dm, cmpt, glb through `io/gltfParse.ts`), stars, the sky pack and the glare kernel. `pnts` isn't parsed yet. Terrain posts `Jobs.submit` with priorities and dependencies (`globe/TerrainSource.ts:670`, `:912`). 3D Tiles content and imagery use plain worker requests. A module can't add a message type today.
- **Requests share one scheduler; caches don't.** One `RequestScheduler` per engine, with a window per origin (`streaming/RequestScheduler.ts`), which imagery uses too. Tilesets take free slots in update order; arbitration across them is designed but not built ([tile-selection-and-memory.md](tile-selection-and-memory.md), "Scheduling across tilesets"). The per-tick upload budget and the world's pool pressure are engine-wide, but each tileset has its own byte cache (`cacheBytes`, 512 MiB by default).
- **Vectors and points write the world directly.** `VectorLayer` and `PointSource` (`vector/`) call `World` (`addPointMesh`, `addDraw`, `addFrameCompute`) rather than a sink. The "splats" in today's code are point symbols rasterized in the cull pass (`World.drawSplats`, drawn in the opaque pass). There is no Gaussian-splat content.
- **Styling compiles per consumer.** `FeatureStyle` compiles a style expression against a tile's metadata into a `CustomShader`, and `compileVectorStyle` does the same over a `PointSource`'s layout. Both call `compileStyleExpression`.
- **Queries have two backends.** Heights delegate to the terrain source. Rays go either to the terrain's CPU ray target (`globe/terrainRay.ts`) or to the world's GPU ray casts (`World.castRays`).
- **Credits are per tileset.** `Tileset3D.credits()` merges imagery's and each selected tile's copyright. No engine-wide collection exists.
- **Ion** is called from core (`io/ion.ts`: `resolveIonAsset`, `ionDefaults`), from `ImageryProvider.ts` and from the Viewer ([ion-as-a-module.md](ion-as-a-module.md)). `resolveIonAsset` already returns most of a resolved asset: a URL, headers, a type and attributions.
- **Passes** are registered in one function, `buildViewFrame` (`render/view/viewFrame.ts:161`), in a fixed order: shadows, culls, sky, prepass, opaque, translucent, composite, picks, exposure, present. Two hooks let others in: post stages (`createPostStage`, `GraphStage` in `render/post/chain.ts:99`), after the scene is drawn, and `World.addFrameCompute`, a compute step before culling. Nothing lets content add a pass that draws in the scene.
- **Worker mode** is a protocol table (`thread/protocol.ts`), with no façade built.
- **Other formats:** none for MVT, Esri, I3S, USD, GeoJSON, KML or CZML. glTF files load through `Engine.loadGltf` and `loadModel`.

## The interface in one page

Five layers, each a seam of its own, from the asset a host names to what the renderer draws. Only the middle one is `ContentSource`.

| Layer                 | Interface                          | Who implements it                                              | Item               |
| --------------------- | ---------------------------------- | -------------------------------------------------------------- | ------------------ |
| Bytes                 | `FetchProvider`, `DataResource...` | The engine's default; a host's own (proxies, signing, offline) | CS-809, CS-808     |
| Where an asset lives  | `AssetResolver`                    | Plain URLs; ion; iTwin; a host's own service; a catalog's item | CS-269, CS-818     |
| What the content is   | `SourceKind`, `ContentSource`      | One module per format or service                               | CS-552 (this note) |
| What the engine holds | sinks, the edit layer, queries     | The engine                                                     | CS-552, CS-831     |
| How it's drawn        | the renderer, `RenderFeature`      | The renderer; a module for a new primitive (splats)            | CS-33, this note   |

```ts
// Working names: the public API review (CS-102) names them.

/** One kind of source, registered by a module: "3d-tiles", "quantized-mesh", "wmts", "gltf", "mvt", ... */
interface SourceKind {
  readonly id: string;
  /** Claims a resolved asset by its declared kind, media type or first bytes. */
  accepts(asset: ResolvedAsset): boolean;
  open(asset: ResolvedAsset, host: SourceHost): ContentSource;
  /** Worker job types its decode needs, each a module loaded by URL in every worker. */
  readonly decoders?: readonly ModuleRef[];
  /** The renderer half, only when it draws something the renderer doesn't know. */
  readonly renderFeatures?: readonly ModuleRef[];
}

/** One open source: content that scene items place. */
interface ContentSource {
  readonly kind: string;
  readonly capabilities: SourceCapabilities;
  readonly ready: Promise<void>;
  /** Where and when it has content: bounds, time span, reference frame or CRS. */
  readonly extent?: SourceExtent;
  /** The feature properties a style can bind to (names, types, enums). */
  readonly schema?: FeatureSchema;
  readonly credits: CreditList;
  /** One tick: the views that show it, the time, and what the budget granted. */
  update(tick: SourceTick): void;
  /** Answers it gives beyond what its output answers (terrain's heights where nothing is loaded). */
  readonly queries?: SourceQueries;
  /** Edits back (CS-831). Absent on a read-only source. */
  readonly writer?: SourceWriter;
  destroy(): void;
}

interface SourceCapabilities {
  /** How it decides what to load: a tree by view, the whole asset, by its receivers, or by push. */
  readonly selection: "tree" | "whole" | "derived" | "push";
  /** What it writes: "meshes", "raster", "features", "points", or a registered render feature's id. */
  readonly outputs: readonly string[];
  /** False for a live feed: "settled" (CS-816) never waits for it. */
  readonly settles: boolean;
  /** It pushes changes (below), so nothing polls it. */
  readonly pushes: boolean;
  /** CS-831's write capabilities. `READ_ONLY` unless the source can write. */
  readonly write: WriteCapabilities;
}

/** What the engine gives a source. A source holds nothing else of the engine's. */
interface SourceHost {
  readonly fetch: FetchProvider; // CS-809: every request, credentials, proxies
  readonly resources: DataResourceProvider; // CS-808: named outside data
  readonly jobs: SourceJobs; // decode on the worker pool, by priority, cancelable
  readonly budget: BudgetClient; // wants in, grants out, shared by every source
  readonly sinks: ContentSinks; // where its output goes
  readonly clock: SourceClock; // its world's scene time, with epoch and time scale; wall time apart (CS-960 A)
  /** A push: content changed. Wakes the engine; nothing polls. */
  changed(change: SourceChange): void;
}
```

A source is written once and runs the same on either thread, because it only ever sees `SourceHost`. That is what lets the same module run in worker mode, in Node tests over an in-memory host, and inside a host application that supplies its own fetch, resources and credentials.

## The model: keyed components, and answers that refine (CS-1338)

**Status:** design, 2026-11-24, from the owner's review of what a host application needs of this seam, amended 2026-11-28 by CS-1049's row 3 ([lifetime-and-boundary.md](lifetime-and-boundary.md), Appendix D) and by CS-1363's answer. Nothing in this section is built unless it says so. Read on main at `2bcf2b515a`, and again at `059ed96187` for the round-3 amendments. Where it widens a rule in the sections around it, this section is the seam's model, and those sections describe its first parts. CS-102 reads it.

**Why a model, not five patches.** A host application asked for five things: keys it can make itself, attributes that arrive after the geometry, exact geometry, one way to place content, and answers that improve. Today's `FeatureBatch` carries identity (`names`), geometry (`positions`, `offsets`) and attributes (`properties`) in one value, and `RowSink.put` replaces all three at once. So each of the five would be a patch on that value. Two ideas cover all five:

1. **Content is keyed components.** A feature is a key. Everything else attaches to the key as a component, from any source, at any time, each with one declared owner.
2. **Every answer has a declared accuracy and may be refined.** A draw's representation, a query's answer and a placement's reference frame follow one rule: the engine holds the best answer it has, with its stated accuracy, upgrades it without a jump, and falls back under the shared budget.

### What the model builds on

Each of these is on main today, except where a line says it is decided and not yet built. Paths are under `packages/core/src/`.

- **Keys and IDs.** A feature's key is the source's own text for it (`RowIdentity.names`, a draw's `DrawOptions.id`). Its feature ID is the key's projection in its content's name's namespace, and an instance ID adds the placement (CS-957 A, CS-961, "As built (CS-847)" below). `SourceContent.featureId(key)` and `keyOf(id)` (`source/content.ts`) go each way.
- **Keyed state, three owners** (below): the source owns its base rows, the host owns edits and labels by feature, and the world owns instances.
- **A schema with no identity in it.** `FeatureSchema` (`source/types.ts`) lists property names, types and enum names. `ContentSource.schema` declares one, and nothing in the engine reads it yet.
- **Identity declared outside the seam only.** `IdentityDeclaration.property` and `TaxonomyDeclaration` (`scene/identity.ts`) name the property that keys a feature and the properties that give labels, for tilesets' and glTF models' draws (CS-815; `scene/gltfModel.ts` takes one too). There, a key property's value becomes key text by `String(value)`. `INT64` and `UINT64` properties that aren't normalized are read as exact `bigint`s (`io/features.ts`), so their key text is their decimal form. The seam's `PropertyColumn` has no 64-bit integer column.
- **Accuracy on geometry answers.** The `GeometryQueries` answers to bounds, rays, closest points and segment distances (`geometry/query.ts`), for meshes and B-reps alike, carry a `GeometryAccuracy`: a bound in meters, whether it is exact, and a note of its terms. A route between reference frames states its own through `FrameResolver.accuracy` (`camera/frameResolver.ts`), as a 1σ value. Decided and not yet built: CS-1322 A makes exactness declared, never inferred. Today a route with no `accuracy` is still taken as exact, and CS-1022 builds the change.
- **Queries by key, in one stage.** `SourceQueries.feature(key, { signal })` is asynchronous and cancelable. It has no stages and no accuracy.
- **B-reps outside the seam.** `World.addBrep` (`scene/world/brep.ts`, internal and provisional) draws a `BrepForm` as patch draws diced per view, with each face a feature by its index. Its GPU form can be prepared off the main thread (`BrepOptions.prepared`, made in the kernel worker today). `DrawSink` has no B-rep geometry, so a source can't write one.
- **Placement in four forms.** A draw takes a `parent`, a float64 `origin` and a `model` matrix (`DrawOptions`). A feature row takes a CRS (`FeatureBatch.crs`: EPSG:4979 or EPSG:4978). An extent names a reference frame by a string (`SourceExtent.frame`). CS-556's model sink (`ContentSinks.models`) places a glTF asset by a float64 `ModelBatch.matrix` under its anchor. The core names a reference frame only by `FrameKey.name`.
- **Materials are the world's.** `DrawSink` adds meshes, transforms and draws, and sets a draw's material by index; it creates no material or texture. That is why CS-556 hands a decoded asset to the model sink, which the engine uploads.

### Idea 1: content is keyed components

**A key** is (content name, the source's key text). Its feature ID and instance IDs are as CS-961 makes them, unchanged.

**A component** is one named, typed piece of state on a key. Four families:

| Family          | Examples                                                                         | Owner                                            | Bounded by what is resident? |
| --------------- | -------------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------- |
| Representations | a coarse mesh, a fine mesh, an exact B-rep, a vector feature's vertices          | the source that writes it                        | yes                          |
| Attributes      | property columns, late columns, category keys' attributes                        | the producing source, or a source that adds them | yes                          |
| Placement       | a reference frame's name, a float64 origin, local coordinates                    | the source that writes it                        | yes                          |
| Host state      | edits, labels by feature, state columns that styles read (CS-1108 A), view masks | the host                                         | no: kept until cleared       |

**The rules.**

- **One declared owner per component, whatever the order of opens.** A content's schema declares each component it writes, by name. The producer's names are its own. A source that extends it names each of its components as a pair, its own declared name and the component's name (never joined into one string, since a declared name may hold `:`), so no two owners can declare one name, and which source owns a component never depends on which opened first, in any session or on any peer. A schema that declares one name twice is refused at open. The message names the content by its label and the component by its index in the schema, never by its name: a component's name is the source's text, and the seam's own text never carries a source's text ("What leaves the engine, and what its own text holds", below). Representations are the exception by design: a key may have several, each a component of its own, each with a declared accuracy (idea 2).
- **This widens "keyed state, three owners".** Three fixed owners become one declared owner per component. The three rules that made that section safe still hold: the key is the address, `keyOf` answers as today (from an edit record, a resident row or a draw, and nothing else), and a draw joins its content's namespace only through the content.
- **The two-outcome rule holds for every source-owned component.** The engine holds a source's component for a resident key only. A pushed value for a key nothing resident holds is dropped, and the source brings it with the row when it loads again. Host state is not bounded by what is resident, as today.
- **Declarations are plain data,** in the schema, so they cross threads in worker mode.
- **Every new inlet goes through CS-1188's one boundary, as CS-1049 sets it.** The schema's declarations (`identity`, `taxonomies`, `late`, components and what a source extends), the `columns` and `schema` pushes, an extending source's answers by generation, staged answers, each content's per-query declarations (CS-1285), B-rep data and a `Placement` on a batch are each read once at their inlet, with a schema of their own, under CS-1188's three invariants ([trust-boundary.md](trust-boundary.md)): no late reads (I1), bounded work, with every length checked before anything is allocated by it (I2), and closed text, with no value from a source in any message or report (I3). Under CS-1049 ([lifetime-and-boundary.md](lifetime-and-boundary.md)), each inlet is a member of the capability the engine builds for the source (rule 8), and each one's outcomes are annotations on its schema, in one byte unit (rule 9). "Annotations on the new inlets" below gives them.

**What doesn't change.** A source still writes batches through sinks. `FeatureBatch`, `PointBatch`, `CustomRows` and CS-556's `ModelBatch` stay as they are. They become one projection of a key's components: a producing source writes its components that way, and other owners' components join onto the same rows ("Composition as a join").

### Identity in the schema

`FeatureSchema` gains what keys a feature, and which columns are taxonomies (working names, for CS-102):

```ts
interface FeatureSchema {
  readonly properties: /* as today, with `late` below */;
  /** What keys a feature: its row name, or one property's value. */
  readonly identity?: {
    readonly key: "names" | { readonly property: string };
    /** "global": one key at every level and in every tile; "tile": per tile. */
    readonly scope: "global" | "tile";
  };
  /** Which columns give labels, as `TaxonomyDeclaration` does for tilesets. */
  readonly taxonomies?: readonly TaxonomyDeclaration[];
}
```

- **Which name keys a feature.** `"names"` keys a row by its `RowIdentity.names` entry, as today. `{ property }` keys it by that property's value, as `IdentityDeclaration.property` does for tilesets. Only a string column or an integer column can key. An integer column is an integer typed array (`Int32Array`, `Uint32Array`, `Uint16Array`, `Uint8Array`, and the 64-bit arrays below). A `Float64Array` or `Float32Array` never keys, even when every value is a whole number: `String(1e21)` is `"1e+21"` but `BigInt(1e21).toString()` is `"1000000000000000000000"`, so two writers would make two keys. A source with whole numbers in floats converts them to an integer column. A row with no value there is unnamed: it is keyed by its batch's key and index, as today, and the engine reports once per content, not per batch, that some of its rows have no key.
- **Draws' `IdentityDeclaration`.** Tilesets' and glTF models' draws keep `IdentityDeclaration` until they move behind the seam (CS-554 for tilesets, CS-556's follow-ups for glTF). Then the schema's `identity` replaces it, one declaration per content. How a glTF primitive with several feature-ID sets names the set that keys is settled in that move.
- **Key text, so a host can make the same key (CS-1363, the owner: "Yes, decimal", 2026-11-25).** A string value is its key text as given: no trimming, case folding or normalization. An integer value (8, 16, 32 or 64 bits, signed or unsigned) is its decimal text, as `BigInt(value).toString()` writes it. Two rules hold, each tested both ways (value to text, text to value):
  - **The value, not the bits.** The column's declared signedness decides the text: an unsigned 64-bit all-ones value is `18446744073709551615`, and a signed one is `-1`.
  - **One spelling.** ASCII digits, no leading zeros, no `+`, and `-` only before a negative number. A reader refuses any other spelling (`007`, `+7`, `-0`, `7.0`), rather than normalizing it.

  A host makes the same key with `String(id)` for a `bigint` or `BigInt(id).toString()` for a number. This is the tileset path's rule today (`String(value)` of an exact `bigint`).
- **64-bit integer columns.** `PropertyColumn` gains `BigInt64Array` and `BigUint64Array`, so a source can key a million rows by a 64-bit ID without making a million strings. The engine may hold such keys as 64-bit values and make their text only where a key leaves the engine. Which way it holds them is the second measurement below.
- **CS-961's two parts.** The key gives the feature ID, the same wherever the content is placed. The scene item that places the content (`world.add`) gives the instance ID. Nothing here changes either, and a key's `Placement` component ("One placement") changes neither.
- **Taxonomies.** `TaxonomyDeclaration` moves into the seam's schema with the same shape: labels read directly, from a property's values, or set by the host.

### A schema that grows additively, live

- **Declared late columns.** A property may be declared `late: true`. The engine shapes its column in every resident batch at once, null in every row, so a style compiles against it from the start. A fill doesn't recompile anything. A style reads a null as it reads any property's no-data value.
- **A push fills them in place, joined by key.** A new push kind, `{ kind: "columns", keys, columns }`, carries arrays of keys and a column of values per property, about a million at a time, with no script loop per key.
- **What a `columns` push does with each value** (restored by CS-1049's row 3, after the first fix round dropped them):
  - a value for a resident key patches that key's rows in place;
  - a value for a key nothing resident holds is dropped (the two-outcome rule): the source brings it with the row when it loads again;
  - a column of another type than its declared one invalidates the resident batches that hold any of its keys, and their source loads them again, as a `features` patch that doesn't fit does today. A typed-array column is all one type, so this is a whole column, checked at apply against the resident column, not at the inlet;
  - a value for a column a source that extends the content owns, dropped because its key isn't resident, comes back through that source's next notice of the key ("Composition as a join").
- **How a `columns` push counts, and its bounds.** A `columns` push counts as one op against `MAX_QUEUED_CHANGES` (10 000, `source/runtime.ts`), so a million-key push doesn't trip the op bound. Its size is in bytes, CS-1049's one unit, and its bounds, with what passing them does, are its annotation below.
- **Enums grow by appending.** An enum's names are append-only: an index never changes meaning. A push may append names (`{ kind: "schema", append: { [property]: names } }`). Each enum value is a **category key** with components of its own: visibility, and overrides by group (color, opacity, emphasis). The host writes them as style inputs: a table indexed by the enum's index, read through CS-1245's `column` type and `cesium/tableGet` once that decision is answered, with literals as uniforms (CS-55). Writing a category's visibility writes a table entry, never a new module or pipeline, which CS-55's style cost test already checks for value edits.
- **Every other schema change is an invalidation.** A removed or renamed property, a changed type, a changed identity or a reordered enum invalidates everything for that content, reported, and styles over it compile again.

### Derived geometry inherits identity

Edges, silhouettes, outlines and section caps carry the feature and instance IDs of what they came from. Nothing derived gets an ID of its own.

- A B-rep's edges and sections on the stroke path (CS-1336) carry their body's IDs, with the edge or face as an `EntityRef` beside them.
- An outline drawn from the feature mask (CS-1116) is drawn from IDs the mask already holds.
- A silhouette found in the ID image carries the ID it was found on.
- A section cap carries the IDs of what it cuts. Main has three cap paths, and they differ:
  - **Mesh caps** (`MeshCaps`, `scene/world/caps.ts` and `meshCaps.ts`) already carry their element's feature ID (`CapStyleInput.feature`), and are styled by it. What is missing is the two-part form: the feature ID from the key, and the instance ID of the item.
  - **B-rep caps** (`BrepCaps`, `scene/world/caps.ts`) draw each section through `addBrep`, so they are picked as a form of their own, with faces as features and no feature from the solid (`feature` undefined). They should carry the solid's IDs.
  - **The view's caps** (`View.clipCaps`, `scene/world/capFaces.ts`) are a flat color per view, drawn on the GPU, and nothing in that file names a feature. They should report the solid they close.
- A pick on any of them reports the source feature, never a separate thing.

### Exact geometry as a representation of a draw

- **A B-rep is drawn as the content's draws,** on the experimental tier, beside meshes: a patch mesh and its draws, which the engine writes for the content (below), so they take its feature and instance IDs, its items and its edits like any draw. It is placed as a mesh is, by a `Placement` ("One placement"), and it takes instances as a mesh does.
- **A source reaches it through an engine-uploaded sink,** as CS-556's models do. A source can't create a material through `DrawSink`, and a B-rep has a material per face. So a source hands plain data to a B-rep sink (`ContentSinks.breps`, a working name): the form or its prepared patches, its bodies' keys, a material record per face (plain values, as glTF's material is), instances and its `Placement`. The engine checks it at CS-1188's boundary, creates the materials, and writes the patch mesh and draws itself.
- **The engine writes the patches through its own grant, never through the source's draw sink** (CS-1049's row 3). Today `ContentSinks.draws` is a `Proxy` over the live world, so a source can reach `World.addPatchMesh` through it ([lifetime-and-boundary.md](lifetime-and-boundary.md), Appendix A, rule 8). No member of the object handed to a source can be the B-rep path, since any member a source holds is an inlet. So the B-rep sink's writer is engine-side: it writes through the world behind the content's draw sink, under the grant CS-1189 (row 4) gives engine writers when it makes the draw sink a frozen capability. Until CS-1189 lands, this design names that seam the B-rep writer (`BrepWriter`, a working name), held by the B-rep sink and never by a source. The patch draws are drawn as the content's draws: they take its feature and instance IDs, its items and its edits like any draw.
- **CS-1049's rules fit option A of question 3.** The sink is a member of the source's capability (rule 8). A prepared form crosses as an opaque handle once CS-1513 (row 6) makes the model sink's decoded asset one, and the B-rep sink follows that pattern. Recommended over the other way, material records on `DrawSink`, because it keeps `DrawSink` free of material creation and follows the precedent CS-556 set. CS-102 decides (question 3 below); the design assumes the sink meanwhile.
- **Features per body, material per face.** A body is the feature: its key, its IDs. A face is an entity of it (`EntityRef`, kind `face`), with its own material. This changes today's provisional `World.addBrep`, where each face is a feature by its index.
- **The engine chooses a representation per view.** A key may have a mesh and a B-rep, or several meshes, each with a declared error in meters (a chordal error, or a B-rep's model tolerance). A key's representations are held side by side, under the shared budget: a finer one doesn't replace the mesh. Idea 2's rule governs a key's current answer to a query; for drawing, each view chooses among the representations held. Per view, the engine draws the coarsest one whose error, projected into that view, is within the view's error target in pixels. It asks the shared budget for the finer ones as `refine` wants, with their CPU and GPU bytes (CS-322's ledger) and their benefit per byte (CS-317).
- **It draws the mesh when the exact form is dropped.** When the budget refuses or reclaims a B-rep, the key's mesh draws, so nothing goes missing. So a key with a B-rep has a mesh, from any owner: a source that extends a tileset with B-reps uses the tileset's meshes. A B-rep written for a key with no mesh is refused, reported.
- **Preparation is a job.** Turning a form into its GPU patches (`prepareGpuPatches`) runs on Jobs, as CS-89 moves the B-rep kernel and section workers onto Jobs. Its output is plain data a tile can carry, so a tile can bring it prepared.
- **The tile format for view-refined exact content** stays with CS-305 (the tiler) and CS-576 (NURBS or pre-split patches).

### One placement

One value places rows, extents, meshes, models and B-reps alike:

```ts
interface Placement {
  /** A reference frame by its registered name (`FrameKey.name`). */
  readonly frame: string;
  /** Meters, float64, in that reference frame. */
  readonly origin: readonly [number, number, number];
  /** Rotation, scale and small offsets of local coordinates, column-major, 16 numbers; identity if absent. */
  readonly model?: readonly number[];
}
```

- It is plain data: a name, not a reference frame object, so it works in worker mode.
- Coordinates under it are local, near the origin, so float32 suffices where the GPU reads them.
- `FeatureBatch` and `PointBatch` take a `placement` as well as today's `crs`, which stays for geographic rows. `SourceExtent.frame` becomes the placement's reference frame. A B-rep's form is in local coordinates under its placement.
- **In the draw path,** a source's mesh or B-rep takes a `Placement`, and the engine turns it into today's `DrawOptions`: the reference frame's name becomes the anchor it hangs under (`parent`), and `origin` and `model` pass as they are. `DrawOptions` stays the handle form underneath, so a draw placed either way is the same draw.
- **For a model** (CS-556's `ModelBatch`), which today has only a `matrix` under the default Earth-fixed anchor: `ModelBatch` gains a `placement`, as `FeatureBatch` does. The reference frame's anchor replaces the default one, and `matrix` becomes the translation to `origin` times `model`.
- **Anchors are bounded.** A world has 31 anchors (slots 1 to 31 of `MAX_ANCHORS`, 32), and a resolver binds each to a reference frame (`FrameResolver.bindAnchor`). The host's own anchors, the globe's and each body's take from the same 31. Placements share what is left: one anchor per reference frame in a world, however many placements name it. A batch whose `Placement` names a reference frame that would need a 32nd anchor is refused, reported by the content's label, and the rest of the content still draws. The engine keeps the refused batches' keys, and when an anchor frees it invalidates them, so their source selects and loads them again. Follow-up 6 tests both.
- **Measurement reads the reference frame's accuracy.** A measured distance composes each placement's route accuracy (`FrameResolver.accuracy`) with each representation's. Under CS-1322 A, once CS-1022 builds it, a route with no declared accuracy is unstated, and so is the measurement, with a note naming the step. It is never 0 m by default.

### Idea 2: every answer has a declared accuracy and may be refined

One rule, for draws, queries and placement:

- **The engine holds a current best answer, with its stated accuracy.** "Stated" means declared by whatever made it. An accuracy nobody declared is unstated, never inferred (CS-1322 A).
- **It upgrades without a jump.** A later answer replaces the current one only if its stated accuracy is no worse. A stated accuracy is better than an unstated one, so an unstated answer never replaces a stated one, and a stated one always replaces an unstated one. "Without a jump" has a checkable meaning, per kind of accuracy. An accuracy is either a bound (`GeometryAccuracy.meters`: how far an answer may be) or a 1σ value (`FrameResolver.accuracy`), and the two are never added together. To rank two answers whose accuracies are of different kinds, a 1σ value counts as a bound of 3σ, which assumes a Gaussian error. Under a bound, the refined answer lies within it. Under a 1σ value, it lies within 3σ. A refinement past that is still taken, since it is the better answer, and the engine reports that it landed outside the earlier answer's bound, or outside 3σ. That report states a fact, not a fault: about 0.3% of honest refinements under a Gaussian error land past 3σ, and more under heavier tails. Under an unstated accuracy, nothing is checked.
- **It falls back under the shared budget.** A refinement that costs bytes is a `refine` want. When the budget refuses or reclaims it, the engine keeps or goes back to the coarser answer, and its accuracy says so.

Its three uses:

| Use       | Coarse answer                                   | Refined answer                                                 | Item            |
| --------- | ----------------------------------------------- | -------------------------------------------------------------- | --------------- |
| A draw    | a coarse mesh, with its chordal error           | a finer mesh, or the exact B-rep                               | CS-322, CS-317  |
| A query   | a local answer from what is resident            | the source's answer, then the host server's                    | CS-303, CS-1284 |
| Placement | a reference frame's stand-in, with its accuracy | the reference frame's own data, once loaded, with its accuracy | CS-1322         |

### Staged queries

- **Answers by key, asynchronous and cancelable.** A query names its keys, its kind (a pick's, a ray's or a snap's answer, as CS-1285 lists them, or a feature's geometry or attributes by key) and an `AbortSignal`. It returns its answers as an async iterable: one stage at a time, each with its accuracy and where it came from (`"local"`, `"source"`, `"host"`). Through the worker-mode façade the stages arrive as events.
- **A local answer first.** It comes from what is resident: a mesh's vertices with their chordal error, or a resident B-rep, exact in route and within its declared model tolerance (as `GeometryAccuracy` states it today, so nothing reads as 0 m). The source's answer (`SourceQueries`) and then the host server's (CS-303) upgrade it by the rule above.
- **Cached per key, and stale requests aborted,** as CS-303 asks: a moving cursor aborts what it no longer needs.
- **Every content declares, per kind of query, whether it answers** (CS-1285). A query a content doesn't answer gets an explicit refusal, naming the content's label and the reason, never an empty answer. For content drawn by a render feature, CS-848's required `ids`, `rays` and `shadows` declarations are what the content declares for picks and rays: CS-1285's declaration for those kinds is derived from them, never stated twice, and CS-1285 adds the kinds a render feature doesn't declare (snaps, region reads).
- **This is CS-1284's and CS-302's shape:** vector features' and points' source geometry by key, and a B-rep's exact answer as a representation's stage.

### Composition as a join

- **A source adds components to keys another source produced.** Its schema names the content it extends, by that content's declared name, and the components it adds. It doesn't wrap that source or rewrite its draws.
- **The shared key space is what declared names give.** A key is (declared name, key text), so two sources that agree on a name and on key text meet on the same keys. A content with a session name can't be extended: a session name means nothing outside its session (CS-1147 E), and the engine refuses a source that names one as the content it extends, reported.
- **At tile load.** When a batch of the producer's keys becomes resident, the engine tells each source that extends it which keys arrived, once per batch, with a generation number for that batch. Each answers through a sink of its own, by key, now or later, naming the generation. An answer to an older generation is dropped, so keys that leave and come back never take an answer meant for their last stay. Until it does, its late columns are null and its representations absent. When the keys leave, their joined components are freed, under the two-outcome rule.
- **Its components reach the draws** as columns that styles read, as representations the engine chooses among, or as placement.
- **Who answers a query by key.** Each component's owner answers for it. For geometry, every representation's owner may answer, as stages, in whatever order they arrive; each stage replaces the current answer only by the rule in idea 2. For a feature as a whole (`SourceQueries.feature`), the producer answers, and other owners' components join in by name, with no overlap, since each component has one owner.
- **Which source's writer takes an edit.** An edit to a component goes to its owner's `SourceWriter`. An insert or a delete of a key goes to the producer's. A component whose owner has no writer is read-only.
- **Every edit resolves in the producer's namespace.** A key's feature ID is the producer's: the hash of the producer's name and the key. So a change set about a producer's keys names the producer as its `source`, whichever component it changes, and `SourceContent.resolve` checks it against the producer's content as today. An extending source holds no namespace of its own for those keys: it resolves them through the producer's content. Each op that changes an extender's component names that component by its owner pair (the extender's declared name, the component's name), in an optional field each op gains. That changes the change-set JSON form, a public format: its version goes from 0.2.0 to 0.3.0, and a 0.2.x reader refuses a 0.3.0 change set, since a reader reads its own minor version only. CS-102 decides it (question 4 below); until then, an extender's components are read-only. Host edits to any component of a producer's key are held in the producer's content's edit layer, keyed by the producer's key and feature ID. On commit, the engine splits the change set by owner and hands each owner's `SourceWriter` its ops, each still naming the producer's keys. It isn't atomic across owners: transactions across sources are outside CS-831's scope.
- **With CS-554 and CS-991.** Tilesets take a declared name when they move behind the seam (CS-554, CS-1089 A), so their keys can be extended. A source that extends another is an ordinary kind, so a module in another package registers one by package name (CS-991).

### Annotations on the new inlets (CS-1049, rule 9)

CS-1049 makes each inlet's outcomes annotations on its schema, in one byte unit, and CS-1512 (its row 5) builds the format. These are the annotations this model's inlets carry, written in that format's four parts: the byte charge, what a refusal does, what a call after its content ends does, and the apply rules. A schema node with no annotation of its own takes its nearest annotated ancestor's.

**One byte unit (CS-1338 A).** This table is hand-written input: CS-1512 generates the inlet table from the annotations themselves. Every inlet charges bytes at copy-in: a typed array its bytes, and a string 2 bytes a UTF-16 code unit, keys and cells alike. Op, key and node counts stay only as CPU bounds. Every push kind charges its bytes, in this one unit, to its source's queue budget (`MAX_QUEUED_BYTES`, a working name for CS-1512's constant), from when it is queued until its last value applies. The queue budget is 512 MiB, twice the push budget, so a largest push still applying across ticks leaves room for another; CS-1512 checks that ratio when the engine loads. Past the queue budget, the source's queue collapses into one invalidation of everything, reported, and that collapse is intended: the reload brings committed state. Retained bytes are charged from the engine's own meter (CS-1406): the bytes it copied in, and measured GPU bytes for what it uploads.

| Inlet and case                              | Byte charge                                                                                                                                                                                                                                          | A refusal                                                                                                                                                                                                                                                                                                                     | After its content ends                                                                                                                                                                  | Apply rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SourceHost.changed`, case `columns`        | Keys and cells, typed arrays and strings, against the push budget (`MAX_PUSH_BYTES`, 256 MiB a call). CPU bounds: at most 1 048 576 keys, and `MAX_NODES` (4 194 304). Retained: the bytes of the late columns it fills, from the engine's own meter | Invalidate: a push past a bound, or malformed in structure (an array of the wrong kind, lengths that don't agree), becomes an invalidation of everything, reported, so the reload brings the values; nothing is half applied. The inlet checks structure only: a column's declared type is checked at apply (the value rules) | Dropped, as every push after close is today                                                                                                                                             | One op toward `MAX_QUEUED_CHANGES`. Its bytes count toward its source's queue budget (`MAX_QUEUED_BYTES`, 512 MiB) from when it is queued until its last value is applied; past that budget the source's queue collapses into one invalidation of everything. Then the four value rules under "A schema that grows additively, live". Order holds per source: nothing behind a push from the same source applies until the push finishes, across ticks if it must, under `Engine.jobBudgetMs`; other sources' pushes in the engine's one queue go on past it. Today each change applies whole, so splitting one across ticks is new with this case. A batch put while the push is half applied is at or past it (`RowSink.put`), so the rest of the push may write older values onto it, which the source's later push, queued behind, corrects |
| `SourceHost.changed`, case `schema`         | Each appended name, and each property name, at 2 bytes a UTF-16 code unit, against the push budget. CPU bound: `MAX_NODES`                                                                                                                           | Invalidate: malformed, or anything but an append (a rename, a reorder, a removed name), is an invalidation of everything, reported, and styles over the content compile again                                                                                                                                                 | Dropped                                                                                                                                                                                 | One op. Names append to their enum; no index changes meaning, and category keys' attributes stay as the host set them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| An extending source's answer, by generation | As `columns`, against the batch budget (`MAX_BATCH_BYTES`, 256 MiB a call)                                                                                                                                                                           | Throw into the extending source's own load, as a sink's `put` does today                                                                                                                                                                                                                                                      | If the extending source's content has ended: throws, as a `put` after close does. If the producer's content has ended, its keys have left, so the answer's generation is older: dropped | A sink write, applied at once, not queued, so no queue budget; retained bytes from the engine's own meter. An answer to an older generation is dropped, not reported. Otherwise its values patch the keys' rows by the four value rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `ContentSinks.breps`, `put` (working name)  | Its typed arrays (patches, control points, instances), and its strings (keys, material records' text), against the batch budget. Retained: the GPU bytes the engine measures for the patches                                                         | Throw into the source's own load. A B-rep for a key with no mesh, from any owner, is refused this way                                                                                                                                                                                                                         | Throws                                                                                                                                                                                  | Replaces what its key held. The engine creates the face materials, and the B-rep writer writes the patch mesh and draws under the engine's grant; no source holds that writer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| The schema's declarations, at `open`        | Names at 2 bytes a UTF-16 code unit, against the open call's budget                                                                                                                                                                                  | Throw at `open`: a duplicate component is named by its index in the schema and the content by its label, never by its text                                                                                                                                                                                                    | Not reachable: a schema is read once, at `open`                                                                                                                                         | None: a declaration is read once, and a later change is a `schema` push                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

Staged answers and each content's per-query declarations (CS-1285) are inlets too. Their follow-ups annotate them: follow-up 5 for staged answers, and CS-1285 for its declarations, each in CS-1512's format.

**The tests these annotations drive.** Each is a `test/sourceSeam.test.ts` case, written by the follow-up that builds its inlet, in CS-1512's format (CS-1512 itself writes the cases for today's inlets and for the string charge):

- **Follow-up 3, `columns`:** a resident key is patched in place; a key nothing resident holds is dropped, and the reload brings its value; a mistyped value invalidates only the batches that hold its key; 1 048 576 keys of 200 characters (400 MiB in strings) are past the push budget and become one invalidation of everything, reported, with none of its values queued; a mistyped whole column invalidates only the resident batches that hold its keys; pushes each within the push budget that together pass the queue budget collapse the queue; a push from the same source behind a half-applied one waits, and another source's push doesn't; a `features` push while a largest `columns` push applies still fits the queue budget; a push after its content ends is dropped.
- **Follow-up 3, `schema`:** an append keeps every index; a reorder or a rename is an invalidation of everything.
- **Follow-up 4, an extending source's answer:** an answer to an older generation is dropped; a malformed one throws into its own load.
- **Follow-up 7, `breps`:** a key with no mesh is refused; a `put` after its content ends throws; and CS-1512's capability walk (`test/capabilityWalk.test.ts`), once CS-1189's grant is in, finds no member a source holds that reaches the B-rep writer or `World.addPatchMesh`.

### Where the model stops

- **It is logical.** A tile's batch stays co-located for the GPU: the rows the GPU reads are a projection of the joined components, in key order, patched in place when a component arrives. Nothing on the GPU follows a key to a component.
- **It is not a general database.** There are no queries by value, filters, secondary indexes, history or transactions across owners. A host's own database stays the host's.
- **`DrawSink` keeps its handles.** Meshes, draws and transforms are still handles, and a representation is a handle too. A key names a feature; it never replaces a handle in the draw path.
- **The budget is still a ledger,** and the two-outcome rule still holds.

### The two measurements that decide whether it holds

1. **The join's cost at tile load, the engine's side only:** the time to notice each extending source of a batch's keys, apply their answers and patch the batch's columns, per 1,000 features, with 0, 1 and 4 sources extending it, in the apply phase. An extending source's own latency, between the notice and its answer, is not counted: the spike's extenders answer at once.
2. **The key registry's memory per resident feature:** bytes per feature for its key, its feature ID and the maps between them, at 1,000,000 resident features, with string keys of 8 and 36 characters and with 64-bit integer keys held as values.

Both are the spike's own lab measures, not a suite scene's. The model holds if the join of a 1,000-feature batch with 4 sources extending it takes at most 0.4 ms (a tenth of the apply phase's default budget, `Engine.jobBudgetMs`, 4 ms), and its runs with 1 and 4 extenders sit within Dyno's noise band of each other per extender (`dyno suite compare`); and if the registry holds a feature in at most 64 bytes beyond its key text. If either fails, the fallbacks are joins deferred to the apply phase's spare budget, and integer keys held as 64-bit values. The first follow-up takes both through Dyno, with run IDs.

### Which filed items become components or steps

| Item              | What it becomes                                                                                                                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CS-338            | Host state: state columns keyed by feature, written in bulk by key in arrays of keys and values. Host state outlives what is resident, so "unknown" means a key nothing resident holds now: it is kept, and the call reports how many such keys it took |
| CS-1116           | Host state per view: a mask by feature ID, which post stages read                                                                                                                                                                                       |
| Labels by feature | Host state, as `SourceContent.setLabels` keeps it today                                                                                                                                                                                                 |
| CS-1284           | A staged query of a representation's source geometry by key, with its accuracy                                                                                                                                                                          |
| CS-1285           | Each content's declarations, per kind of query, of whether and how accurately it answers                                                                                                                                                                |
| CS-303            | The host server's stage of a staged query                                                                                                                                                                                                               |
| CS-961            | The key and its two IDs, unchanged                                                                                                                                                                                                                      |
| CS-991            | A source that extends another is a kind an outside package registers                                                                                                                                                                                    |
| CS-554            | Tilesets take declared names, so their keys can be joined                                                                                                                                                                                               |
| CS-302            | The exact stage of a query on a B-rep representation                                                                                                                                                                                                    |
| CS-1336           | Derived geometry that carries its body's IDs                                                                                                                                                                                                            |

### Follow-ups, in order

For the main session to file. Each needs CS-1338. Projects: CS-191 (the seam) unless it says otherwise.

1. **Measure the join and the key registry through Dyno.** A spike in `spikes/keyed-components/`: a test-only source that extends a sample source, and a Dyno lab case that takes both measurements above, with run IDs. No engine code beyond the spike.
2. **Identity in the schema.** `FeatureSchema.identity` and `taxonomies`, 64-bit integer columns, and the key-text rule, tested both ways: a host's `String(bigint)` gives the engine's key. Needs CS-1363 (decimal key text, both rules tested both ways: value to text, with signed and unsigned all-ones; and a reader that refuses `007`, `+7`, `-0` and `7.0`) and CS-1188.
3. **Late columns and appended enums.** `late` properties, the `columns` and `schema` pushes with their bounds (one op a push, 1 048 576 keys and CS-1188's budgets a push, 256 MiB queued, each tested past its bound), and category keys' attributes as style inputs. Needs 2, CS-55, CS-1188, CS-1512 (the annotation format and the string charge) and the answer to CS-1245.
4. **Components and the join.** Component declarations with one owner each, a source that extends another by declared name, and the join at tile load with its generations. Needs 1 (its results hold), 2, CS-1188 and CS-1512; edits to an extender's components also need question 4's answer.
5. **Staged answers.** The staged answer type, the rule that a refinement lies within the last stated bound or 3σ, and `SourceQueries` by key with stages. Needs 2 and CS-1188. CS-1284, CS-303 and CS-302 build on it.
6. **One placement.** `Placement` on rows, extents, models and the draw path, read by measurement with CS-1322's rule, with the anchor bound and its retry tested. Needs CS-1022 and CS-1188. Project CS-196.
7. **A B-rep drawn as the content's draws, experimental.** Through the B-rep sink (or material records, per question 3's answer): features per body, material per face, instances and placement as for meshes, and preparation on Jobs. Needs 6, CS-89, CS-1188, CS-1189 (the engine's grant), CS-1512 and CS-1513 (the opaque-handle pattern it follows). Project CS-193.
8. **Representations chosen per view under the shared budget,** with the mesh drawn when the exact form is dropped. Needs 7, CS-322 and CS-317. Project CS-193.
9. **Derived identity:** mesh caps' feature IDs take the two-part form; B-rep caps carry their solid's IDs instead of face-index features; the view's caps report the solid they close; edges, silhouettes and outlines carry their source's IDs. Each is tested by a pick. Needs CS-1336 and CS-1116. Project CS-190.

Decisions for the owner: question 1 is answered (CS-1363), and question 2 waits. Questions 3 and 4 are CS-102's to decide. CS-1049 has merged; it answers none of the three, and its rules 8 and 9 shape option A of question 3.

### Questions for the owner

1. **The key text of an integer key. Answered: CS-1363, A (the owner, "Yes, decimal", 2026-11-25),** with its two rules (the value, not the bits; one spelling), in "Identity in the schema". Hosts make and save key text, so its form is a format outsiders write.
   - A. One form: decimal, as `BigInt(value).toString()` writes it. _Recommended:_ it is today's tileset rule, a host makes it in one call, and every source then meets on the same text.
   - B. Decimal plus a second text form the content declares; sources that differ wouldn't join.
   - C. Keys typed as a string or a `bigint`, with no text for integers. It changes every key in change sets, `StableKey` and the edit layer.

2. **When the shapes are reserved.** The API review (CS-102) reads this seam's contract.
   - A. CS-102 reserves four shapes before it approves the seam: the schema's identity, component declarations, the staged answer and `Placement`, on the experimental tier. The builds follow the ordered list. _Recommended:_ the shapes are what a host builds against, and reserving them costs no build.
   - B. CS-102 approves the seam as it is, and these shapes come later as additions.
   - C. Build follow-ups 2 to 5 before CS-102 approves the seam.

   Assumed meanwhile: A, so the design's shapes are written as working names for CS-102. CS-1049 adds one thing to weigh: handles in the public API are CS-102's too, so the shapes it reserves can name nodes by handle.

3. **For CS-102: how a source supplies a B-rep's face materials.** `DrawSink` creates no material, and CS-556 answered the same need for glTF with an engine-uploaded sink.
   - A. A B-rep sink (`ContentSinks.breps`) that takes plain data, face material records included; the engine creates the materials and writes the patch draws through its own grant, as the content's draws. _Recommended:_ it keeps `DrawSink` free of material creation, follows CS-556's model sink, and puts every value through CS-1188's boundary at one inlet.
   - B. `DrawSink` gains material records (`addMaterial` from plain values), and a B-rep is written with `addBrep` on it.

   Assumed meanwhile: A.

4. **For CS-102: the change-set format for edits to an extender's component.** Each such op names its component's owner pair, so the change-set JSON form changes.
   - A. An optional owner field on each op, in format 0.3.0; 0.2.x readers refuse 0.3.0 change sets, as the reader's rule already says. _Recommended:_ one change set per edit, resolved in the producer's namespace, split by owner on commit.
   - B. No format change: an extender's components stay read-only until CS-831's writers need them, and the field comes with that work.

   Assumed meanwhile: B's behavior (read-only), with A's shape written as the working design.

## What a source provides

### Selection

Each source decides what to load. The engine decides how much any source may load. That split is the seam's main line, and it's what admits an outside tiling engine (CS-806): a source that brings its own tree and selection still asks the same budget.

- **`tree`:** content in a hierarchy chosen by view: 3D Tiles, terrain, I3S, MVT, PostGIS by tile. Most of them use the tile-tree kit (below) and never write selection themselves.
- **`whole`:** one asset, loaded once, maybe with parts deferred: a glTF file, a USD stage, GeoJSON, CZML. Selection is trivial, except where the asset defers parts (USD payloads, glTF 2.1's external references), which load by view like tiles.
- **`derived`:** chosen by what it lands on. Imagery has no geometry of its own: the tiles it needs follow the receivers' tiles (terrain today, any ground later under the surface-projection design). The receiver asks the raster source for a footprint at a resolution.
- **`push`:** content arrives from the source's side, not from a view's request: a live feed of moving objects or sensor readings.

**The budget, shared by every source.** `SourceTick.grant` carries what the engine allots to this source this tick, and `BudgetClient.want(...)` is how a source asks. A want has a class (`now` for a hole in a view, `refine`, `prefetch`), a benefit (screen-space error removed times screen coverage times view weight), a cost (bytes, decode time) and an origin. After every source has updated, the engine arbitrates per origin and over one byte budget for all sources (today each tileset has its own `cacheBytes`), class first, then benefit per cost, with aging. That is the design in [tile-selection-and-memory.md](tile-selection-and-memory.md), "Scheduling across tilesets" and "Budget-driven refinement", made the seam's contract. Classes make sources comparable where their priority numbers aren't.

**The tile-tree kit.** Today's tuned machinery becomes a kit that `tree` sources share, not part of the interface: `BudgetedSelection` and `Stepwise` traversal, `TouchOrder` and eviction, LOD transitions and geomorphs, curvilinear maps, occlusion and casters. A source built on it supplies its tree (nodes, bounds, errors, content keys) and its decode, and the kit does the rest. 3D Tiles, terrain, I3S and MVT use it. Cesium Native doesn't, and doesn't need to.

### Requests and decode

- **Every request goes through `host.fetch`,** CS-809's provider, so credentials renew, proxies rewrite and enterprise headers apply to every source alike. Its retries and backoff follow CS-147's per-tile episodes, and they count against the origin's window.
- **A source's credentials stay on their origins** (CS-966). A source's headers, and a `Credential` that lists no origins, go only to the source's own origin; a `Credential` that lists origins goes only to those. The host's request hook decides what is sent (CS-1034 A): what it returns goes as is, and a hook that moves a request for the source's origin to a third party's server, a mirror, sends the source's headers there. Only a `Credential` that lists its origins is checked again on the hook's URL. A request that carries a source's or an origin rule's header other than `Authorization` (which fetch strips on a cross-origin hop), `Accept` or `Prefer` follows redirects through the provider (CS-1033 A): in Node each hop is checked as a fresh request, and in a browser, which hides where a manual redirect goes, the redirect is refused.
- **Decode is a job type a module registers, always on Jobs.** A source's decoders are modules loaded by URL into every worker of the pool, each a pure function of its payload whose large arrays are transferred, as `worker.ts`'s message types are today. 3D Tiles content and imagery move from plain worker requests onto `Jobs.submit`, as terrain already is. A job's priority is its want's place in the arbitration, read each time the queue sorts, so a job follows its tile as the camera moves. A source never makes its own worker.
- **Output is plain data:** `MeshData`, columnar feature and point rows, images or image bytes, property tables. That's what crosses from a worker, and what a sink takes.

### What it hands the renderer: sinks

A source never sees `World`, the renderer or a GPU type. It writes into sinks, each a narrow, data-only interface like today's `DrawSink`:

| Sink          | Takes                                                                                            | Today                                 |
| ------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------- |
| `DrawSink`    | Meshes, transforms, draws, materials, clips: what tiles and models are                           | `DrawSink`, as it is                  |
| `RasterSink`  | An image with its footprint (a tile in a tiling scheme, or a box in a CRS), its time and credits | `GlobeImagery` reads providers itself |
| `FeatureSink` | Columnar vector features: points, lines, polygons, labels, with properties and a clamp mode      | `VectorLayer` writes `World` itself   |
| `PointSink`   | Columnar points: point clouds, tracks, sensor readings                                           | `PointSource` writes `World` itself   |
| custom        | Rows for a registered render feature (Gaussian splats), plain data its renderer half reads       | none                                  |

**Two rules on everything a sink takes:**

- **Stable identity (CS-815).** Every feature, draw and point carries an ID made from content (source, content key, feature-ID set, feature ID) or given by the host. The same feature gets the same ID when its tile reloads, at another level, or in another run. The edit layer, picks, ID images and ray hits all key by it.
- **Credits ride with content.** A tile's or image's credits come in with it, so the credits shown are those of what's on screen, as Bing's per-tile credits need (CS-810).

**Queries run on what the engine holds.** Picks, rays, heights and clamping run over the sinks' content and its acceleration structures, so they work for every source, an outside tiling engine's included. A source may add answers of its own in `queries`: terrain answers a height where no tile is loaded yet, and a feature service answers a lookup by ID.

## How styling binds

The styling language stays in core and lowers to Cesium IR ([core-ir.md](core-ir.md)), as decided. What binds a style to a source is the source's `schema`: the properties its features carry, with their types and enums. A style is compiled once per style and schema pair into a kernel, and the sink's property tables feed it, keyed by stable ID.

- **3D Tiles' binding** (`FeatureStyle`, the metadata-to-property mapping, the 1.x conformance tests) moves into the tiles module, as [modular-renderer.md](modular-renderer.md) proposed.
- **Each source maps its own metadata to a schema:** `EXT_structural_metadata` for 3D Tiles and glTF, MVT tags, Esri fields, USD primvars and `SemanticsLabelsAPI` labels.
- **Front ends for other style formats** compile to the same language, so they don't need a second compiler: a MapLibre style's layers for MVT, an Esri renderer's JSON for feature services. Whether to accept each is a scope question for its source (CS-557, CS-558).

## How it runs on Jobs and in worker mode

The worker-mode façade's decisions hold ([2026-11-13-worker-facade.md](../superpowers/plans/2026-11-13-worker-facade.md), "Decisions in force"): one API on the main thread, the engine on either thread, and code that runs inside the engine's tick loaded as a worklet-style module by URL. So:

- **A source kind is a module reference,** not a live object: `{ id, module: new URL("./csvSource.js", import.meta.url) }`. The engine imports it on its own thread. First-party kinds are exported this way by their entry points (`tiles3d` from the tiles entry, and so on). An application's own kind (CS-820's example) is the same.
- **Options are plain data,** structured-clonable, because in worker mode they cross threads. A source's callbacks to the application are events, delivered on the main thread through the façade, never functions passed in.
- **Three places code runs:**
  - the source's `update`, on the engine's thread, inside the tick, under the tick's phases;
  - its decoders, on the worker pool, through Jobs;
  - its main-thread steps, in the apply phase (`Engine.jobBudgetMs`).
- **Main-thread mode runs the same code in place.** No source may offer a synchronous read that worker mode can't, which the façade's API tests enforce in both modes.

## How ion and other hosts supply content

**An asset reference goes in, and a resolved asset comes out.** This is the interface [ion-as-a-module.md](ion-as-a-module.md) asked for ("where it lives, how to authenticate, what credit it needs and what kind of content it is"), and this note proposes it as CS-269's shape (decision 6):

```ts
type AssetRef =
  | { url: string | URL; kind?: string; options?: PlainData }
  | { ion: number; server?: string }
  | { resolver: string; id: string; options?: PlainData };

interface AssetResolver {
  readonly id: string; // "url", "ion", "itwin", or a host's own
  accepts(ref: AssetRef): boolean;
  resolve(
    ref: AssetRef,
    init: { signal?: AbortSignal },
  ): Promise<ResolvedAsset>;
}

interface ResolvedAsset {
  readonly kind: string; // a SourceKind's id
  readonly url: URL;
  readonly credentials?: CredentialProvider; // CS-809: renewable, refreshed on a 401
  readonly credits: CreditList;
  readonly version?: string; // for invalidation, and for edits' optimistic concurrency
  readonly options?: PlainData; // kind-specific, such as Bing's imagery style
}
```

- **Ion is a resolver and a credential provider, not a source.** It maps ion's asset types to kinds (3D Tiles, terrain, imagery, glTF, CZML, KML, GeoJSON), renews the asset token through CS-809, and brings ion's credits. Its Bing lookup and the Moon's loading move with it into `cesium/ion`, and core imports none of it (CS-269).
- **iTwin is a second resolver,** which checks that the interface isn't shaped around ion.
- **A host supplies content its own way** with a resolver of its own: its asset service, signed URLs from its back end, or a local bundle, with its own `FetchProvider` underneath.
- **The loading call is one entry for every source:** `engine.open(ref)` resolves, picks the kind, opens the source and returns the content, and `world.add(content, options)` places it. `loadTileset(engine, url)` stays as the tiles entry's shorthand.
- **How the Viewer gets its default content from any of these,** and how a provider registers and proves its resolver, and how local disk loads, are in [content-profiles.md](content-profiles.md) (CS-1517): a content profile is references plus resolvers, ion is one profile, and `@cesium/ui` keeps one `Viewer`.

**Catalogs (CS-818) need nothing more.** A catalog is a query seam, beside this one: a query goes in, asset references come out, with extents, times and credits. Each reference then goes through `engine.open` like any other. A STAC item's signed URL renews through the resolved asset's credentials.

**An outside tiling engine (CS-806) is a source kind.** Cesium Native in WebAssembly would be one `ContentSource` whose `update` runs its own tree, selection, cache and ion client in a worker. The seam admits it because of four choices made above:

- the source owns selection, so its tree never has to be the kit's;
- the budget is a protocol of wants and grants, not a callback into the kit;
- its requests go through `host.fetch`, so credentials and proxies still apply;
- its output goes through sinks as plain data, so picks, heights, clamping, credits and the shared budget stay the core's.

CS-806 checks this against a build, and any change it needs comes back as a proposal before beta.1.

## Push updates

A source that `pushes` calls `host.changed(change)`. The engine wakes, and the change is applied in the apply phase under its budget. Nothing polls.

```ts
type SourceChange =
  /** Tiled content changed upstream: drop these keys or this region, and select again. */
  | {
      kind: "invalidate";
      keys?: readonly ContentKey[];
      region?: SourceExtent;
      version?: string;
    }
  /** Features others changed: CS-831's change feed in. */
  | { kind: "features"; changes: ChangeSet }
  /** Time-stamped samples: positions, poses or readings for IDs already known. */
  | { kind: "samples"; samples: SampleBatch };
```

- **The source owns its transport:** a WebSocket, server-sent events, MQTT over WebSocket, WebTransport, or a host's channel. It opens it through `host.fetch`, so proxies, headers and credentials apply. CS-809's provider covers `fetch` only today, so it needs a `connect` for streams. That is a question below, not a change here.
- **Samples carry their times.** In real time they apply when they arrive. In stepped mode (CS-816) they're buffered and applied at the stepped time, so a replayed feed gives the same results each run. A live feed's `settles` is false, so "settled" doesn't wait for it.
- **A `features` push changes resident content only (CS-1085 A).** The engine patches the rows that are loaded and holds nothing for the rest, so a source serves content at or past what it pushed: a feature that loads later, or a tile requested before a push and arriving after it, comes with the change. "As built" below has the details.
- **Invalidation is how a tiled source follows edits upstream:** a re-tiled region, a new version of a feature service, or a 3D Tiles source edited and tiled again (CS-831).
- **Moving objects share the core's budget.** Their rows go into `PointSink`, `FeatureSink` or `DrawSink`, which count against the same pools as tiles (CS-821's example shows it).

## Render passes that modules register

Today only post stages can be added from outside, after the scene is drawn. Gaussian splats, and other content the renderer doesn't know, have to draw inside the scene: depth-tested against tiles, sorted with the translucent pass, picked, shadowed or not. So a module may bring a renderer half, a `RenderFeature`.

```ts
/** The renderer half of a module, one per renderer ("webgpu" first; "webgl2" later or never). */
interface RenderFeature {
  readonly id: string; // the custom sink it reads
  readonly renderer: "webgpu" | "webgl2";
  create(ctx: RenderFeatureContext): RenderFeatureInstance;
}

interface RenderFeatureInstance {
  /** Its rows changed: mirror them to its GPU tables, as `WorldMirror.sync` does. */
  sync(rows: CustomRows): void;
  /** Its passes, in named slots, each declaring what it reads and writes. */
  register(graph: PassRegistrar, view: ViewInfo): void;
  destroy(): void;
}
```

- **Slots, not free order.** `opaque` (after the surface pass, writes depth and IDs), `translucent` (sorted with the translucent pass, reads depth), `ground` (onto receivers, as imagery and decals do), `overlay`, and the post slots that exist (`scene`, `exposed`, `display`). It grows `GraphStage`'s model into the scene passes, and keeps the rule that pass order is fixed in one place.
- **It says what it does for queries:** writes the ID target or is unpickable; gives a ray adapter or is skipped by rays; casts shadows or doesn't. Silent defaults would make picks lie.
- **The GPU rules hold for it:** shaders in Slang, loops bounded by constants, buffer indices clamped. The renderer half lives in the renderer tier and loads with the renderer, so a source's content half stays free of GPU types.
- **Its context reaches the GPU only through the seams** (the owner's answer A to CS-968; built by CS-972). `RenderFeatureContext` (`packages/core/src/render/features/context.ts`) gives meshes and draws, material records and rays, through the world's draw path and the query interface. No WebGPU object, and nothing that holds one, is reachable from it. A feature touches only what it made, its custom shader may not name the engine's tables, and the engine revokes the context with the feature. CS-848's passes and rows join it as opaque handles, under the same tests (`docs/design/webgpu-seams-audit.md`, section 10).
- **First users are first-party:** globe imagery compositing (which moves `WebGpuImageryCompositor` into the frame graph and retires `GlobeImagery`'s and `SlicePool`'s boundary exceptions), Gaussian splats, and the point pipeline (today's `addFrameCompute` steps and point-symbol splats). Whether outside modules can register one, and when, is a decision below.

**As built (CS-848, 2026-11-29, with row 2 of [lifetime-and-boundary.md](lifetime-and-boundary.md)).** The code is in `packages/core/src/render/features/`. It's public from alpha.1 and experimental until the API review (CS-102).

- `registerRenderFeature(engine, world, feature)` registers on a live world of that engine, on a WebGPU device, and refuses a feature that leaves out any of `ids`, `rays` or `shadows`. The world contains its features: they end with it, newest first, or with their own `dispose()`.
- A public feature draws with produced or validated WGSL and the engine's built-in kinds, never user Slang the engine compiled in the page (CS-1400, CS-1458). The refusal is a provenance fence: it tags the shader `CustomShader.fromSlang` returns, not its WGSL, so a page that rewraps the compiled text gets past it. The shader seam still validates what a feature draws with, so it is no trust hole. CS-1459's design settles whether the engine refuses the text itself. Engine-internal features keep native Slang. The `ground` slot, when it opens, takes the built-in kinds only (CS-654's Q1).
- The context holds draws to the declarations. A feature that doesn't write IDs as surfaces do and cast shadows draws only triangles with materials that are blended only, which the pick and shadow passes never draw. It draws no lines: lines can't blend, and the opaque pass draws them whatever their material. Every cast leaves out the draws of a feature that declares `rays: "skipped"`.
- What a feature hands the engine is plain data, copied and checked once. A scene pass lists the feature's own draws, checked against its slot; the engine draws them by their materials. A post pass gives stage options, and the engine builds the `PostStage` itself, with no `perView`, depth or ID reads, or unbounded loops.
- `buildViewFrame` places every slot. `ground` and `overlay` refuse passes by name until the engine has their passes. The overlay slot runs after tone mapping (the owner's answer to CS-258).
- Splat picks follow CS-832's rule (`splatPick`, `pickRenderFeatures`). Splats at or behind the nearest opaque surface (`nearerThan`) are left out.
- Rows are routed by the custom sink's ID: once a render, a feature is handed what its sink holds in every content placed in its world, when that changed.
- The registrar's `add` and the stage handle's `setUniform` and `setEnabled` are the trust boundary's inlets (CS-1512, `packages/core/src/render/features/inlets.ts`): a pass is read once by its schema, tagged by its slot, then checked on the copy; a scene pass's draws are kept by reference, by the brand of a draw a feature's context made. Each outcome is an annotation on its schema: a byte budget per call, a throw on refusal, and a throw after its container ends (the `register` call for the registrar, the feature's registration for a stage handle). [trust-boundary.md](trust-boundary.md)'s inlet table lists them.
- Still to come: casts don't call a ray adapter yet, and the `ground` and `overlay` passes.

## Room for editing (CS-831)

CS-831 designs the write path. This seam leaves room for it with three things that are in alpha.1, and nothing more:

- **The capability declaration:** `SourceCapabilities.write`, with `update`, `insert`, `delete`, `versioned`, `transactions` and `live` flags. Every source in alpha.1 declares `READ_ONLY`.
- **The override contract:** sources key everything they write by their own keys, from which the engine makes feature IDs (above), and the engine keeps an edit layer between the sinks and the renderer. The layer hides, replaces and inserts features by the source's key, each edit a record that holds its key and its feature ID, and re-applies its overrides when a tile reloads. Sources never see overrides. So the contract a source must keep is narrow: the same ID for the same feature across reloads and levels, or a declared mapping where an ID changes by level.
- **The change-set type,** plain and serializable, so it can be undone, redone, replayed and sent:

```ts
interface ChangeSet {
  readonly id: string;
  readonly source: string; // the content's ID
  readonly base?: string; // the version it was made against
  readonly ops: readonly ChangeOp[];
  readonly meta?: { author?: string; time?: string };
}
// As built (CS-847, CS-952 A): each op names its feature by the source's
// own key, with the engine's feature ID beside it; CS-861 extended the rest.
type ChangeOp =
  | { op: "insert"; key: string; id?: FeatureId; feature: FeatureData }
  | { op: "update"; key: string; id?: FeatureId; patch: FeaturePatch /* … */ }
  | { op: "delete"; key: string; id?: FeatureId; before?: FeatureData /* … */ };

interface SourceWriter {
  commit(
    changes: ChangeSet,
    init: { signal?: AbortSignal },
  ): Promise<CommitResult>;
}
type CommitResult =
  | { ok: true; version: string; keys?: Record<string, string> } // provisional key to the source's
  | {
      ok: false;
      conflicts: readonly {
        key: string;
        id?: FeatureId;
        mine: ChangeOp;
        theirs?: FeatureData;
        base?: FeatureData;
      }[];
    };
```

The change feed in is the `features` push above. What each writer does (OGC API Features Part 4, WFS-T, iTwin changesets, USD layers, re-tiling) is CS-831's.

## How each source fits

What each needs that 3D Tiles doesn't. All of them use the fetch provider, Jobs, the shared budget, stable IDs and sinks.

| Source        | Selection | Writes                   | Needs beyond 3D Tiles                                                                                                           |
| ------------- | --------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| 3D Tiles      | `tree`    | meshes, points, custom   | The reference case. Implicit tiling, multiple contents and the 1.1 metadata (CS-272); splats as custom rows                     |
| Terrain       | `tree`    | meshes, surface          | Height queries, skirts, upsampling, geomorphs, receivers for imagery, the body's occluder, a tiling scheme with no tileset JSON |
| Imagery       | `derived` | raster                   | No geometry; chosen by receivers; tiling schemes and box requests (CS-810); per-tile credits; layer order and blending          |
| glTF files    | `whole`   | meshes                   | No tree; animations and node transforms as items (CS-454); external references and deferred parts                               |
| MVT           | `tree`    | features                 | Features, not meshes; overzoom; labels placed across tiles; draping; a style front end                                          |
| Esri services | varies    | raster, meshes, features | Several kinds: map and tile services, elevation, feature services (paged queries, edits), I3S scene layers                      |
| USD           | `whole`   | meshes, custom           | Composition (layers, references, payloads, variants); time samples; its materials; point instancers; a USD runtime              |
| PostGIS       | `tree`    | features                 | Never direct from a browser: a server the app names (CS-663); queries by view and level                                         |
| Live feeds    | `push`    | points, features, meshes | No requests by view; time-stamped samples; never settles                                                                        |

**3D Tiles.** The reference source, and the one the kit is built from. It moves behind the seam as a kind (`3d-tiles`) in `cesium/tiles`, with `FeatureStyle` and its parsers. `Engine.loadTileset`, `addTileset` and `addTerrain` move out of `Engine` (`src/scene/Engine.ts:1054-1180`), and `Globe` stops extending `Tileset3D` (CS-554).

**The globe's terrain.** A `tree` source of its own kind, quantized mesh first, built on the kit but not on `Tileset3D`. Today's `TileSource` (`streaming/tilesetTypes.ts:23-61`) is the start: its optional members are what terrain needs beyond a tree, and they become the source's `queries` and its kind's options. It needs what 3D Tiles doesn't:

- a tiling scheme with an implicit tree and an availability tree (`layer.json`), not a tileset JSON;
- height queries in `queries`, answering where no tile is loaded, which clamping and the camera's collision use;
- skirts, upsampling when a child is missing, geomorphs and refits on Jobs;
- the body's occluder, which other sources' selection reads (`DrawSink.occluders`);
- being a receiver: imagery's tiles are chosen against its tiles.

CS-810's terrain-provider contract (quantized mesh, OGC API Coverages) is the decode side of this kind.

**The globe's imagery.** A `derived` source: the receivers' tiles choose its tiles, not the views. It writes images with footprints into `RasterSink`, and the engine composites them on receivers through a first-party render feature. That's where `GlobeImagery` and `SlicePool` go, and it retires their GPU exceptions in the content tier. CS-810's provider contract (`fetchTile`, OGC tile matrix sets, box requests, renewable credentials, per-tile credits) is how an imagery source fetches. Several layers, their order, opacity and blending are the globe's, not the source's.

**glTF files.** A `whole` source that decodes one file on Jobs (the same parser 3D Tiles content uses, shared by both modules) and writes meshes. Built (CS-556): the engine's own `gltf` kind, registered by a reserved module URL that maps to a module in the bundle, as its decoder's (`gltf:file`) does in the content worker, so it moves to `@cesium/loader-gltf` with CS-977 without changing its shape. A source can't upload a model itself, since materials and textures are the world's, so it hands the decoded asset to the model sink (`ContentSinks.models`); the engine uploads it once and writes its transforms and draws through the content's own draw sink, so they take the content's feature and instance IDs (keyed by the primitive's own identity set), its items and its edits like any draw. The sink is engine-only: only a kind registered by a reserved URL gets a working one, an inlet of the trust boundary that copies the batch's key, matrix and options in; it takes only an asset that kind's own decode job made, by reference as the boundary's brand; and the engine settles the upload's measured bytes. A decoder learns what KTX2 transcodes to from `SourceHost.textureTarget`. It needs what tiles don't:

- animations and node transforms, which CS-454 may make items of their own;
- KHR extensions beyond tiles' use (CS-273);
- glTF 2.1's external references, which make a file a small tree: referenced files load by view like tiles, and once each.

**MVT.** A `tree` source over a web Mercator scheme that writes features, not meshes, into `FeatureSink`, for the vector pipeline (CS-261) to draw. Beyond tiles it needs:

- overzoom past the server's last level;
- labels placed across tile edges, so collision has state across tiles;
- draping and clamping onto terrain and tilesets;
- a style front end (a MapLibre style's layers) compiled to the styling language.

**Esri services.** Not one source but four kinds, in this order (a call made here, under CS-558):

1. map and tile services, as imagery providers through CS-810's contract;
2. feature services, as features with paged, quantized queries by extent, and later edits through `applyEdits` (CS-831);
3. I3S scene layers, a `tree` source on the kit: node pages, geometry buffers, Draco and separate attribute buffers;
4. elevation services, as a terrain kind, which needs a LERC decoder (CS-811).

**USD.** A `whole` source whose payloads load by view, like tiles. It needs a USD runtime to compose a stage (layers, references, payloads, variants, time samples), which no part of the engine has. Its materials (`UsdPreviewSurface`, MaterialX) go through the material system, point instancers through instancing, and `SemanticsLabelsAPI` labels through CS-815. Which runtime is a decision below: it is a new dependency or a large build.

**Also through the seam:** PostGIS (CS-663) as features by view through a server the app names, live feeds as `push` sources, point clouds and splats as 3D Tiles content or files, and 1.x's formats (CZML, KML, GPX, GeoJSON) as `whole` sources (CS-668).

## Sources and scene items

**A source is content; an item is content placed in a world.** `engine.open(ref)` returns the content, and `world.add(content, options)` returns a `SceneItem`, as tilesets do today. One content can have several items, with one selection over all of their views and one cache. This keeps today's small version of scene items, and every kind of source gets it.

**The globe as an item.** The globe becomes content composed of sources, not a tileset:

- one terrain source (or none: a smooth ellipsoid);
- an ordered list of imagery layers, each a raster source with its opacity and blending;
- added per body at its anchor: `world.add(globe, { anchor: earth })`.

The Viewer builds Earth's from ion's defaults. The same layers could later drape on other receivers under the surface-projection design. How close this comes to USD's references and payloads is CS-454's brainstorm, which the owner set for before the API review together with this note. So it is raised below rather than settled.

**As built (CS-847).** The core holds these rules, which the sections above leave open:

- **Two IDs from a name, declared or a session's (CS-957 A, CS-1087 A, CS-1101 A, CS-1149 A, CS-1150 A).** A content's identity is its **name**, a value (`ContentName`) the engine makes in one module, and the value says which kind it is:
  - **Declared** by its host (`OpenOptions.name`) or its resolver (`ResolvedAsset.name`): a dataset's ID, a service and its layer. A declared name is 1 to 128 characters from ASCII letters, digits and `. _ ~ : + -`, its parts joined with `:` (`ion:96188:v3`, `service:layer`), and doesn't take the `session:` prefix. It has no `/` and no `@` at all (CS-1150 A): one character class, with no judgment of what looks like a host. The engine adds nothing to a name, and no URL, authority with a path, or path of several parts fits the grammar; `open` refuses anything else, naming no value. Two opens with one declared name share feature IDs, on purpose. A declared name is the only way to the same feature IDs across opens, worlds, runs and peers, so CS-1031 A's "the same across opens, worlds and runs" holds for declared names.
  - **A session name** when none is declared (CS-1149 A): `session:` and 32 hexadecimal digits from 16 random bytes, minted at `open`. Nothing from the kind, the URL or the options enters it, so no rule decides which assets are "the same", no digest of a locator exists to reverse, and no two opens share one. Data URIs and blob URLs are named the same way. The bytes come from one internal runtime option (`SourceRuntimeOptions.random`, default `crypto.getRandomValues`) that a test seeds; it isn't public. The cost is stated: two opens of one undeclared URL share no feature IDs, and `open` reports once that the content "has no declared name (OpenOptions.name, ResolvedAsset.name): its feature IDs last for this session only; declare a name to keep them". A host that wants two opens to share IDs declares one name for both.

  The name is hashed once at open into a namespace (`FeatureNamespace`, made only in its module and held in `#` fields), and a **feature ID** is the hash of (namespace, the source's key): one name gives one set of feature IDs whatever its URL, two names give two. A new version changes them only when its declarer puts it in the name (CS-1084 A); ion's resolver will, since its keys can be positional. An **instance ID** adds the placement: an item's draws carry CS-815's key with the item's key (`ContentItem.key`; by default the content ID, `OpenOptions.id`, which is by default the name's text, with the ordinal rule), hashed in the same namespace, so it is never a feature ID. Two open contents never share a content ID: a second explicit `id` is refused, and a second without one takes an ordinal (`#2`), reported. A session name is never a second, so only two opens of one declared name meet the ordinal.
- **What leaves the engine, and what its own text holds (CS-1101 A, CS-1147 E, CS-1149 A).** Values the engine hands back carry the name's text: `SourceContent.source`, a change set's `source` and a `StableKey`'s. For a declared name, that is the declarer's own words, returned; for a session name, random bytes. The engine's own text (an error it throws, a report, a budget message) names a content by a label it mints, its kind and an ordinal (`"sample" content 2`), and never by its name, a content key or a row key. A source's own error message, thrown from its `update`, `open` or `destroy`, is relayed after the label as the source's words; what an inlet refuses is the trust boundary's fixed text, an inlet, a schema path and a rule, with no value in it (CS-1188); a thrown value that isn't an `Error` is reported only as that, never as its text, which may be its URL. A seam test reads every message under `src/source/` and names the line of anything else it interpolates. What this supports: **the engine puts nothing from a locator into any name, ID, change set or message.** A test runs one script twice, seeded alike, with every locator inlet different (host, path, query, user information, fragment, options, credential), and every outlet is byte-equal between the runs. A declared name is its declarer's text, so a resolver that cuts a token out of its URL and declares it isn't stopped: the grammar guards careless declarers and is no proof. `SourceContent.asset` is the host's own asset handed back, its URL and credential included. **Undeclared names stay local, by construction (CS-1147 E):** a session name is noise, and a peer's content has another name, so `SourceContent.resolve` refuses a change set across them with the check it already has. Only a declared name means anything outside the session, and nothing has to guard an outlet. The collision text in the world's identity table still prints both keys' text, a name included (outside this seam: CS-815's).
- **Keyed state, three owners.** The source's key is the address and the ID its projection, computed one way. The source owns its base rows with the feed's changes applied in place, counted by the shared budget and freed by the source's own client: the budget is a ledger, not a bound, so nothing the engine holds of a push lives past a resident row (the two-outcome rule, below). The host owns edits, each a record that holds its key (`EditLayer`), and labels by feature (`SourceContent.setLabels`), which the world keeps for it by ID until the host clears them, as it keeps edits: host state, not bounded by what is resident. The world owns instances. `keyOf` answers from a resident row, a draw or an edit record, and from nothing else. The edit layer takes a key or a `FeatureRef`, and a bare ID only while something loaded can supply its key (a pick's instance ID through the world's identity table). Labels by feature are set by key (`SourceContent.setLabels`). A draw joins its content's namespace through the content (`DrawIdentity.namespace`), which only the engine makes, so a host's draw can't take a content's feature or instance IDs. CS-961 puts the feature ID beside the instance ID in picks and the ID image, and makes an instance the pair (item, feature).
- **Hosts save keys, not feature IDs (CS-1088 A),** until the API review answers CS-1081. The `StableKey` "feature" encoding the review (CS-102) reads is (name, key(, row)): `{ kind: "feature", source: name, key, row? }`, an unnamed row by its batch's key and index. Tilesets' own IDs keep CS-815's `canonicalSource` for now, and take the name when tilesets move behind the seam (CS-1089 A, with CS-961 and CS-554). Recorded for that decision: a plain-URL tileset would then get a session name, and so feature IDs for one session only, unless its resolver or its host names it; ion's resolver will. Until then `canonicalSource` keeps a tileset's host and path as text in `StableKey.source`, a path-borne token included.
- **For the API review (CS-102):** a host's draw could once copy a content's instance-ID inputs (`DrawIdentity.source` and `content`, and the item's key) and get that content's instance IDs, and with them its labels. The content-object join closes it: a content draw's instance IDs are hashed in its namespace, which a host can't make, so a host draw with the same strings gets IDs of its own (tested in `test/sourceSeam.test.ts`).
- **Records keyed by outside strings have one way in.** A batch's `properties` and `columns`, a sample's `values` and a patch's `properties` take their keys from a source, a feed or a sample. They are read through one helper, `own(record, name)`, and made from entries, so a key like `__proto__` reaches only its own property; a seam test names the line of any other computed access to such a record under `src/source/`. Labels by taxonomy, in the world's identity table, are kept the same way: a map, and records built from entries, so a taxonomy named `toString` or `__proto__` reads back as written.
- **Change sets name the source's key (CS-952 A).** Every op, `FeatureVersion` and `Conflict` names its feature by `key`, the source's own, with the feature ID `id` beside it, optional: a server or a peer that knows only its own keys writes and reads change sets without it. Applying one resolves by key (`SourceContent.resolve`, which changes nothing) and refuses it whole when its `source` isn't the content's name, or an `id` isn't its key's. A content's own feed needs no `source` check: its change sets can only be its own. `SourceWriter.read` and `SourceQueries.feature` take keys; `CommitResult.keys` maps an insert's provisional key to the source's. The JSON form is version 0.2.0, still experimental at 0.x; its reader reads its own minor version only, so 0.1.0's ID-only ops are refused.
- **The feed is base content, and a push has two outcomes (CS-1085 A, CS-1102 A).** A `features` push changes what is resident, the source's, as samples do: an update, or an insert of a key a resident row holds, patches the rows of its key in place, and a delete removes them from their batches. A patch that doesn't fit a row's columns or geometry (a new property, another type, another shape) invalidates the batches that hold it, and the source loads them again. **The only thing the engine may do with a pushed change it can't apply now is turn it into an invalidation.** Nobody holds a feed's change for a feature that isn't loaded, a peer's insert included: the op is dropped, unreported, since the source's next load brings the committed state. For a peer's insert to show, the source invalidates the content that holds it, in the same push or the next: the source knows its own tiling, and the engine doesn't. A change set that fails its check (malformed, or an ID that isn't its key's) becomes an invalidation of everything, reported. Draws are the source's to change: a feed op on a draw's key leaves it as its source drew it. The rule a source keeps, in the seam's contract: **what a source writes is at or past the last change it pushed.** A tile it requested before a push and receives after it, it brings up to the push before writing, or requests again; the source knows its own requests and versions, and the engine doesn't.
- **The trust model (CS-1187 A).** A source is trusted code: a host registers it, and it runs in the engine's thread. The seam guarantees snapshot semantics (what an inlet takes is copied in during the call and never read again), bounded work per push (a forged length is refused before anything is allocated by it) and engine-made text (no value from a source in an error, a report or a log, but a source's own `Error` from its `update`, `open` or `destroy`). Isolating a hostile source is the host's job. Every function `SourceHost` hands a source is an inlet of the trust boundary ([trust-boundary.md](trust-boundary.md)), but `sinks.draws` and `fetch`, other seams' own (CS-1189); a sink copies a batch at `put`, and `attach` copies a source's capabilities once.
- **One way in for a push (`admit`).** `SourceHost.changed` checks a push once, in one function, with three outcomes: a checked change, of a type only `admit` makes, built from what it checked, so a source changing its own object afterward changes nothing queued; an invalidation of everything, reported, for a known kind malformed in any way (a field of the wrong type or one it doesn't know, arrays that don't agree in length); and nothing, for a kind it doesn't know, since the union is open (CS-831's S5). A push is read through the trust boundary (CS-1188, [trust-boundary.md](trust-boundary.md)) by its schema in `src/source/inlets.ts`: once, into a copy the engine owns, with each length bounded before anything is read by it. A getter, a symbol or a non-enumerable field is refused without being read, and so is a push whose `kind` can't be read. Samples' arrays are copied with the intrinsic `set`, and their positions and values are finite; an invalidation's `version` is at most 256 characters and its keys at most 10 000; a change set's op count is checked before any op is read. The queue holds checked changes only, the apply phase takes nothing else, and the queue's bound reads its ops from the checked value. A change set is checked whole at the push and resolved against its content when it applies. While no item shows a content, what waits for its source's next update folds into one invalidation of everything, so it stays bounded.
- **Sources see the scene clock (CS-960 A).** `SourceClock` and `SourceTick.clock` carry the scene time of the content's world (`SceneClock`, the clock picks and camera records read), with its epoch (1970-01-01T00:00:00Z) and time scale (UTC) named, and wall time (`Engine.time`) as a separate field, `wallSeconds`. Every other time in the seam is scene time. A source's camera record is stamped with scene time, as a pick's is. Nothing is stepped until CS-816; on stepped clocks, samples wait for their own world's scene time. In real time a live feed's samples apply when they arrive, whatever their times: one stamped ahead of the scene time shows early, and one behind it shows late. Holding samples until the scene time reaches them comes with CS-816's stepped clock, where a replay needs it.
- **Decoder job types are namespaced** (`<namespace>:<name>`, as "csv:rows") and never one of the content worker's own ("gltf", "terrain", "image"...): `WorkerPool.loadDecoder` refuses them, so a kind can't take over another's jobs. A canceled decode replies at once, so a decoder that never resolves frees its worker's slot; a failed decoder load is tried again by the next job.
- **The byte budget is shared, so prefetch yields everywhere.** While a `now` or `refine` want waits for bytes, no prefetch is granted on any origin; while one waits for a slot, no prefetch is granted on its origin. A grant a source's update threw before acting on goes back, and a settle with a size that isn't a finite number from 0 is reported and counted at what its want asked.
- **Destroyed means closed.** Destroying content cancels its source's jobs, and its sinks' `put`, `ContentSinks.custom` and `jobs.submit` throw from then on, and a row sink's `remove`, the budget's `want`, `settle` and `release`, and its pushes are dropped (a draw sink's releases still pass, so a source's `destroy` can free what it made). `World.add` refuses a destroyed world, and `Engine.removeWorld` destroys the content placed in it.
- **Pushes are bounded.** Queued changes apply under the apply phase's budget. The queue's bounds count ops (a change set counts its ops, an invalidation its keys) and the bytes the boundary charged. Past 10 000 ops or 256 MiB queued between ticks, a source's whole queue, change sets included, collapses into one invalidation of everything, reported, and what it pushes until that applies is covered by it; its reload brings committed state, so nothing is lost. At most 16 MiB of samples, as charged, wait for their times, every source together, and a sample with no finite time is dropped; a push of samples whose arrays don't agree is malformed, and becomes an invalidation of everything, as any malformed push does. Samples are outside the two-outcome rule: one dropped at that bound is a stated loss, since a reload doesn't bring it back, and for a stream of positions the next sample heals it.

## Entry points and the bundle

- **Core keeps the seam:** its types, the kind registry, `SourceHost`, the budget arbiter, the request scheduler, the sinks, the edit layer and the queries.
- **Each family of sources is an entry point,** imported only by the applications that use it: tiles (3D Tiles and the tile-tree kit), the globe (terrain kinds, imagery providers, the globe's content), glTF files, MVT, Esri, USD and ion. A module imports another only by the package's name, as the widgets do today, and the import-boundary test enforces it.
- **The measure:** CS-553's baseline ([streaming-cost-baseline.md](streaming-cost-baseline.md)), what an application with no tilesets pulls in from streaming today, is checked again after CS-554 and CS-555. The entry points' final names wait on the package names, which are chosen before alpha.1.

## Settled here

- **One interface, coarse:** the source owns selection, and the engine owns the budget. The tuned TypeScript streaming is a kit `tree` sources share, not the interface.
- **Four ways of selecting** (`tree`, `whole`, `derived`, `push`), declared in capabilities.
- **Output only through data-only sinks,** with stable IDs and credits on everything. Queries run on what the engine holds.
- **Decoders are job types a module registers by URL,** and a source kind is a module reference, so every source runs in worker mode unchanged (from the façade's decisions in force).
- **Push is `host.changed`:** invalidation, feature changes and time-stamped samples. The engine never polls. A source may check its own server's version on an interval it declares (`SourceCapabilities.polls`) and turn what it learns into pushes (CS-863, which changed this note's first "no source polls").
- **The room for CS-831:** the capability declaration, the override contract and the change-set type, in alpha.1. Sources declare `READ_ONLY` until CS-831 adds writers.
- **Esri's order:** map and tile services, feature services, I3S, elevation.

## Decisions for the owner

Each is sent back for the main session to file, with options and a recommendation.

1. **Do renderer passes register?**
   - A. Yes, inside the engine first: `RenderFeature` in named slots, used by first-party modules (globe imagery, splats, points) from alpha.1. Outside modules get it in the experimental tier after the API review. _Recommended:_ it is what splats need, it retires two boundary exceptions, and it keeps the public contract out of alpha.1's freeze until it has three users.
   - B. Public from alpha.1.
   - C. No registration: each new primitive is built into the renderer.
2. **The globe as an item (CS-454):**
   - A. The globe is content composed of one terrain source and ordered imagery layers, placed per body as an item. `Globe` stops extending `Tileset3D`. _Recommended._
   - B. The globe stays a special engine object that holds sources, not an item.
   - C. Settle it only in CS-454's brainstorm, and keep `Globe` as it is until then. It would hold CS-554 and CS-555.
3. **A USD runtime for CS-559:**
   - A. A spike first: OpenUSD built to WebAssembly (its size, start time, threads) against a TypeScript reader of a subset (USDZ with USDC and USDA, no plugins). Decide from the spike. _Recommended._
   - B. OpenUSD in WebAssembly.
   - C. A subset reader in TypeScript only.
   - D. No runtime in the engine: USD reaches it through the B-rep tiler as 3D Tiles (CS-305).
4. **Push transport:** CS-809's provider covers `fetch` only. A push source needs streams (WebSocket, server-sent events) under the same proxies and credentials.
   - A. Add `connect` for streams to CS-809's provider, in a follow-up item after CS-809 merges. _Recommended._
   - B. Widen CS-809's scope now, while it's running.
   - C. Push sources open their own connections, outside the provider.
5. **Entry points and their names:** one entry per family of sources (tiles, globe, glTF, MVT, Esri, USD, ion), named when the package names are chosen. _Recommended,_ with the names left to the packaging call.

6. **Ion's interface (CS-269):** hosts and other services implement it, so it is a public commitment.
   - A. An `AssetResolver` (a reference in; kind, location, renewable credentials, credits and version out) and a credential provider, as in "How ion and other hosts supply content". Ion is one resolver, not a source. Public names through CS-102. _Recommended:_ it is the interface [ion-as-a-module.md](ion-as-a-module.md) already described, and `resolveIonAsset` already returns most of it.
   - B. Ion as a content source of its own, wrapping each kind it serves.

## Risks

- **The budget's protocol is new.** Today each tileset sorts its own requests and takes slots first come, first served. Wants and grants across sources is the design in [tile-selection-and-memory.md](tile-selection-and-memory.md), not built. CS-554 must show it doesn't slow today's streaming, measured in Dyno against the previous commit.
- **`Globe extends Tileset3D`** carries order-dependent construction and many branches on the source ([layers-engine-renderer-backend.md](layers-engine-renderer-backend.md), "What the file split had to watch"). Moving it is the riskiest step, so CS-555 runs the globe's parity suites before and after.
- **A module reference by URL** depends on bundlers resolving `new URL(…, import.meta.url)`. Vite and webpack 5 do. Others need checking before beta.1.
