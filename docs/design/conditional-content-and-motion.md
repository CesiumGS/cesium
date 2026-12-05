# Conditional content and one motion model (design note, 2026-12-05)

**What this holds:** The design CS-648 asks for, under the project CS-647. It reads the 3D Tiles 2.0 work on time-dynamic and conditional content (section 3) and records it in `handbook/src/sources.ts`. It designs conditions, time intervals first and then more dimensions and rules, for features, tiles, imagery and voxels (section 4). It designs one motion model shared by the animation core (CS-211), glTF animation (CS-278, CS-1563), articulations (CS-651), trajectories and camera paths (section 5), with the public interpolation module that serves them (CS-650, section 6). Section 7 says how conditions and motion meet. The calls this note makes are in section 8, the decisions for the owner in section 9, and the build items in section 10. **The note settles none of the decisions, and nothing here is built.**

**Read first:** "At a glance" (section 1), the conditions model (4.1), the motion model's layers (5.1), and the decisions (section 9).

**What it read.** This branch at `d099a2b02b` (main at `8b91d92daa` as dispatched, 2026-12-05) for code, design notes and items. CS-1563's replay `hitld/CS-1563-merge-check` at `b5f6411bd7`, not merged when read (its merge is the owner's decision CS-1889), for `ModelAnimation` and `ModelPart`. A claim about this repository is marked _checked_ (read on that commit, in the file named) or _unverified_. Outside facts carry a source number (section 11) with the date read. No Dyno run was made: no cost here turns on a figure this note could measure before the pieces exist, so each cost is cited or "can't tell". Type sketches fix ideas; they aren't an API.

**Marks on each part:**

- _Exists_: built on this commit, _checked_.
- _Decided_: the owner answered, and the item says which.
- _Design_: this note's proposal, cheap to change before anything is built on it.
- _Open_: a decision for the owner, in section 9.

**Words.** As AGENTS.md has them: a _reference frame_ is a coordinate system with a placement; a _tick_ is one pass of the engine loop. _Scene time_ is the time a world's clock shows (`SceneClock.seconds`, UTC seconds since 1970, _checked_ in `packages/core/src/core/sceneClock.ts`). A _condition_ is a test of where content exists in a space of named dimensions, time among them; _conditional content_ is content chosen by one. 3D Tiles' declarative styling already uses the word "conditions" for an ordered list of expressions and values (S8); this note's conditions are a different thing, and code names should keep them apart (call 8.1). _Motion_ is any value that changes with time and is written to something the engine draws: a node's transform, a part's property, a camera's pose, a style's input.

**Its inputs:**

- CS-648's done-when, CS-647's summary, and the owner's release plan (`docs/decisions/2026-11-17-release-plan-and-parity.md`, "Time and motion"): "3D Tiles 2.0's time-dynamic tiles are really conditional content, which may be multidimensional or rule-based", fitted "with the animation core and with motion across the engine (the animation core, glTF animation, the transform graph, time-bound values, trajectories, articulations), as one consistent whole."
- CS-649 (done): `Interval` and `IntervalSet` in `@cesium/time`, "the one-dimensional case of the conditional-content design." CS-1287 (planned) holds its loose ends.
- CS-552's content-source seam (`docs/design/content-source-seam.md`): `SourceHost.clock` is the content's world's scene time (CS-960 A), samples arrive by push, and four ways of selecting.
- CS-1788 C (2026-12-05): "every time-bound value, availability included, in the runtime's side channel, evaluated at the scene time for every viewer". CS-1804 builds the side channel and its evaluator in cesium-runtime, with CZML's interpolation and extrapolation.
- CS-1649's design (`docs/design/tile-pipeline-in-cesium-runtime.md`): tile selection moves into cesium-runtime (milestone CS-1651); its `SelectContext` carries `time: SceneTime`, and visibility tests "availability at the scene time" from the side channel (its section 4.1).
- CS-1554 A (`docs/design/scene-model.md`): content belongs to one world, and "a source sees one world's scene clock". Two worlds share decodes through the decode cache (CS-1558).
- CS-1821 A: "one crate, viewers checked": the runtime holds one math crate, and each viewer keeps its own per-call math, checked against the runtime by a vector record.
- The animation core's plan (`docs/superpowers/plans/2026-11-08-frames-5d-controllers-and-animation.md`, Tasks 1 to 3; CS-211): `Sampler`, `Animation`, `Timeline` and `Timeline.bind`, not built.
- CS-1206 (done): the viewer inputs a style reads, scene time among them (`packages/core/src/styling/viewerInputs.ts`, cited by `docs/design/styling-pipeline.md`).
- `docs/design/transform-graph.md` (affine edges are cheap to recompute each tick from time or any other input; parameters are explicit inputs), `docs/design/real-time-tracks.md` (interpolation between feed samples on the GPU), `docs/design/time-and-its-controls.md` (data time on the time strip), `docs/design/outside-sources-in-cesium-runtime.md` section 5 (CZML and KML time), `docs/design/infrastructure-and-geoscience-capabilities.md` (capability 4, volumes; capability 5, overrides changing over time).

## 1. At a glance

| Part | This note's answer | Mark | Section |
| --- | --- | --- | --- |
| What 3D Tiles 2.0 says about time | A draft, not a standard: conditional content is `EXT_node_visibility_conditions`, discrete keys per dimension tested by the application; time has no type | Read 2026-12-05 | 3 |
| One condition model | Named dimensions (time, ordered numbers, categories); a world's inputs give one value per dimension; content's availability is a set in that space; `IntervalSet` is the one-dimensional case | Design | 4.1 |
| Rules | A condition may be an expression over the inputs, in the styling language's expression grammar; boxes come first, rules after | Design; how far rules go is Open | 4.2, 9.1 |
| Where conditions are evaluated | Per world, once a tick, where selection runs: in cesium-runtime's session for tiled sources, in the source for others; conditions on parts inside loaded content in the viewer, as writes | Design (follows CS-1554 A, CS-1788 C, CS-1649) | 4.3 |
| Tiles | A tile's own availability gates it and its subtree before refinement (2.0's form); a chosen tile's contents may carry availability too (1.1's form); the last content is held until the next is resident, and contents are prefetched ahead of a playing clock | Design; the default at a change is Open | 4.4, 9.2 |
| Features | Availability from the side channel, read by the style's `show` and by overrides | Design | 4.5 |
| Imagery | A layer whose tiles are keyed by a dimension's value (WMTS and WMS `TIME`); the compositor keeps the last slices until the next arrive | Design | 4.6 |
| Voxels | Time steps as conditional contents of a voxel tile, or a file's time axis; switch first, blend two steps later | Design | 4.7 |
| Scene items | An item may carry availability; outside it the item doesn't draw | Design | 4.8 |
| One motion model | Four layers: interpolation, tracks, time bases (players), bindings; one evaluation pass a tick | Design | 5.1 |
| Who evaluates | Data-borne time values (CZML, KML, feeds' samples) in the runtime's side channel; per-tick motion in each viewer; agreement by a vector record | Design (follows CS-1788 C, CS-1821 A) | 5.4 |
| What composes on a node | The file's rest pose, then animation, then articulation stages (this note's reading of the spec; 1.x differs), then a host's override | Design | 5.5 |
| Interpolation | One module: step, linear, glTF cubic spline, Hermite, Lagrange, centripetal Catmull-Rom, slerp; extrapolation none, hold, extrapolate | Design; its entry point is Open | 6, 9.3 |
| Where conditions and motion meet | Availability is a condition on time; interval values are step tracks over an `IntervalSet`; one scene time feeds both | Design | 7 |

## 2. What exists today

All _checked_ on `d099a2b02b` unless marked.

- **Time.** `@cesium/time` exports `Instant` (one float64 of TT), `Clock` (time, rate, paused, playing or live), `Interval` and `IntervalSet` (`packages/time/src/index.ts`). An `IntervalSet<T>` holds data per interval, looks up an instant by binary search, and unions and intersects exactly in `Instant`'s time scales (CS-1354's record). `@cesium/core` has `SceneClock` (`core/sceneClock.ts`): `seconds`, `rate`, `paused`, `change` (`"steady"`, `"jump"`, `"reverse"`) and `watch`. Sources see it as `SourceClock` (CS-960 A).
- **Trajectories.** `@cesium/frames`' `Trajectory` (`trajectory/Trajectory.ts`) holds pieces of states with Lagrange or Hermite interpolation over a window (`trajectory/interpolate.ts`: `InterpolationMethod = "lagrange" | "hermite"`, `windowStart`, `interpolateState`), read from SPK and CCSDS OEM files. A trajectory is a reference frame: the frame tree evaluates it at the instant it's asked for (`frameTransform`). `piecewiseFrame` (`piecewise.ts`) switches a reference frame's definition at given instants, with a continuity check unless a change is declared a jump. That is a condition on time over reference frames, built already.
- **glTF animation.** On `main`, placing a model flattens its nodes into one transform per node, and no animation plays (`docs/design/scene-model.md`, "Where today's code stands"). CS-1563's branch adds `readAnimations` (`io/gltfAnimation.ts`: channels on translation, rotation and scale, with `LINEAR`, `STEP` and `CUBICSPLINE`; morph weights and `KHR_animation_pointer` skipped with a warning) and `ModelAnimation` (`scene/modelParts.ts`): a controller per animation on its world's scene clock, with `rate`, `loop`, `time`, `play`, `pause` and `stop`. Its time is the scene time's, scaled by `rate`, so "scrubbing the clock" scrubs it. `ModelPart.localMatrix` is "an override, an animation's pose, or the file's", in that order. That branch waits on CS-1889.
- **The animation core.** Not built. The plan (CS-211) has `Sampler` (glTF's three interpolations, held at the ends: its call 8), `Animation` (wall clock or a `SceneClock`, easing, `finished`), `Timeline` and `Timeline.bind` (a value read from a scene clock's seconds and written through a setter whenever the clock moves: its call 9).
- **Camera paths.** Not built. The same plan's Task 11 has transition paths: straight, an arc over a body, and a centripetal Catmull-Rom spline "parameterized by chord length, with live ends" (its call 42).
- **Moving many things.** `docs/design/real-time-tracks.md` (r31, r47): per-instance streams written in bulk, and interpolation "between feed samples in the shader from two timestamped positions per track". The seam's `samples` push carries time-stamped positions (`content-source-seam.md`, "Push updates").
- **Time-bound values from documents.** CZML and KML are read in cesium-runtime (CS-1803, CS-1802), and every time-bound value goes into the side channel, evaluated at a scene time (CS-1788 C, CS-1804). Nothing is built.
- **Styles.** A style can read scene time as a viewer input (CS-1206). Nothing evaluates a condition on content today.
- **Imagery and voxels.** `UrlTemplateImagery` has no time. Voxels (CS-339) aren't built.

## 3. What the 3D Tiles 2.0 work says

Read on 2026-12-05 and recorded in `handbook/src/sources.ts` (`tiles2Draft`, `nodeVisibilityConditions`, `tilesContentConditional`, `tilesTimeDynamic`, `ogcTiles2WorkItem`).

**Its status.** 3D Tiles 2.0 isn't a standard yet.

- OGC's standard page lists 1.1 (OGC 22-025r4, a Community Standard) as the newest version (S9).
- OGC's work item for 2.0 took comments from 2026-06-30 to 2026-07-23. Its primary scope is "Baselining on glTF 2.1", and its secondary scope includes "Time-dynamic 3D Tiles" and "Voxel support" (S10).
- The draft is on the `draft-2.0` branch of CesiumGS/3d-tiles, in pull request #876 (open), with a public RFC draft labeled "This document is not an OGC Standard" (S11). Its `CHANGES.md` says 2.0 "hasn't been released yet", and that a tileset "is now a glTF 2.1 asset with the `3DTILES_tileset` extension" (S11).
- **Conflicting evidence:** the OGC work item says a 1.1 tileset "will also conform to 3D Tiles 2.0, with the exception of the asset.version field" (S10); the draft says "Tilesets created in 3D Tiles 1.1 and earlier are not valid 3D Tiles 2.0 tilesets" (S11). Nothing in this design depends on which holds. CS-652's loader will need to know.

**Conditional content in 2.0: `EXT_node_visibility_conditions`** (S12, status Draft). It sits inside `KHR_node_visibility`, whose `visible` flag hides a node and its descendants.

- The top-level extension declares `dimensions`: each a name and a `domain`, an array of every value it can take (strings, numbers or booleans; the example's domains are `["2025-09-25", "2025-09-26"]` and `["revision0", "revision1"]`).
- A node's object gives values for dimensions under `conditions`. The schema requires none, so a node may name only some dimensions; this note reads a dimension a node doesn't name as unconstrained (4.1).
- In 2.0's `3DTILES_tileset`, "Tiles are represented as nodes in the glTF node hierarchy", each with one `externalAsset`, and "Multiple contents is no longer part of the core schema" (S11). `visible` hides "a node and all its descendants" (S12), and the RFC says "Any tile may be tagged" (S11, section 8.2.3). So a tag on a tile's node gates the tile and its whole subtree. The extension applies to any node, so it can also tag nodes inside a content's own glTF: this note's reading.
- "The process for determining the value of the `visible` flag … is left to the application." The extension "only defines the _structure_ for the conditions, but not their _interpretation_"; a "common implementation" lets the user pick one value from each domain and tests the node's values for equality (S12).
- A client without the extension uses the `visible` flag as authored (S12). The RFC adds that "untagged tiles are treated as unconditional", that "Clients select tile content by evaluating these tags against a selection expression supplied at runtime", and that "Where no selection expression is supplied, clients can render the default content declared by the tileset author" (S11, section 8.2.3). No document defines that selection expression's syntax.

**What it replaced.**

- `3DTILES_content_conditional` (1.1, pull request #834, open, Draft): a content type listing `conditionalContents`, each with a `uri` and `keys`, under tileset-level `dimensions` with key sets. Its author answered a reviewer that when several match, all are displayed; when none match, nothing is; and "There is no default active content" (S13). 2.0's `CHANGES.md` says it "is replaced by" `EXT_node_visibility_conditions` (S11).
- `3DTILES_time_dynamic` (pull request #817, closed, unmerged, Draft): `CONTENT_TIMESTAMP_START` (inclusive) and `CONTENT_TIMESTAMP_STOP` (exclusive), as UTC ISO 8601 strings (S14). It is the only draft that used intervals. Issue #102, "Time-dynamic 3D Tiles", has been open since 2016 (S14).

**Time in the current drafts has no type.** Keys are discrete values, and the examples use date strings. On #834 the author wrote that fixing on "time, and to ISO8601 strings in particular, may be too restrictive" (S13), and on #102 that a key could as well be "yesterday" or "red" (S14). The direction of the drafts is general dimensions with discrete keys, with continuous time binned into keys by the application; typed dimensions, predicates and default behavior are still open in those threads (S13, S14). This note reads that as a direction, not a commitment.

**Imagery, voxels and features.** None of the 2.0 drafts says anything about imagery. Voxels in 2.0 are `3DTILES_tileset_voxels` and `EXT_voxels` (both Draft), with no word on conditions; since conditions apply to any node, they could gate voxel content too, which is this note's inference (S11, S15). Conditions apply per node, not per feature (S12).

**Implementations.** CesiumJS's pull request #12977 ("Time dynamic 3D Tiles support", open) implements 1.1's `3DTILES_content_conditional` with an `@experimental` predicate, `tileset.conditionalContentUriCondition = (keys) => boolean`, and an LRU cache of contents (S16). cesium-native reads and writes `3DTILES_content_conditional` (v0.62.0), v0.67.0 (2026-12-01) adds `ViewStateVisibilityDelegate` "for conditional control over whether to display a tile's content", per view, and support for `EXT_node_visibility_conditions` is an open issue (#1071) (S17).

**What this means for the design.**

- 2.0's tags are this note's category dimensions (4.1), tested for equality. Two cases differ. An untagged node is unconditional: it always uses its authored `visible` flag. A tagged node with no host input for a dimension it names falls back to the author's default content (the RFC's "default content declared by the tileset author"), which this note reads as its authored `visible` flag.
- A tag on a tile gates its subtree, so conditions prune traversal (4.4), and tags inside a content are evaluated on its parts (4.3).
- Its "selection expression supplied at runtime" is a host's rule (4.2, decision 9.1 B).
- Time enters 2.0 content as a key, so the engine needs a map from scene time to a time dimension's key: an `IntervalSet` over scene time whose data are keys (4.1, "Time keys"). The same map keys imagery (4.6), so one mechanism serves both.
- Several matching contents all draw, as #834's author answered. None matching draws nothing, unless the host or the file gives a default.
- **A second time mechanism:** 2.0's `3DTILES_implicit_tiling` allows tile and content properties as template variables in content URIs, for example `content/{level}/{tileId}/{timestamp}.glb` (S11, `CHANGES.md`). A time key (4.1, "Time keys") can fill such a variable, as it fills imagery's (4.6).

## 4. Conditions

### 4.1 The model

A **condition space** is a list of named dimensions. Each dimension has a kind:

- **time**: ordered and continuous. Every world has it, from its scene clock. The clock shows UTC seconds since 1970 (`SceneClock.seconds`); conditions test time as an `Instant` (TT), converted from the clock once per tick per world by the clock itself. `@cesium/time`'s `Clock` holds a `LeapSeconds` table and offers `instant(seconds)` today; the TT reading on `SceneClock` is call 8.12's proposal. A world's `SceneClock` comes from `Clock` by default only: the viewer makes `Clock` the default (`packages/ui/src/Viewer.ts`), and `CameraLayer.setClock` takes any `SceneClock` (section 5.7). Interval ends built from a source's own times (ISO 8601 UTC strings through `Instant.fromIso`, or TT) keep their scale, so content intervals compare exactly in TT. The clock's side can't name the inserted second itself (below).
- **ordered**: a number with a named unit: a forecast's run, a depth below a datum in meters, a scenario's year. Ordered and continuous.
- **category**: one key from a declared list: a design option, a season, a model run's name. No order.

A world's **inputs** give one value per dimension, each tick: time from its scene clock, and the others from the host (`world.conditions.set("scenario", "2050")` is a working name). A dimension the host never set has no value, and content that depends on it is treated by its declared default (below).

Content's **availability** is where in that space it exists. Per dimension it is a set: an `IntervalSet` of instants for time, an interval set of numbers for an ordered dimension, a set of keys for a category. Content exists where every dimension's set holds its input: a box. A union of boxes covers the rest of what boxes can say. A dimension content doesn't mention doesn't constrain it (this note's reading where a format is silent, as 2.0's is: section 3).

**Time keys.** Content that tags time with discrete keys, as 3D Tiles 2.0's drafts do (section 3), and imagery keyed by a `TIME` value (4.6), need a map from scene time to a key: an `IntervalSet` over scene time whose data are the time dimension's keys. The host gives it, or a source derives it where its format says how (3D Tiles 1.1's closed `3DTILES_time_dynamic` had start and stop instants, S14; a WMTS service lists its time values, S5). For keys that are ISO 8601 instants, a helper turns a sorted domain into intervals from each key to the next (call 8.11). The drafts define no such map, so the engine never guesses one: with no map and no input, a time-tagged node takes its authored default.

`IntervalSet` over `Instant` is the one-dimensional case, as CS-649 says. An ordered dimension needs the same operations over plain numbers. `IntervalSet` is written over `Instant`'s cuts (`Interval.ts`); call 8.2 makes the number form a sibling over the same cut logic, not a new type family.

```ts
// Working names: CS-652 and the seam's item name them.
type DimensionKind = "time" | "ordered" | "category";

interface Dimension {
  readonly name: string; // "time" is reserved for the scene clock
  readonly kind: DimensionKind;
  readonly unit?: string; // ordered only: "m", "year", ...
  readonly keys?: readonly (string | number | boolean)[]; // category only, append-only like the seam's enums; 2.0's domains allow all three
  /** Which input to assume when the host set none: a value, "any" (no constraint), or "authored" (the content's own default, 3D Tiles 2.0's `visible`). */
  readonly default?: number | string | "any" | "authored";
}

/** Where content exists: one set per dimension it depends on; the rest are unconstrained. */
interface Availability {
  readonly time?: IntervalSet<unknown>;
  readonly ordered?: Readonly<Record<string, NumberIntervalSet>>;
  readonly category?: Readonly<Record<string, readonly (string | number | boolean)[]>>;
}
```

**Why this shape.** It covers what each named source needs: 3D Tiles' content availability (section 3), WMTS and WMS dimensions (S5), CZML's `availability` (`outside-sources-in-cesium-runtime.md`, 5.2), KML's time spans (`outside-sources-in-cesium-runtime.md`, 5.1), netCDF-style time axes for voxels, and design options in a BIM model. Each of those is a box. A test of a box is one lookup per dimension the content constrains: a binary search over intervals, or a key test. A box can be indexed: a tile's contents sorted by their time intervals answer "which hold now, and which come next" without visiting each.

### 4.2 Rules

Some conditions aren't boxes: "show the flooded variant when the water level input is above this feature's sill height", or "the newest survey before the scene time". A **rule** is an expression over the inputs, and over a feature's or content's own properties, returning true or false (or, for a choice among contents, the index of one).

The expression grammar is the styling language's, which already reads viewer inputs, scene time among them (CS-1206), and compiles once per style and schema (`docs/design/styling-pipeline.md`). Rules add no new language. They cost more than boxes: a rule can't be indexed, so it is evaluated for each candidate when an input it reads changes, and selection can't prefetch by it (it can't tell what comes next).

Order of work: boxes first (time, then ordered and category dimensions), rules after, and only where content needs them. How far rules go, and whether content may carry them in its own files, is decision 9.1: rules read from a file are expressions from outside, which reach the styling compiler through the trust boundary.

### 4.3 Where conditions are evaluated

**Per world, once a tick, where selection runs** (_Design_).

- A world's inputs are one set: CS-1554 A has "a source sees one world's scene clock", and selection is per content, which is per world. Two views that need different times are two worlds, sharing decodes through the decode cache (CS-1558). A per-view comparison of two times (`time-and-its-controls.md`'s split view at 9 am and 3 pm) is two worlds for content; the sun's direction per view stays per view, as that note has it. cesium-native chose a per-view delegate (S17, v0.67.0); 2.0 tests per world because its content belongs to one world (CS-1554 A). Category dimensions per view, through view masks like the transform graph's switch nodes, aren't designed here.
- For tiled sources, selection runs in cesium-runtime's session (CS-1649, CS-1651). The session's `SelectContext` already carries `time`. This design adds the world's other inputs beside it (`conditions`: values by dimension index), and availability goes in the tile table beside each content's key (call 8.3).
- For other sources (`whole`, `derived`, `push`), the source tests its own content's availability from the inputs in `SourceTick`. The seam's `SourceTick` gains the same `conditions` field, and `SourceExtent`'s "time span" becomes an `Availability` (call 8.3).
- **Conditions on nodes inside loaded content** (a part of a glTF asset tagged with 2.0's extension) are evaluated in the viewer, on that content's parts, when an input they read changes: a write to the part's show (CS-1563's `ModelPart.show`), applied at write time like a group's show, not a test a tick. The decoded tile carries the tags as part data (CS-1787's decoded tile).
- Features' availability is the side channel's (CS-1788 C), evaluated at the scene time for every viewer (section 4.5).
- **Time in the runtime.** The session converts the tick's UTC scene time into its own time type with the runtime's embedded leap-second table (CS-1824, CS-1828) once per tick, and tests availability there, as the viewer does with `Instant`.
- Stepped clocks (CS-816) step the inputs with time: a dimension the host sets between steps applies at the next step, so a replay gives the same selection.

### 4.4 Tiles

Conditions act on tiles in two ways, and selection handles both, in this order each tick:

1. **Subtree gating** (3D Tiles 2.0's form, section 3). A tile's own availability is in the tile table beside its bounds. Selection tests it before it refines into the tile: a tile whose availability doesn't hold is pruned with all its descendants, as a tile outside the view is. A tileset whose structure changes with time (different subtrees per interval) is sibling subtrees with disjoint availability.
2. **Refinement** by screen-space error, over what is left, as now.
3. **Content gating** (1.1's `3DTILES_content_conditional` and multiple contents; a source with time steps). A chosen tile's contents each carry availability (CS-1649's table already has "a table row carries several content keys"), and selection picks those that hold. Several that hold all draw; none holding draws nothing for that tile but its authored default (section 3).

- **At a change** (the scene time crosses into the next content's interval, or the host changes an input): the next content is wanted at class `now`. What draws until it is resident is decision 9.2. The recommendation is to **hold** the last drawn content, flagged as held (CS-1649's `ViewDraws` already has a "hold" flag), so playing never blanks; "settled" (CS-816) is false while anything is held, so a stepped run waits for the right content.
- **Prefetch.** While the clock plays (`SceneClock.paused` false, `change` `"steady"`), selection wants the contents of the next intervals in the direction of play at class `prefetch`, over a horizon of scene time equal to a wall-clock lead times the rate. The lead is a working constant (2 s, call 8.4) until a Dyno measurement of a time-dynamic tileset tunes it. A `"jump"` (a scrub) drops the prefetch and wants the new current content at `now`.
- **Bounds and gated subtrees.** A parent's bounds hold all its children whatever their availability, so a gated subtree never makes a parent's bounds wrong; it only means fewer tiles to load.
- **Keyframes and in-between.** Contents at successive times are keyframes; the engine shows the one whose interval holds the time, and doesn't blend meshes between them. Blending two contents (a crossfade on opacity over a short span) is a later option per tileset, with a cost of drawing two contents at once; nothing here builds it.

### 4.5 Features

A feature's availability, from CZML, KML, a feed or a tileset's metadata, is evaluated by the side channel (CS-1788 C names CZML's and KML's; putting a feed's and a tileset's there too extends that answer, by the same reasoning: one evaluator for every viewer) at the scene time and arrives as a column per feature (CS-1788 C, CS-1804). It acts through what already applies per feature:

- **Show.** The engine hides a feature outside its availability as a gate combined with every layer: a feature shows only if it is available and the stack's `show` says show (call 8.5). A style can't show a feature outside its availability. A style can still read the column itself, for a fade near an end or a different look before and after.
- **Time-varying looks.** A style that reads scene time (CS-1206) or another input recomputes when that input changes. `docs/design/renderer-agnostic-output.md` says a feature-rate output that reads a per-tick input is per-tick work; with a playing clock, that is every tick.
- **Overrides at scale** (capability 5 of `infrastructure-and-geoscience-capabilities.md`, "changing over time (4D)"): a 4D schedule is availability per element (built, in progress, finished) read by a style. The same columns serve it.

### 4.6 Imagery

A time-dynamic imagery layer is one whose tiles are keyed by a dimension's value, as 1.x's `WebMapTileServiceImageryProvider` does with `times` (a `TimeIntervalCollection` whose data are dimension values) and a `clock`: the current interval's values fill the URL template's variables, so requests change as the clock moves into a new interval (S5).

- **The layer's availability** is an `IntervalSet` whose data are the dimension values (call 8.6). The layer reads the world's inputs each tick and, on a change of key, requests the new key's tiles.
- **The compositor holds the last key's slices** for a receiver tile until the new key's slices are resident, the same hold as tiles (4.4), and the same prefetch while playing.
- **Where the protocol lives** follows the owner's answer to decision 12.4 of `outside-sources-in-cesium-runtime.md` (CS-1790 C, staged move): the protocol logic and request URLs move into cesium-runtime as plain-data jobs (CS-1809), and 2.0's providers become thin. The time key enters CS-1809's request URLs as one more input to the request plan.
- **Blending two keys** (a smooth sweep between radar images) is a later option, as for tiles.

### 4.7 Voxels

Voxel data with time (a weather volume, a plume, a subsurface model per survey) comes in two forms. Each fits the model without a new mechanism:

- **Tiled voxels with time steps:** each step is a content of the voxel tile with its availability, chosen and held as in 4.4.
- **A file with a time axis** (netCDF-style, loaded outside tiles, as CS-339's note says the owner wants for smaller datasets): the source exposes each step as a content with availability, and loads by the same rule.

Ray marching reads one step. **Blending two steps** (a value interpolated linearly between the two resident steps around the scene time) is smoother and costs twice the grid memory and a second texture fetch per sample; it is a later option once CS-339 builds the volume pass. Can't tell its cost today: there is no volume pass to measure.

### 4.8 Scene items

Any item (a placed glTF model, a group) may carry availability: outside it, the item doesn't draw and its animations don't advance. It is the item-level form of CZML's `availability` (`outside-sources-in-cesium-runtime.md`, 5.2), and the same as the group's show applied at write time (`scene-model.md`, "Groups"): a change of availability is one write when the input crosses an end, not a test a tick. The engine keeps, per world, the next instant at which any item's availability changes, so a playing clock tests nothing between them (call 8.7).

## 5. One motion model

### 5.1 Four layers

Every moving value in the engine is the same four things. Today's and planned pieces each fill one layer.

1. **Interpolation:** pure functions from keys to a value at a time. No state, no clock. Section 6. Today: `frames/trajectory/interpolate.ts`, CS-1563's sampler in `io/gltfAnimation.ts`, the plan's `Sampler`.
2. **Tracks:** data. Times, values, the value's kind (scalar, vector, rotation), its components, its interpolation and its extrapolation at each end. A track may be **piecewise**: an `IntervalSet` whose data are tracks, as CZML's intervals each carry their own samples (`outside-sources-in-cesium-runtime.md`, 5.2). A **constant** track and a **function** track (`(seconds) => value`, the plan's `Timeline.bind`'s `value`) are tracks too.
3. **Time bases** (players): how scene time becomes a track's time. Two kinds:
   - **absolute:** the track's times are scene times. Trajectories, CZML, a feed's samples and availability use it; it has no state.
   - **local:** a controller with an anchor, an offset, a rate, an end rule (hold, loop) and play, pause and stop. CS-1563's `ModelAnimation` is one ("its time is the scene time's, scaled by `rate`"). The plan's `Animation` is one with an easing between its progress and the track, and a choice of the wall clock or a scene clock.
4. **Bindings:** where a value goes. A transform-graph node's local transform; a curvilinear map's parameter (`view.setParameter`); a part's translation, rotation or scale; a part's property by pointer (`KHR_animation_pointer`, S2); an articulation stage (5.5); a camera rig's parameters (a camera path); a style's input; a per-instance stream (tracks of many objects, written in bulk).

```ts
// Working names. CS-650 names the interpolation; the build items name the rest.
type ValueKind = "scalar" | "vector" | "rotation";
type Extrapolation = "none" | "hold" | "extrapolate";

interface Track {
  readonly kind: ValueKind;
  readonly components: number;
  readonly times: Float64Array; // seconds in the track's own time base
  readonly values: Float64Array; // components per key (three per key for cubic spline: in-tangent, value, out-tangent)
  readonly interpolation: Interpolation; // section 6
  readonly before: Extrapolation;
  readonly after: Extrapolation;
}

type TimeBase =
  | { readonly kind: "absolute" } // track time = scene time
  | { readonly kind: "local"; readonly player: Player }; // ModelAnimation, Animation

interface Player {
  /** The track time at this scene time, or undefined when stopped. Pure in `sceneSeconds`. */
  localTime(sceneSeconds: number): number | undefined;
}
```

**What unifies, and what doesn't.** The model unifies the data (tracks), the time mapping (time bases) and the interpolation. It doesn't force one evaluation path: some bindings are pulled, some pushed (5.2). That split is a property of the renderer, not an inconsistency.

### 5.2 Pulled and pushed

- **Pulled:** a value computed where it is read, at the instant it is read for. The reference-frame tree is pulled today: `frameTransform(a, b, instant)` evaluates a trajectory at that instant, so a pick at a past time, a measurement at a chosen time and a route at the tick's time are each exact. Trajectories, piecewise reference frames and time-dependent transform-graph edges stay pulled (_Exists_). A function of time in a curvilinear map is a parameter, evaluated on the GPU or the CPU by the transform graph's compiler (`transform-graph.md`, "Parameterized functions").
- **Pushed:** a value written into the engine's flat records when it changes. The renderer reads flat records and nothing walks a tree a tick (the owner's rule of 2026-11-08, restated in `scene-model.md`). glTF animation, articulations, part overrides, a style's input and per-instance streams are pushed. CS-1563's controller already writes only "the animated nodes' subtrees in a tick where its sampled time changed, and nothing else" (`modelParts.ts`).

A track can feed either. A CZML object's position, evaluated by the side channel, can be pushed into an instance stream (thousands of tracks) or wrapped as a reference frame and pulled (a satellite the camera follows). The binding decides.

### 5.3 One evaluation pass a tick

Pushed motion runs in one pass per world per tick, after the clock advances and the tick listeners run, and before the camera layer poses the views. That is where the plan puts `Timeline.update` (its call 2), and where CS-1563's model animations step. The order inside the pass:

1. **Data-borne values** (absolute time): the side channel's evaluated columns for this tick's scene time, which arrive from the runtime (5.4).
2. **Players** step to their local times; each local track evaluates.
3. **Articulations** (5.5) and **constraints that read other values**: an articulation's pointing vector aimed at a target (5.5), a camera path aimed at a moving part.
4. **Bindings write**, once each, only where a value changed. A paused clock, rate 0, or a held end writes nothing (CS-1563 already skips such ticks).
5. **Availability** of items (4.8) is applied at its next change, not tested a tick.

The camera layer comes after, so a camera path and a rig following a moving part see this tick's values.

### 5.4 Who evaluates: the runtime or the viewer

- **Data-borne time values** (CZML, KML, a feed's samples, features' availability) are the runtime's side channel's, evaluated as columns at a scene time for every viewer (CS-1788 C, CS-1804). A tick asks once, for all of a content's objects at once, so the crossing is one call a tick per content, not one per object.
- **Per-tick motion in the viewer** (glTF animation, articulations, the animation core, camera paths, a host's own tracks) evaluates in each viewer's own code, in float64 on the CPU, as today's trajectories do. Moving it into the runtime would add a crossing for values that change every tick and are consumed on the same thread.
- **One definition.** The interpolation functions (section 6) exist twice: in the runtime's evaluator (Rust, CS-1804) and in the viewer (TypeScript, CS-650). They agree through a vector record: inputs and outputs at chosen times, checked by both test suites, as CS-1821 A set for shared math (call 8.8). Agreement here means equal within a stated bound, not bit for bit: the order of float operations differs between the two compilers, and the bound is the record's to state.
- **On the GPU.** Where thousands of objects move, the viewer interpolates between two evaluated samples per object on the GPU (`real-time-tracks.md`). The GPU forms are linear and step only at first, with every loop bounded by a constant (AGENTS.md, GPU safety). Skinning stays CS-278's compute pass.

### 5.5 Articulations, and what composes on a node

`AGI_articulations` declares, at the root, articulations with stages; each stage has a `name`, a `type` (`xTranslate`, `yTranslate`, `zTranslate`, `xRotate`, `yRotate`, `zRotate`, `xScale`, `yScale`, `zScale`, `uniformScale`), and `minimumValue`, `maximumValue` and `initialValue`. A node names one by `articulationName`, and several nodes may name the same one. Stage transforms are "applied to the node in order of appearance, after the glTF node's own transformations"; rotations are in degrees; the spec leaves who drives them to the implementation (S3). 1.x sets a stage by "the name of the articulation, a space, and the name of the stage" and applies all with `applyArticulations()`, which "will overwrite any node transformations on participating nodes" (S7).

**Articulations as transform-graph parameters** (CS-651's done-when):

- Each stage is a scalar **parameter**, with a valid range from its minimum and maximum (the plan's "parameters have two ranges": `valid` here, and the same as `expected`). Setting one outside the range throws; an animated value is clamped to it, as the plan's former open question 5 has easings clamped to `valid`.
- A parameter is set directly (`part.articulation("Radio_Dish").stage("Yaw").value = 30`, a working name) or bound to a track (CZML's `articulations`, `outside-sources-in-cesium-runtime.md`, 5.2; a host's track).
- An articulated node's local transform is its stages' product in order of appearance, multiplied after the node's own transform. The matrix is affine, so each part stays a node of the world's transform table, as CS-1563 writes parts today.
- **Pointing.** An articulation with one or two rotation axes may declare a `pointingVector`, unit length in the node's local coordinates, and "the pointing is clamped at the limits of the specified rotation articulation(s)" (S3). Aiming it at a target (a reference frame's point, another part) is a constraint: it solves the stages' angles from the target each tick, after animation, in step 3 of section 5.3, and clamps them to the stages' ranges.

**What composes on one node**, in order (call 8.9):

1. the file's rest pose (TRS or matrix);
2. glTF animation, replacing the paths it animates (translation, rotation, scale). Two playing animations that animate the same node's same path: the one later in the file's `animations` wins. No weights or blending (the plan's call 6 has no composition);
3. articulation stages, multiplied after. The spec says stages apply "after the glTF node's own transformations", and that "Applying an articulation to a node does not preclude also applying a glTF core animation" (S3); it doesn't order stages against animation. Reading the animated pose as the node's own transformations is **this note's inference** (call 8.9). 1.x instead overwrites the node's transformations on participating nodes, animation included (S7), so a migrated app that both animates and articulates one node draws differently; the parity harness will show it, and the difference goes to the owner with CS-651's merge, as a migration-kit row and a differences-tab row;
4. a host's override (`ModelPart.matrix` on CS-1563's branch) replaces the whole local transform, as it does today ("an override holds against animation").

A `KHR_animation_pointer` channel to a node's `rotation` is "the same animation" as the core path (S2), so it composes in step 2. Pointers to other properties (a material factor, a camera's field of view) bind to those properties; a pointer to an `int` or `bool` uses step interpolation, as the extension requires (S2).

### 5.6 Each piece, in the model

| Piece | Interpolation | Track | Time base | Binding | Pulled or pushed |
| --- | --- | --- | --- | --- | --- |
| Animation core (CS-211): `Animation`, `Timeline.bind` | Any, through an easing on progress | Function or sampled | Local (wall clock or scene clock), or absolute for `bind` | A setter the caller gives | Pushed |
| glTF animation (CS-278, CS-1563) | Step, linear (slerp for rotation), cubic spline | Sampled, from the file | Local: `ModelAnimation` | Part TRS; properties by pointer; morph weights | Pushed |
| Articulations (CS-651) | Any, when bound | Constant, or sampled from CZML | Absolute (CZML) or local | Stage parameters on a node | Pushed |
| Trajectories (`@cesium/frames`) | Lagrange, Hermite, over a window | Sampled pieces, from SPK or OEM | Absolute (TDB) | A reference frame's edge | Pulled |
| CZML's sampled values (CS-658, CS-1804) | Linear, Lagrange, Hermite with degree; extrapolation | Piecewise sampled | Absolute | Instance streams, items' transforms, articulations, style inputs | Evaluated in the runtime, then pushed |
| Real-time feeds (`samples` push) | Linear on the GPU between two samples | Two latest samples per object | Absolute | Instance streams | Pushed |
| Camera paths (plan Task 11) | Centripetal Catmull-Rom by chord length; slerp | Sampled, or a function with live ends | Local (a transition's animation) | A rig's position and orientation | Pushed |
| Curvilinear map parameters | Any, when animated | Any | Either | `view.setParameter` | Pushed into a uniform |

### 5.7 Time and its precision

Scene time is float64 UTC seconds since 1970. Around 2026 that is about 1.8 × 10⁹ s, so one unit in the last place is 2⁻²² s, about 0.24 µs. That is far below a tick at any rate a viewer plays at, so absolute tracks in the viewer may read scene seconds directly. Scene seconds count no leap seconds, as POSIX time doesn't: the inserted second (23:59:60) and the next 00:00:00 map to the same count. Two consequences, stated as limits. A viewer's absolute track whose times are UTC seconds under-counts elapsed time across a leap second by 1 s, so past it the track is one second off a TT-based track of the same motion. And a scene time can't address the inserted second at all, so the clock's `Instant` never falls inside it; an interval end inside that second is reached only at the whole-second boundaries on either side. Converting the clock to an `Instant` needs a leap-second table. `@cesium/core` has none and can't import `@cesium/time` (which depends on core), so the clock supplies it: `SceneClock` gains a TT reading, filled by `@cesium/time`'s `Clock` with `Instant.fromUtc` and its `LeapSeconds` table (`LeapSeconds.builtIn()` unless the host gives another), and core reads the number without the time library, as it reads `seconds` today (call 8.12). The session uses the runtime's own table (CS-1828). Trajectories and CZML's values, evaluated in TT or the runtime's time type, don't have the under-count. Trajectories keep `Instant` (TT, with TDB where they need it), because their inputs state their time scale and a leap second inside a span matters there; the absolute time base hands them the tick's `Instant`. Local tracks' times are seconds from their own start, as glTF's are ("relative to the animation's start", S1), so a long-running animation loses nothing.

## 6. The interpolation module (CS-650)

**One module**, float64, typed arrays in and out, no allocation per call. It serves trajectories, glTF samplers, CZML's sampled values, articulations and camera paths, and today's separate copies fold into it (CS-650's done-when).

| Function | Used by | Definition |
| --- | --- | --- |
| step | glTF `STEP`; `int` and `bool` pointers; interval values | The key at or before the time |
| linear | glTF `LINEAR` (default); CZML `LINEAR`; GPU feeds | Componentwise |
| slerp | glTF `LINEAR` on rotations | glTF's, with its fallback to linear and renormalizing near d≈1 (S1) |
| cubic spline | glTF `CUBICSPLINE` | glTF's Hermite form with in-tangent, value and out-tangent per key; rotations normalized after (S1) |
| Hermite | CZML `HERMITE`; `@cesium/frames` | Values with derivatives, of a given degree, over a window |
| Lagrange | CZML `LAGRANGE`; `@cesium/frames` | Of a given degree, over a window (`windowStart`'s rule) |
| centripetal Catmull-Rom | Camera paths | By chord length, with live ends (the plan's call 42) |

**Extrapolation** per end: `none` (no value: the binding keeps what it last wrote, and an absolute track reports it outside its span), `hold` (the end key's value), `extrapolate` (the method continued past the end). CZML names these three, with durations (S6), and CesiumJS's `SampledProperty` reads a duration of 0 as "extrapolate forever" (S4); what each does isn't spelled out in either page, so the definitions here are this note's; glTF holds at both ends (S1). **Looping and ping-pong are the player's**, not the track's: a looped local time is still inside the track's span.

**Where it lives** is decision 9.3, since it is a public entry point. `@cesium/frames` depends on `@cesium/core` and `@cesium/time` (`packages/frames/package.json`), so a module in core serves frames without a new dependency edge, and core's own consumers can import it.

## 7. Where conditions and motion meet

- **One clock, two representations.** Both read the world's scene time, through the same `SceneClock`: as UTC seconds for players and the viewer's absolute tracks, and as an `Instant` (TT), converted once per tick, for availability and trajectories (4.1, 5.7). Conditions also read the world's other inputs.
- **Availability is a condition on time**, and **an interval value is a step track over an `IntervalSet`**: CZML's "a color from 10:00 to 11:00, another after" (`outside-sources-in-cesium-runtime.md`, 5.2) is the same data whether a style reads it or a binding writes it. So `IntervalSet` is shared: conditions test membership, and tracks look up data.
- **Conditions choose what exists; motion moves what exists.** A content chosen by condition can carry animations; they play on its item's player from the moment it is shown. Whether a player started under one content keeps its local time when the next keyframe content replaces it is a later call per source: for 3D Tiles keyframes, each content is its own item with its own player (call 8.10).
- **Data time on the time strip.** `time-and-its-controls.md` wants content's availability shown as bands on the scrubber. The union of every content's time availability in a world (`IntervalSet.union`) is that band, with no new data. CS-249 files the band; it needs build item 1 (section 10.2).
- **Stepped runs.** Both are pure in the scene time and the inputs, so CS-816's stepped clock gives the same selection and the same poses run after run, as long as "settled" waits for held content (4.4).

## 8. Calls this note makes (reversible)

Each is cheap to change before anything is built on it.

1. **Names:** "condition", "availability", "dimension", "inputs" for conditional content; never bare "conditions" for 3D Tiles styling's ordered expression lists in code, which keep the styling language's own name. _Undo:_ renames before code.
2. **Number interval sets** reuse `IntervalSet`'s cut logic as a sibling type over plain numbers, not a generic rewrite of `IntervalSet`. _Undo:_ one type.
3. **The seam and the session carry the world's inputs.** `SourceTick` and CS-1649's `SelectContext` gain `conditions` (values by dimension index) beside `time`; the tile table carries availability beside each content key; `SourceExtent`'s "time span" becomes an `Availability`. `SourceTick` and `SourceExtent` are exported, marked experimental in `api/surface.txt`; today's `SourceExtent.time` is `{ start, stop }` in UTC seconds (`source/types.ts`). This note changes no export: build item 1 does, and brings that API change to the owner at its merge. cesium-runtime's payloads change freely before a release (CS-1648's note, 2026-12-05). _Undo:_ fields.
4. **Prefetch lead:** 2 s of wall-clock time times the rate, in the direction of play, until a Dyno measurement tunes it. _Undo:_ a constant.
5. **Feature availability is a gate on every layer:** show = available AND the stack's `show`, so a style's `show` can't show a feature outside its availability, and a style can still read the column. _Undo:_ one place in the stack.
6. **A time-dynamic imagery layer's key** is the data of an `IntervalSet` over scene time, as 1.x's `times` (S5). _Undo:_ an option's type.
7. **Items' availability** is applied at its next change, kept per world as the next instant to act, not tested a tick. _Undo:_ local.
8. **Interpolation agrees across the runtime and the viewer by a vector record** (CS-1821 A's pattern, applied to interpolation). _Undo:_ a test.
9. **Composition on a node:** rest pose, then animation (later in the file wins on a shared path), then articulation stages after, then a host's override. The spec doesn't order stages against animation; this reads the animated pose as the node's "own transformations" (S3), unlike 1.x's overwrite (S7), and the difference is listed for parity. _Undo:_ one function's order.
10. **Keyframe contents are separate items,** each with its own players. _Undo:_ local.
11. **A helper for time keys:** a domain of ISO 8601 instants, sorted, becomes intervals from each key to the next, the last open-ended; opt-in only, never applied by guess. _Undo:_ one function.
12. **The clock reports TT.** `SceneClock` gains a TT reading beside `seconds`, filled by whoever supplies the clock (`@cesium/time`'s `Clock`, which already `implements SceneClock`, holds `leapSeconds` and converts a scene time to an `Instant`: _checked_, `packages/time/src/Clock.ts`), so core tests availability in TT without importing the time library. A clock without it (a host's own) makes availability tests use UTC seconds, with the leap-second limits of section 5.7. `SceneClock` is exported: the field is an API change the owner sees at build item 1's merge. _Undo:_ one field.

## 9. Decisions for the owner

### 9.1 How far rule-based conditions go, and whether content may carry them

Basis: `hitld rights who` says the owner (security, public commitment: a format others will write, and expressions from files reaching the styling compiler); `hitld precedent match` finds none.

- **A. Boxes only, for now.** Time, ordered and category dimensions; no rules. 3D Tiles' and WMTS's time cases, CZML and KML are all boxes. Rules wait for a source that needs them.
- **B. Boxes, plus rules the host writes.** A host may give an expression over the inputs (and a content's or feature's properties) in the styling language. Content files can't carry rules.
- **C. Boxes, plus rules from content.** As B, and a source may carry rules in its own files, read through the trust boundary into the styling compiler.

**Cost of B.** It commits hosts to the styling grammar as 2.0's selection expression, a syntax no document defines, and OGC may later define a different one. Rules can't be indexed or prefetched (4.2): a rule over inputs is tested per content at selection, and the engine can't know ahead which content a rule will choose.

**Recommended: B.** It gives hosts "rule-based" now at no new trust boundary, through a compiler that exists; content-borne rules (C) wait until a published format carries them (section 3) and can be added without changing B's shape.

### 9.2 What draws when the condition changes and the next content isn't resident

Basis: `hitld rights who` says the owner (public commitment: a default users will see); `hitld precedent match` finds none.

- **A. Hold.** Keep drawing the last content, flagged as held, until the next is resident. Nothing blanks while playing; "settled" waits, so stepped runs are exact.
- **B. Strict.** Draw nothing for that tile until the next is resident. Never shows a wrong time; blinks while playing over a slow network.
- **C. Hold, with a limit.** Hold, but only for a span of scene time (for example one interval's length), then blank.

**Cost of A.** While a tile is held, it shows the last interval's content as if it were current, which can mislead someone reading data at a given time. The "held" flag exists in the engine's draw record (CS-1649's `ViewDraws`); whether it reaches the host or the UI (a badge on the held content, a mark on the time strip) is part of this decision, and the recommendation is that it does, so a reader can tell.

**Recommended: A.** It matches what tiles do for refinement today (a parent holds until its children load), and a stepped run, where correctness matters, already waits. A host that needs B gets it as a per-content option.

### 9.3 Where the public interpolation module lives

Basis: `hitld rights who` says the owner (public commitment: an entry point and its names); `hitld precedent match` finds none. CS-102 settles names with package names (CS-975 B); this asks only where.

- **A. In `@cesium/core`,** an `animation` entry point, beside the animation core (CS-211; _unverified_: CS-211's plan predates the package split). `@cesium/frames` already depends on core.
- **B. In `@cesium/time`.** Time-adjacent, but interpolation isn't about time scales, and core can't import it.
- **C. A new package** for motion (interpolation, tracks, players). A clean boundary, one more package to name and version.

**The deciding fact:** core's consumers can't import `@cesium/time` (`@cesium/time` depends on core, not the reverse). They are CS-1563's glTF sampler in core's io, `ModelAnimation`, and camera paths. So the module has to sit in core, or below both. "No new dependency edge" holds for B as well, since `@cesium/frames` already depends on `@cesium/time`; B fails on core's consumers, not on frames.

**Recommended: A.** Core's consumers can import it, and it replaces the animation core's `Sampler` (_unverified_ as to "beside": CS-211's plan predates the package split); it can move to its own package at CS-102 if the package map wants one.

## 10. Build items

### 10.1 New items, for the main session to file

| # | Kind | Project | Title | Needs |
| --- | --- | --- | --- | --- |
| 1 | work | CS-647 | Condition inputs in the seam and the session: `SourceTick` and the session's `SelectContext` carry a world's dimension values beside scene time; `SourceExtent` carries `Availability`; the host sets dimensions per world; `SceneClock` reports TT (filled by `@cesium/time`'s `Clock`), an API change that reaches the owner at this item's merge (call 8.12) | CS-648, CS-1843 |
| 2 | work | CS-647 | Number interval sets beside `IntervalSet`, over the same cut logic, for ordered dimensions | CS-648, CS-1287 |
| 3 | work | CS-647 | Prefetch, hold and subtree gating: contents ahead of a playing clock wanted at `prefetch`, the last content held until the next is resident, "settled" false while held; a tag on a tile gates its subtree so conditions prune traversal; a Dyno scene of a time-dynamic tileset that tunes the lead | item 1, decision 9.2's item |
| 4 | work | CS-647 | Time-keyed imagery layers: a layer's dimension values over scene time, the `TIME` key entering CS-1809's request URLs (WMTS and WMS), the compositor's hold and prefetch | item 1, decision 9.2's item, CS-1809 |
| 5 | work | CS-647 | Voxel time steps as conditional contents, and a file's time axis as contents with availability | item 1, CS-339 |
| 6 | work | CS-647 | Feature availability from the side channel gates features on every layer (show = available AND the stack's `show`), and a style reads it as a column | CS-1804, CS-1206 |
| 7 | work | CS-647 | Item availability: an item draws and its animations advance only inside it, applied at its next change | item 1, CS-1557 |
| 8 | work | CS-647 | Tracks, time bases and bindings: one pass a tick joining the animation core's `Animation` and `ModelAnimation`, with the order of section 5.3 | CS-211, CS-650, CS-1563, CS-1889 |
| 9 | work | CS-647 | The interpolation vector record shared by cesium-runtime's time side channel and the viewer's interpolation module | CS-650, CS-1804 |
| 10 | work (to be filed as proposed) | CS-647 | Rules as conditions: a host's expression over inputs and properties, compiled by the styling pipeline; it exists only if decision 9.1 is answered B or C | decision 9.1's item |

### 10.2 Notes for existing items (this branch edits none of them)

- **CS-650:** its module is section 6's, at decision 9.3's entry point; it needs decision 9.3's item. Extrapolation is the track's and looping the player's.
- **CS-249:** its "availability bands on the time strip from the content itself" is `IntervalSet.union` of the world's content availability (section 7); it needs build item 1.
- **CS-651:** stages are parameters with a valid range; composition is section 5.5's order (call 8.9); pointing vectors are a constraint after animation (5.5); the articulation order's difference from 1.x (the animated pose is the node's own transformation, not overwritten) goes to the owner with CS-651's merge, as a migration-kit row and a differences-tab row.
- **CS-652:** build item 3 is the session's generic selection mechanics (hold, prefetch, subtree gating). CS-652 reads the 3D Tiles 1.1 and 2.0 forms into it, so it needs item 3. Section 3's conflict between the two conformance claims applies: the draft says 1.1 tilesets are not valid 2.0 tilesets, and OGC's work item says they conform except for `asset.version`; which form it reads follows the owner's reading of that.
- **CS-278:** morph weights and pointers bind as section 5.5 says; channels compose in step 2.
- **CS-211:** `Sampler` becomes the interpolation module's; `Timeline.bind` is an absolute time base with a function track.
- **CS-658, CS-1804:** the side channel's evaluated columns feed section 5.3's first step.

## 11. Sources

Each was read on 2026-12-05. The facts cited are recorded in `handbook/src/sources.ts` where the handbook may cite them; the keys are named.

- **S1.** glTF 2.0 specification, "Animations" (3.11), "Animation Sampler" (5.8) and Appendix C, https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html, read from its AsciiDoc source (`specification/2.0/Specification.adoc`, KhronosGroup/glTF, main) because the HTML page was too large to fetch whole. Input is "timestamp values, in seconds, relative to the animation's start"; `STEP`, `LINEAR` (the default) and `CUBICSPLINE`; slerp for `LINEAR` rotations; before the first key and after the last, "the animated property is set to the value specified by the first keyframe or the last keyframe"; the specification "does not define any runtime behavior, such as order of playing, auto-start, loops, or mapping of timelines".
- **S2.** `KHR_animation_pointer`, https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_animation_pointer/README.md, "Complete, Ratified by the Khronos Group". A JSON Pointer to a mutable property of the glTF Asset Object Model; `int` and `bool` "MUST use STEP interpolation"; a `/nodes/0/rotation` pointer is "the same animation" as the core path.
- **S3.** `AGI_articulations`, https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Vendor/AGI_articulations/README.md, a vendor extension, status "Complete". Stages, their types and limits, nodes by `articulationName`, stages "applied to the node in order of appearance, after the glTF node's own transformations", rotations in degrees; translation units aren't stated.
- **S4.** CesiumJS `SampledProperty`, https://cesium.com/learn/cesiumjs/ref-doc/SampledProperty.html: `interpolationAlgorithm` (default `LinearApproximation`), `interpolationDegree` (default 1), forward and backward extrapolation types (default `NONE`) and durations ("A value of 0 will extrapolate forever").
- **S5.** CesiumJS `WebMapTileServiceImageryProvider` (1.148.1), https://cesium.com/learn/cesiumjs/ref-doc/WebMapTileServiceImageryProvider.html: `times`, a "TimeIntervalCollection with its `data` property being an object containing time dynamic dimension and their values", a `clock`, and `dimensions`; the current interval's values fill the URL template.
- **S6.** CZML, "InterpolatableProperty", https://github.com/AnalyticalGraphicsInc/czml-writer/wiki/InterpolatableProperty: `LINEAR`, `LAGRANGE`, `HERMITE`, `interpolationDegree` (default 1), extrapolation `NONE`, `HOLD`, `EXTRAPOLATE` (default `NONE`) with durations, and an `epoch`. The page doesn't say what each extrapolation type does.
- **S7.** CesiumJS `Model`, https://cesium.com/learn/cesiumjs/ref-doc/Model.html: `setArticulationStage("<articulation> <stage>", value)` and `applyArticulations()`, which "will overwrite any node transformations on participating nodes".
- **S8.** 3D Tiles styling, "Conditions", https://github.com/CesiumGS/3d-tiles/tree/main/specification/Styling: `color` and `show` "can be an array defining a series of conditions", "evaluated in order".
- **S9.** OGC, 3D Tiles standard page, https://www.ogc.org/standards/3DTiles: 1.1 (22-025r4) the newest; no 2.0.
- **S10.** OGC, "OGC seeks public comment on proposed 3D Tiles 2.0 Community Standard work item", https://www.ogc.org/requests/ogc-seeks-public-comment-on-proposed-3d-tiles-2-0-community-standard-work-item/: comments 2026-06-30 to 2026-07-23; "Baselining on glTF 2.1"; "Time-dynamic 3D Tiles" and "Voxel support" in the secondary scope.
- **S11.** CesiumGS/3d-tiles, branch `draft-2.0` (last commit `c3d0e05`, 2026-12-04), https://github.com/CesiumGS/3d-tiles/tree/draft-2.0, pull request #876 (open), https://github.com/CesiumGS/3d-tiles/pull/876: `next/2.0/CHANGES.md` (multiple contents leave the core schema; content URI template variables from tile and content properties), `3DTILES_tileset` ("Tiles are represented as nodes in the glTF node hierarchy", one `externalAsset` each) and `releases/22-025r6_3D_Tiles_Specification_Public_RFC.pdf` (Candidate Public RFC Draft, version 2.0, submitted 2026-09-02, section 8.2.3 and conformance class 2.6).
- **S12.** `EXT_node_visibility_conditions`, CesiumGS/glTF branch `3d-tiles-2.0`, https://github.com/CesiumGS/glTF/tree/3d-tiles-2.0/extensions/2.1/Vendor/EXT_node_visibility_conditions, status Draft; it extends `KHR_node_visibility`.
- **S13.** `3DTILES_content_conditional`, pull request #834 (open, Draft), https://github.com/CesiumGS/3d-tiles/pull/834, with its review thread.
- **S14.** `3DTILES_time_dynamic`, pull request #817 (closed, unmerged, Draft), https://github.com/CesiumGS/3d-tiles/pull/817, and issue #102, "Time-dynamic 3D Tiles" (open), https://github.com/CesiumGS/3d-tiles/issues/102.
- **S15.** `3DTILES_tileset_voxels` and `EXT_voxels` on the same 2.0 branches (S11, S12), both Draft.
- **S16.** CesiumJS pull request #12977, "Time dynamic 3D Tiles support" (open), https://github.com/CesiumGS/cesium/pull/12977.
- **S17.** cesium-native's `CHANGES.md` (v0.62.0 reads and writes `3DTILES_content_conditional`; v0.67.0, 2026-12-01, adds a per-view `ViewStateVisibilityDelegate` "for conditional control over whether to display a tile's content"; https://github.com/CesiumGS/cesium-native/releases) and issue #1071, "Add support for `EXT_node_visibility_conditions`" (open), https://github.com/CesiumGS/cesium-native/issues/1071.

## 12. Not decided here

- **The three decisions** of section 9.
- **Public names:** every type sketch here is a working name; CS-102 settles names with packages (CS-975 B).
- **Blending between keyframe contents,** imagery keys or voxel steps: named as later options, not designed.
- **Weights and blending between glTF animations,** and inverse kinematics: no consumer asks yet.
- **Physics-driven motion** (CS-672's physics representation): outside this model until that design says what it writes.
- **The scene document's form of tracks and availability** (CS-1555's saved scene): it is a format others will write, and its own decision.
- **Costs** that need the pieces built: a time-dynamic tileset's prefetch, a playing clock's per-tick style work, voxel step blending. Each is "can't tell" until its build item measures it in Dyno.
- **The handbook:** no tab describes time-dynamic content or motion yet; item 8 or CS-652, whichever lands first, adds it.
