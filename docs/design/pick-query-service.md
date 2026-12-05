# Picking: one pick query service, one draw-slot ID space and an encode-only renderer seam (design, 2026-11-28)

**Status: committed by the owner, and built in steps.** The owner committed the direction through CS-1497 (restructure), CS-1499 (a promise per pick plus a picker handle), CS-1500 (a small window redrawn on demand, measured first) and CS-1501 (disabled and removed views settle at once). The four questions this note first raised are answered, all as recommended: CS-1540 (Q1), CS-1541 (Q2), CS-1542 (Q3) and CS-1543 (Q4), recorded under "The owner's answers", below, with CS-1574, CS-1578 and the owner's answer on CS-813 against CS-1541 ("Pair inside, stable outside"). CS-1498 holds all of CS-1442 until this lands. The owner narrowed WebGL 2 out of this design (CS-1574, 2026-11-29): its picks settle with `"unsupported"` for the whole of this plan, and its picking gets a design of its own (section 8). Each step in "The plan" becomes its own work item, with its own design check, tests and review (CS-1578).

**What this holds:** how picking should work, for CS-1503 in project CS-191. The normative part is "The design". "The plan" turns it into steps. "What folds in" gives each related item a disposition. Appendix A holds the facts about today's code, with file and line.

**Why.** CS-1442's three rounds each fixed what they were asked to fix, and each round's new code broke something somewhere else. Round 2 made every pick settle, and to do it Engine imported the renderer's settle helper and a readback was destroyed outside `destroyGpu`: two seam breaks that only the merge batch caught. The cause is that picking has no owner. A pick's life is spread over five places (the View queues it, the Engine schedules it, the render tick binds it, the renderer encodes, reads back and settles it, and the world and the identity table each turn its ID into a feature). Seven places settle a pick to nothing. Readbacks have two pools and four release paths. No module owns the ID space. So every lifecycle fix reaches across a seam.

**What it joins.**

- [lifetime-and-boundary.md](lifetime-and-boundary.md) (CS-1049): containment, handles, shared counted use, and one way each resource ends. A pick request is an operation contained by its view, a tick's retained draw table is counted use, and readbacks end through `destroyGpu`.
- CS-1469: every public asynchronous call settles, through one registry of pending operations. Picks are its first user.
- CS-1518: a host's placement graph. A pick names the content and the transform node it hangs under, and answers in any node's coordinates.
- CS-1441: the host's own key on each item (`SceneItem.id`).
- [semantic-metadata-and-picking.md](semantic-metadata-and-picking.md): what a pick returns (stable IDs, labels, keys), and what a pick means for points and splats.
- [ray-queries-where-they-run.md](ray-queries-where-they-run.md): rays on the CPU and the GPU.

**What it read.** Main at `6d14e77424` for the picking map, and at `ea30d85434` for the window pass, the ID target's readers and the custom shader's inputs. CS-1442's branch (`hitld/CS-1442-pick-hang`) at `5e26c96c32`, read only, with its three reviews. Paths are under `packages/core/src/` unless they start with `test/`, `docs/` or `examples/`.

## What a pick is

A pick answers one question: what did the user see at this point, in this view, on the tick they saw it? The answer is an identity the host can keep (its own key, or the engine's stable ID), a position, and the tick it describes. Rays, snapping and measurement ask the same question in another shape: a ray instead of a pixel, the nearest vertex instead of the nearest surface.

## The design

### 1. One owner: the pick query service

The pick query service lives in the scene tier, beside the spatial queries and the world (`scene/query/picks/`). It is the only code that creates, advances or settles a pick.

- **A pick is a request object** with one state at a time: queued, bound to a tick, encoded, mapping, then resolved, failed or canceled. The service holds every request in the pending-operations registry (CS-1469). A request settles exactly once, and only the service settles it.
- **Containment.** A request is contained by its view. The service keeps its per-view state in the view's own slot, not in a table keyed by the view (lifetime rule 5). Ending a view or the engine settles its requests through the service, never by reaching into the renderer.
- **Scheduling.** The service tells the Engine whether a view wants a tick for its picks. In a tick, it hands the renderer up to `PICKS_PER_TICK` requests per view (a constant, 4 to start), oldest first. The queue per view is bounded by `MAX_PENDING_PICKS` (64). A pick past the bound settles at once with the reason `"busy"`.
- **Latest wins.** A picker handle (section 6) holds at most one request. A new request on it settles the one before with the reason `"superseded"`, at once, whatever state it is in. A superseded readback that maps later is dropped.
- **An idle view.** While the on-demand loop is idle and the view's last image is current, the service asks for a pick-only tick. It encodes only the pick window (section 4), from the retained draw table, inside `destroys.begin()`/`end()` like any tick. This replaces `serveIdlePick` and its separate encoder.
- **Disabled and removed views (CS-1501).** A pick on a disabled view settles at once with the reason `"view-disabled"`. Disabling a view settles what it has queued the same way. Removing a view settles what it has with `"view-removed"`, and a pick made after that settles the same way at once. A view whose world ended (CS-1405) settles with `"no-world"`.
- **Failures.** A throw while encoding, a readback whose map rejects, a lost device or a throw while resolving each settle the request with the reason `"failed"`, and report once in `Engine.errors` with the kind `"pick"` (CS-1542). `EngineErrorKind` gains it in step 2, the first step that reports from the service, so no interim reports as `"frame"`, which stays for work the GPU rejected.
- **A backend that can't pick.** The device says whether it can answer picks, as a capability on `RenderDevice` (`canPick`). Where it can't, the service settles the request at once, without asking for a tick, with the reason `"unsupported"`, and reports nothing. The timing is the same everywhere: at once. That is WebGL 2 for the whole of this plan: every engine has a device (`Engine.device`, `scene/Engine.ts:436`), and a WebGL 2 engine's worlds are today's headless ones (`:1613-1617`). No pick waits forever and none answers `"nothing"` wrongly.

A seam test binds this. No code outside `scene/query/picks/` calls a pick request's resolver, and no code outside the renderer tier touches a pick readback. It fails naming the line, as the other seam tests do.

**The interim, from step 2 to step 3.** Step 2 makes the service the only settler before the seam call exists. Today's renderer path (`resolvePicks`) keeps encoding, mapping and merging, but each request it takes carries a narrow sink from the service, `complete(requestId, raw)` and `fail(requestId, error)`, in place of its resolvers. The renderer hands the raw words, depth and window sample to the sink, and the service builds the answer and settles. A readback whose map failed is destroyed through `destroyGpu` and not reused, from step 2 on (the seam CS-1442's round 2 broke). WebGL 2's own resolvers (`webgl2/device.ts:201-203`) go in step 2 as well: its device reports `canPick` false, so the service settles its picks. Step 3 replaces the sink with `encodePicks`' promise. So the seam test holds from step 2.

### 2. Picks answer about a tick

A pick names the tick it describes, and resolves against that tick's draw table.

- **Binding.** A request made while the view is idle binds to the tick the view last presented: the image the user sees, which the pick-only tick redraws. A request made while a tick is pending binds to the tick that encodes it: with `PICKS_PER_TICK`, the first tick with room for it. If the image stops being current before the pick-only tick runs (the camera, the world or a style changed), the request rebinds to the tick that encodes it, and its answer names that tick. An answer to a bound request carries the tick's number, its time and its camera record, so a host can tell which image it describes. A request settled before it was bound (`"unsupported"`, `"busy"`, `"outside"`, `"no-world"`, a disabled or removed view, a queued `"superseded"`, `"disposed"` or `"engine-ended"`) carries its reason and no tick (section 6). `"outside"` is checked at the call, against the view's CSS size then, and `"no-world"` settles at the call, or at once when the world ends while the request waits.
- **Slots held while ID reads are in flight.** Every GPU read that carries IDs counts: picks, and ray casts that fill hit slots (`query/drawBackend.ts:122-134` awaits `castRays`, then turns each slot into an ID). A draw removed after such a read was encoded keeps its slot (and, in step 1, its first-ID range) out of the free list, with the CPU part of its record (its item, content, transform node and identity source), until every read encoded before its removal has ended. A read ends once its slots are turned into identity, or when it fails, an aborted map included: the release goes in a `finally` around both, not in the success path of the map, since today's `whenMapped` (`render/view/picks.ts:55-61`) swallows an `AbortError`, and a ray's slots are turned into IDs only after `castRays` returns (`query/drawBackend.ts:133-134`). In step 1 the renderer's own path and the ray backend take and release the reads; from step 2 picks do so through the service. This is the same rule as `destroyGpu`'s deferred destruction, for slots instead of buffers. So the slot a readback names always means the draw that held it on that tick. A draw unloaded before the readback maps still resolves to its identity, marked as no longer live, and never to whatever took its slot.
- **What is held.** Only the records of draws removed while ID reads are in flight: rare, and bounded by the reads in flight. Nothing is copied per tick.

### 3. One ID space: draw slots

The world's draw table is already a slot table, with slots reused and handles tagged by generation (`DrawHandle`, `scene/world/types.ts:350-357`). That table becomes the one ID space. It lands in two parts, so that each step keeps main working.

- **On the CPU first (step 1).** The service and the world name a hit by (slot, local feature, instance). While the full-screen 32-bit target is still the pick source, the GPU keeps writing today's word: the draw's first global ID plus its local feature. One map in the world, from a first ID to its slot, turns that word into the pair, and it is the only reader of the word. The identity table's own ranges keyed by first ID (`at` in `scene/identity.ts:1830-1846`, and its reverse index storing `entry.first + local`, `:1542`, `:1706`) move onto that map in step 1, keyed by (slot, local feature), so they follow its reuse exactly. The first-ID ranges are reused after section 2's hold, first fit from a free list, so the word doesn't wrap in a long session. If the live ranges ever fill 32 bits, the draw is drawn without pick IDs and that is reported once in `Engine.errors`, never a silent collision.
- **On the GPU (step 4b).** Once the window is the only pick source, the GPU writes the draw slot and the draw-local feature as two words, plus the instance. Nothing adds a first ID any more. `nextFeatureId`, the first-ID ranges and their map, the range arrays `featureRangeFirst` and `featureRangeDraw`, `drawFeatureFirst` and the identity table's separate ranges all go (CS-1472). A draw costs one slot, however large the feature table it declares.
- **Reuse.** Slots are reused first in, first out, after the hold in section 2. The slot index never wraps, and its high-water mark is the most draws live at once, plus those held.
- **Pair inside, stable outside** (the owner, on CS-813 against CS-1541). The ID pass writes the (slot, feature) pair, as CS-1541 says, and GPU-side host code (a custom shader's `FragmentInput`, a post stage's pair product) reads it. Every CPU-side API takes and returns stable IDs: picks, queries, selections and styling. For a host's set of stable IDs, the engine binds that set's pairs on the GPU for the tick it draws, from the reverse index as draws load and unload, so a selection or a style outlives slot reuse. No pair reaches host code, and no public answer carries one. A stable ID is a hash of its key (`scene/identity.ts:5-21`), not of a slot, so it never changes meaning when a slot is reused.
- **Twins.** A twin's record carries its source's first feature ID today, so a pick in a twin resolves to the source (`scene/world/variants.ts:29-33`). From step 4b, when the GPU writes the twin's own slot, `identityAt` maps a twin's slot to its source's identity, so the answer stays the same.
- **Identity for the one hit only.** `World.identityAt(slot, feature, instance)` replaces `World.feature` (`scene/World.ts:1884-1924`) and `labelsOfSlot` (`scene/pick.ts:216`), so a slot is resolved to its draw once, not twice. It computes the stable ID, the key, the labels and the name for that one feature, from the draw's identity source, and caches it by source and row. No pick computes identity for a table: that removes the cause of CS-1442's hang by construction, since no pick touches more than one row. The stable-ID image (section 4) does build per-draw tables, within its budget and only while something reads it.
- **The reverse index.** What maps a stable ID to the slots that draw it keeps, for each ID, a set of slots with constant-time removal (a swap with the last entry, each slot knowing its position). Unregistering a name drawn by K draws costs K, not K² (CS-1475).
- **Rays name the same pair.** In step 1 the ray backends map `raycast.slang`'s 32-bit hit word through the same first-ID map. In step 4b the kernel writes the pair itself. Either way they turn it into identity through `identityAt`.
- **Custom shaders and post stages** read today's global ID (`FragmentInput.featureId`, `postIdAt`). From step 4b they read the pair instead (CS-1541): a custom shader's `FragmentInput` gives the draw slot and the draw-local feature (`draw` and `feature`, both already known to the fragment stage, so this costs nothing), and `postIdAt` returns the same pair. `examples/csg/look.ts` stops subtracting a first ID and reads the feature. See section 4 for the post stage's product.

### 4. The ID pass: a small window on demand (CS-1500)

A pick draws its own small window around the pixel, on demand, from the bound tick's draw table, with wide IDs. That pass exists today: the pick variant (`render/view/pickDomain.ts`, `shaders/surface.slang` "the pick variant") already redraws a `PICK_SIZE`-square window (3 pixels) into an `rgba32uint` target (draw, feature, triangle, instance), an `rgba32float` target (barycentrics, or a patch draw's face coordinates) and a `depth32float` depth. It runs today only for `pickPoint` and for a globe placed across a curvilinear map.

The design makes it the only ID pass.

- **The tick's own variant.** The window draws each draw with the pipeline variant its bound tick drew it with: the same linked custom shader (so its discards apply), the same clips and section caps, the same style (so a collapsed feature is collapsed), the same curvilinear placement and terrain clips. Only its outputs differ. What the window sees is what the image showed.
- **Culled to the window.** Its draws are culled by their bounds against the window's narrow frustum, as the variant pass is today (`writePickBlock`'s planes over `World.pickBundle`), so a pick's cost follows what is under the pixel, not the scene.

- **Wide IDs.** The window writes 32 bits each of slot, local feature, triangle and instance, where today's full-screen target holds 32 bits in all (`rg16uint`). The two targets use 32 bytes a sample, WebGPU's default `maxColorAttachmentBytesPerSample`, so nothing is added to them. The generation isn't needed on the GPU, because of section 2's hold.
- **Every pick gets the exact point.** The triangle and its barycentrics give the content's own point on the CPU, in float64 (`scene/pickDomain.ts`, as `pickPoint` does now). Depth stays only for surfaces without triangles (points, splats). This is likely to address CS-1464's depth-short positions, which stays its own item to confirm.
- **Translucent and pickable.** The window draws every pickable draw, opaque and translucent, with a depth test, so the nearest pickable surface wins whatever its opacity. Today an item with opacity below 1 isn't picked (`scene/SceneItem.ts:66`). A new `SceneItemOptions.pickable` decides instead, separate from opacity. It defaults to true at any opacity above 0 (CS-1543), and a host makes a ghosted item unpickable with `pickable: false`. An item at opacity 0 isn't drawn and isn't picked, whatever `pickable` says. Terrain's `pickThrough` regions keep their meaning (`globe/Globe.ts:70`). The CPU stand-in for translucent terrain (`Globe.stoppingTerrainHit`) goes, since the window draws translucent terrain itself.
- **"Hidden by a style."** A feature a style hides (`FeatureStyle`'s `show`) is collapsed in the vertex stage, so it doesn't occlude and isn't seen. To report the reason `"hidden"`, the window is drawn a second time with hidden features kept and flagged, depth only plus one word at the center. When the first draw finds nothing and the second finds a hidden feature, the reason is `"hidden"`. `PickOptions.reportHidden` turns it on or off; the measurement in step 4a sets its default, and says whether a picker for hover should skip the second draw.
- **Sizes.** A point or drill pick's window is `PICK_SIZE` (3 pixels) on a side. A drill peels it at most `MAX_DRILL_LAYERS` times (16), each peel's depth floor the last layer's. A rectangle's window is the rectangle, at most `MAX_PICK_RECT` (256) CSS pixels on a side and read at one sample per CSS pixel, with the ID target only: no domain target, no hidden draw. Point and drill targets and readbacks are pooled at their largest size (16 layers of a 3-pixel window, a few kilobytes). A rectangle's targets and readback (up to 1 MiB) are allocated per pick and end through `destroyGpu` once mapped.
- **The always-on target goes.** The full-screen, multisampled `featureId.msaa` target (`render/view/viewFrame.ts:205-211`) is written every tick today, for picks. With the window, nothing writes it on ticks without a reader. Two ID products take its place, each a view's render product of the kind CS-813 hands out, allocated and written only while something reads it:
  - **the pair product** (CS-1541): a post stage that declares `reads: ["ids"]` gets (draw slot, draw-local feature) per pixel, valid for its tick only, since a slot is reused;
  - **the stable-ID image** (CS-813's answer): the feature's 64-bit stable ID per pixel, as two u32 words, low word first, so a little-endian `BigUint64Array` reads `StableId`'s `h2 << 32 | h1` (`scene/identity.ts:16-19`); 0 is none (`:20-21`). The instance's ID is a channel of its own, with CS-961 and CS-813. It serves a host stage or an export. It carries hashes, never key values: a key above 2⁵³ reaches it only through the hash of its exact-digit text (`scene/identity.ts:1645`), so nothing is lost to float64. It is built from per-draw tables of the stable IDs of the features each draw's vertices use, made only while something reads the image, within a per-tick budget; a pixel whose draw's table isn't ready yet reads 0, and the product says how complete it is.
  - **Their lifetime.** Each product's target, the stable-ID image's per-draw table buffers and an export's readback end through `destroyGpu` when the last reader goes. A per-draw table belongs to its draw, keyed by the generation-tagged draw handle, not by the slot, so a reused slot reads the new draw's table, or 0 until it is ready, never the old draw's.

  A host stage that highlights what was picked matches the stable-ID image against the pick's `id`, or gives its stage a set of stable IDs, whose pairs the engine binds on the GPU for the tick it draws, beside that tick's pair product. The pairs never come back to the CPU. The engine implements no outline, emphasis or highlight effect: those are host-supplied code, and the engine only offers the IDs on request.
- **Measured first.** Step 4a builds the window path behind an internal switch, then measures it in Dyno. With the switch on, the opaque pass also stops writing the full-screen target while no post stage reads IDs, so the measurement's arms differ in that cost. Step 4b removes the always-on target only past the measurement's gate. See "The measurement".

### 5. The renderer seam: encode and read back only

The renderer gets one seam call for picks, on WebGPU:

```ts
interface RenderDevice {
  /** Whether this device answers picks; the service settles at once with "unsupported" where it doesn't. */
  readonly canPick: boolean;
  /**
   * Encodes the pick windows for this tick's requests, into this tick's
   * command buffer, and returns their raw words once mapped. It never
   * settles a pick, and never ends a scene node.
   */
  encodePicks(tick: TickId, requests: readonly PickWindowRequest[]): PickReadback;
}

interface PickReadback {
  /** One `RawPickWords` per request, in order; rejects if the map fails. */
  readonly mapped: Promise<readonly RawPickWords[]>;
}
```

- `PickWindowRequest` holds the window's center in device pixels, its size (1 for a point, larger for a rectangle, section 6), the layers to peel (1, or more for a drill pick), and whether to draw the hidden pass.
- `RawPickWords` holds, per pixel and layer, the slot, local feature, triangle, instance, the domain values and the depth. Nothing in it is identity.
- The readback pool, its buffers and the window's targets live in the renderer tier. They end only through `destroyGpu`. A buffer whose map failed is destroyed through `destroyGpu` and not reused. The service awaits `mapped`, and turns a rejection into `"failed"`.
- WebGPU's device implements `encodePicks` from step 3. WebGL 2's reports `canPick` false and never receives a request.
- `servePicks`, `ViewRenderer.rendered` as a pick signal, `serveIdlePick`, `frame.pick`, `View.pendingPicks` and `pickPass`'s graph node go. The window pass gets its own view block (a separate buffer), so it never copies over the view's block and nothing needs restoring (CS-1442's Minor 2).
- `SEAM_EDGES` (`test/importBoundary.test.ts`) gains no Engine edge into the renderer, and `gpuDestroySeam`'s allowlist stays empty.

**As built in step 3 (CS-1608).** The seam is `encodePicks(view, requests): readonly PickReadback[]`: it names the view, the tick is the one the next `render` encodes, and each request has its own readback (`mapped: Promise<RawPickWords>`), so one failed encode or map fails one pick and not its tick's others. The device queues the requests; `render` encodes them in its one submission (a view that draws, in its frame; one that doesn't, from its last image), and a `render` with an empty `targets` is a tick of picks only, inside `destroys.begin()` and `end()`. A tick that throws, or whose submission is rejected, rejects what it queued or encoded. `RawPickWords` is today's word, depth and window sample, with the context the renderer kept of the tick. The candidate records, the hidden word and their buffer sizes arrive with the window (step 4a), which adds them to `RawPickWords` and the readback pool. The window pass's own view block is built in CS-1667 (below), and `ViewRenderer.rendered` stays, since the Engine asks it whether a view has a last image to pick from.

**The window's own view block (CS-1667).** `RenderContext` holds a second view block, `pickViewBuffer`, and `pickViewBindGroup`, the view group with that buffer at binding 0 and every other binding shared (the clip table included). `encodeDomainPick` stages the window's block (the view's last block with the window's planes and the window, `writePickBlock`) and copies it there; the pass's cull takes the group through `World.encodeCull`'s `viewGroup`, and the pick bundles (plain and clipped) are recorded over it, since a render bundle bakes its bind group. Nothing is copied over `currentViewBuffer`, so the restore after the pass, and its `inTick` flag, are gone: a pick's camera and window come from the request's pixel and the view's last block alone, in a tick or out of one. The pass still copies the view's clip table into the shared `currentClipBuffer`, which the view's own passes write anew each tick.

### 6. The host API (CS-1499)

```ts
// One pick: CSS pixels relative to the view's top-left, a promise out, cancelable.
view.pick(x: number, y: number, options?: PickOptions): Promise<PickAnswer>;

// Hover: latest wins. A picker takes no signal; dispose() ends it.
const picker = view.picker(options?: Omit<PickOptions, "signal">);
picker.at(x, y): Promise<PickAnswer>; // settles the one before with "superseded"
picker.dispose();                       // settles the one it holds with "disposed"

// Batch variants of the same request.
view.pickRect(rect: PickRect, options?: Omit<PickOptions, "reportHidden">): Promise<PickAnswers>;
view.drill(x, y, options?: PickOptions & { readonly max?: number }): Promise<PickAnswers>;

interface PickOptions {
  /** Aborting it rejects the request with the signal's reason. */
  readonly signal?: AbortSignal;
  /** Answer `position` and `camera` in this transform node's coordinates (CS-1518). */
  readonly in?: TransformHandle;
  /** Draw the window a second time to tell "hidden" from "nothing" (section 4). */
  readonly reportHidden?: boolean;
}

/** A rectangle in CSS pixels relative to the view's top-left. */
interface PickRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The tick a request was bound to: the image it describes. */
interface PickBound {
  readonly tick: number;
  readonly time: { readonly seconds: number };
  /** The camera at that tick, in the coordinates `position` is in. */
  readonly camera: CameraRecord;
}

/** A hit, always about a tick. */
interface PickHitAnswer {
  readonly hit: PickHit;
  readonly reason?: undefined;
  readonly bound: PickBound;
}

/** No hit, with its reason; `bound` only when the request was bound to a tick first. */
interface PickMissAnswer {
  readonly hit?: undefined;
  readonly reason: PickMissReason;
  readonly bound?: PickBound;
}

type PickAnswer = PickHitAnswer | PickMissAnswer;

/** One hit of a rectangle or a drill, with where it is. */
interface PickHitAt {
  readonly hit: PickHit;
  /** The centers of the pixels it covers, as (x, y) pairs in CSS pixels relative to the view's top-left; a drill's is its one pixel. */
  readonly pixels: Float32Array;
  /** A drill's layer: 0 is nearest. Undefined for a rectangle. */
  readonly layer?: number;
}

/** A rectangle's or a drill's answer: at least one hit about one tick, or none with a reason. */
type PickAnswers =
  | { readonly hits: readonly [PickHitAt, ...PickHitAt[]]; readonly reason?: undefined; readonly bound: PickBound }
  | { readonly hits: readonly []; readonly reason: PickMissReason; readonly bound?: PickBound };

/** What was hit, under the rule below. Step 5 settles the fields; its notes hold the candidates. */
interface PickHit {
  readonly id: StableId;
  readonly key: StableKey;
  /** Where the hit is: the body anchor's coordinates, or `in`'s; m, float64. */
  readonly position: Float64Array;
  /** The content's own point, from the bound tick. */
  readonly point: ContentPoint;
  /** Whether its draw was still in the world when the readback mapped. */
  readonly live: boolean;
  // …and the identity, the item, the content, the node, the instance and what
  // stands for the draw, each a plain value or a page-side handle (step 5).
}

/** Where a hit is in its content: render space and the hit's anchor, plain values and handles. */
interface ContentPoint {
  readonly position: Float64Array;
  readonly anchorPosition: Float64Array;
  // …the render root, the anchor, the route, the domain, the true and drawn
  // points and their accuracy, and the camera's pose (step 5).
}

type PickMissReason =
  | "nothing"        // nothing pickable drawn there (the sky, empty space)
  | "hidden"         // a feature a style hides is there
  | "outside"        // the point is outside the view
  | "view-disabled"
  | "view-removed"
  | "no-world"       // the view has no world (CS-1405)
  | "superseded"     // a picker's later request replaced it
  | "disposed"       // its picker was disposed
  | "busy"           // the view's queue was full
  | "failed"         // reported in Engine.errors
  | "unsupported"    // this engine's backend can't answer picks
  | "engine-ended";  // the engine ended
```

- **Relative to the view's top-left, as today; in CSS pixels, where today's are device pixels** (Appendix A). A host that has a pointer event subtracts the view's `pixelRect()` itself, as `GlobeController` does now (`scene/GlobeController.ts:1016-1017`). The service converts to device pixels with the bound tick's pixel ratio. Fractional pixels are allowed. Each caller's own conversion (`Viewer.ts`, crs `pick.ts`) goes.
- **One answer for every pick, no `want`.** Every pick reads the triangle and its barycentrics (section 4) and computes identity for its one hit (section 3), so every `PickHit` carries the identity, the position and the content's own point. That replaces `pick`, `pickPosition` and `pickPoint` with one call. crs's `pickInFrame` then makes one request, not two that can land on different ticks.
- **One rule for what an answer holds** (the owner, 2026-11-29: "Rule now, fields at step 5"). It holds the place of a field-by-field list, which three review rounds in a row found an engine object slipping through:
  - **An answer holds only plain values:** numbers, strings, booleans, bigints (stable IDs), typed arrays, and records and arrays of these.
  - **Every engine object it names crosses as a generation-tagged, page-side handle.** That covers the item, the content, the transform node, the anchor and the body; every frame key (the render root, a point's frame, a camera record's reference frame), since a frames `Frame` holds a function (`packages/frames/src/Frame.ts:39-42`) and a transform's key holds the `World` (`scene/world/types.ts:428-431`); a route, whose curvilinear maps hold closures (`camera/route.ts:376`); and what stands for the draw: its placement at the bound tick and its tile, which the frames interpreter and crs read (a dual position between a draw's ends, a design placement through `placements(draw)`, and `pickDesign`'s tile and item). A stale handle resolves to nothing, never to what took its place.
  - **No pair reaches host code** (section 3): no public API, on either thread, hands a host a (slot, feature) pair. The engine's own readbacks and `identityAt` use pairs inside the engine.

  The thread protocol classes `Route`, `FrameKey` and `CurvilinearMap` as `type` (`test/registry/threadProtocol/names/core-type.ts:27`, `:64`, `:86`), so its table can't catch a break of the rule; step 5's structured-clone test can.
- **One camera record.** It is in `bound`. The content's point keeps a pose, the same camera in the hit anchor's coordinates, for projecting into the same tick.
- **What the fields are** is step 5's design check, under the rule, with the candidates in its notes: what `PickHit` and `ContentPoint` hold, and what each consumer of today's `CorePick` takes.
- **The coordinates.** Without `in`, `position` and `camera` are in the body anchor's coordinates (Earth-fixed for the Earth), or the render root's while the view has no body anchor, as `pickPosition` answers today (`scene/View.ts:141-155`). With `in`, both are in that transform node's coordinates. `point` doesn't follow `in`: it stays in render space and the hit draw's anchor, as `pickPoint` answers today (`scene/pick.ts`).
- **Stable IDs out.** A hit names its feature by stable ID and key, and its instance by stable ID, never by a pair. A host that keeps what was picked keeps the stable ID or its key; a selection or a style takes a set of them (section 3).
- **The tick in one place.** Every answer that was bound carries `bound`: a hit always, a miss when it was bound before it settled. A host that logs which image an answer describes reads `answer.bound?.tick`.
- **How a request settles.** Every request settles. CS-1540 first answered that only the caller's own signal rejects; CS-1865 (2026-12-05) reversed that for teardown, so now (as `pickValue` in `scene/query/picks/pickService.ts` does):
  - the caller's own `signal` rejects with its reason, as `fetch` does (CS-1540); a signal already aborted rejects at once, and nothing is queued;
  - a request whose view is removed (`"view-removed"`), whose world ended (`"no-world"`) or whose engine ended (`"engine-ended"`) rejects with an `AbortError` (`DOMException`), like every other async call a teardown ends (the lifetime design's rule 1, CS-1469). Callers test `error.name === "AbortError"`, never the message. `World.castRays` rejects the same way when its world ends, and `Clamp.whenSettled` when its clamp is removed or its engine ends;
  - an argument the call can't take throws a `RangeError` synchronously, before any request exists: a rectangle past `MAX_PICK_RECT` CSS pixels on a side (256), a drill `max` above `MAX_DRILL_LAYERS` (16) or below 1, or coordinates that aren't finite. The bound is in CSS pixels, so the check needs no pixel ratio.

  Every other ending resolves, and a pick that finds nothing resolves to `undefined`: a picker's later request (`"superseded"`), a host's own `dispose()` (`"disposed"`), a disabled view, a full queue, a failure and `"unsupported"`. So hover gives a host nothing to catch, and only teardown needs a handler.
- **`"unsupported"` stays a reason after this plan:** WebGL 2 answers with it until its own design lands (section 8).
- **The picker.** It holds at most one request. `at` settles the one before with `"superseded"`. `dispose()` settles the one it holds at once with `"disposed"`, and a later `at` on it settles at once with `"disposed"`. Both resolve, since only a signal rejects.
- **Bounds.** A drill peels at most `MAX_DRILL_LAYERS` layers (16; `max` defaults to it). A rectangle is at most 256 CSS pixels on a side, and its window reads one sample at each CSS pixel's center, so it stays at most 256 samples on a side whatever the pixel ratio. Both are constants, so every loop on the path is bounded.
- **Workers.** The thread protocol lists `pick`, `pickRect`, `drill` and the picker's `at` as `query` members, the picker as a `handle`, and `dispose` as a `command`. An answer crosses under the rule above: plain values cloned, engine objects as the façade's page-side handles. The façade checks a call's bounds on the page side, so the `RangeError` is still synchronous. An `AbortSignal` can't cross to a worker, so it stays on the page side. A signal already aborted rejects there, and the façade sends nothing. Otherwise the façade listens to it, sends a `cancel` naming the request, and rejects with the signal's reason; the worker's service settles the request and drops its readback's words, while the readback still ends at its map and releases the hold (section 2). An answer that arrives after the façade rejected for a `cancel` is dropped. The façade settles a picker's requests on the page side: on a new `at`, the earlier one with `"superseded"`, and on `dispose`, the held one with `"disposed"`, each at once; it drops the worker's late answer for either, as after a `cancel`. When the worker or its engine ends, the façade resolves every answer it still waits on with `"engine-ended"` and disposes every picker; a later `at` on such a picker settles at once with `"engine-ended"`.
- **Callers that coalesce for themselves** move to the picker in step 5: `GlobeController`'s pick on every pointer move with its generation counter (`scene/GlobeController.ts:1011-1017`), `Viewer.ts`'s pixel conversion, `examples/design-globe/cursor.ts`'s coalescing, and csg's picks at seven offsets around the cursor per hover, center first (`examples/csg/main.ts:921-929`), which become one small rectangle request. `PickAnswers` lists each hit with the pixels it covers, so csg keeps its center-first rule by taking the hit nearest the center.
- **In steps 2 to 4b,** the public methods keep their signatures, and every reason resolves `undefined` as today, except the three teardown reasons, which reject with an `AbortError` (CS-1865). Step 5 exposes `PickAnswer` and the reasons.
- The current methods (`pick`, `pickPosition`, `pickPoint`) are replaced, not kept beside it: the engine is pre-alpha, and there is no host compatibility to keep yet.

### 7. One rule for which hit wins

GPU picks, rays, snapping and measurement answer "what is here" through one query path, with one rule.

- **The rule.** Of the pickable, shown surfaces along the pixel's ray (or the ray), the nearest wins. Surfaces within a tolerance of the nearest distance are tied, and ties go to the lowest slot, then, within one draw, the lowest local feature, then the lowest instance. Points and splats follow semantic-metadata-and-picking.md's rule for them, inside the same path.
- **What the tolerance covers, and no more.** It is 4 ulps of the float32 distance along the ray, computed in eye-relative coordinates: about 4.8 parts in 10 million of the distance (4 µm at 10 m, 4 m at 10,000 km). That bounds the difference between surfaces made from the same vertices through the same arithmetic, such as coplanar faces of two features. It doesn't make two different computations agree: the window's interpolated distance and a ray's intersection can put a near-tie on different sides of it. So the window and rays share the rule and the tolerance, not a promise of the same ties.
- **Shared edges.** At a shared edge the rasterization rules give each sample to exactly one triangle, so the window never holds both fragments, and its answer is the triangle that owns the sample. A ray through the edge can hit both, and the rule breaks that tie.
- **On the GPU,** the window works in two draws, as the ray kernel works in two passes (`shaders/raycast.slang:124-126`, `:213-221`). The first draw keeps the nearest fragment at the pixel through its depth test. The second binds that depth as a read-only depth attachment and as a texture, and gates in depth space: the vertex stage is the same variant and the position is `@invariant`, so a fragment's depth is bit-identical in both draws, and the second draw compares its own depth against the first draw's at that sample. The gate is as wide as the distance tolerance at that depth, or wider. Each fragment inside it appends a candidate to a small list in a storage buffer, through a storage atomic counter, at most `MAX_PICK_CANDIDATES` (16, a constant), and records its own eye-relative distance. Like the ray kernel (`:237`), the second draw also keeps an atomic min of the slot, so on overflow (more than 16 candidates) the lowest slot still wins, with the lowest recorded feature within it. A candidate's record holds the slot, local feature, triangle and instance, the domain values (four floats, which a patch draw's (u, v) and corner need) and the distance: nine words, padded to twelve (48 bytes). The CPU then applies the 4-ulp rule among the candidates' own distances, in the same function as for rays. So ties between coplanar faces don't depend on raster order. The candidate draw covers the center pixel of a point or drill pick, and each drill layer gets its own; a rectangle keeps each pixel's depth-test winner, so its ties follow raster order. Today the pick pass keeps whichever fragment its depth test passes first, and rays take the lowest slot, which can differ.
- **Two backends.** The GPU window and GPU rays are one backend. CPU geometry is the other: a ray against the retained meshes, in float64, for refinement and for use in Node tests on the fake GPU. Whether it answers WebGL 2 picks is section 8's design. Both return the same raw hit (slot, feature, instance, triangle, barycentrics, distance), and the rule and `identityAt` are shared, in `scene/query/hitRule.ts`.
- **Consumers.** `castRays` resolves through the rule. crs's `ClientSnapService` takes one pick and its `point`, then refines with the CPU backend. Measurement takes `PickHit`. Line of sight stays on `castRays`.

### 8. WebGL 2: out of this design

The owner narrowed WebGL 2 out (2026-11-29). Today's WebGL 2 device draws no content yet (`webgl2/device.ts:1-7`, `:56-60`; CS-36), so its pick window can't draw each draw's variant until CS-36 to CS-39 land (first draws, the globe, lighting and instancing, styles and warps). Its picks settle at once with `"unsupported"` for the whole of this plan, from step 2.

WebGL 2 picking gets a design of its own after CS-36 to CS-39. That design inherits from this one:

- the slot space and its hold, `identityAt` and the identity it returns;
- the pick query service, its reasons and the host API (section 6);
- the seam: `canPick`, `encodePicks` and `RawPickWords`;
- the rule that the window draws its tick's variant (section 4);
- the rule for which hit wins and its tolerance, which don't promise the same ties as WebGPU (section 7).

Its inputs, from this note's earlier rounds: WebGL 2 has render targets only, with no storage buffers, atomics or compute; depth can't be read back; an `RGBA32F` attachment needs `EXT_color_buffer_float`, so float values go into `RGBA32UI` targets as bits, and one such target is too small for the four domain values plus the distance; at least four draw buffers are guaranteed; and WebGL 2's probe deletes its own objects (`webgl2/probe.ts:188-190`), which a destroy seam for `gl.delete*` must name.

## The measurement (CS-1500)

Planned here and run in step 4a, through Dyno only, with its run IDs cited in that step's report.

- **Arms.** A: today's path (the always-on target and its pick pass). B: the window path, behind the internal switch, on the same commit. Then B's costlier shapes, each its own arm: B with the hidden second draw, B with a drill of 16 peels, and B with a 256-pixel rectangle.
- **A new instrument.** Dyno's suite gains a pick scene and a metric, `pickMs`: from the request to its settling, at the 50th and 95th percentiles. The scene runs single picks on an idle view, single picks while the view renders, and a hover sequence of 60 picks through a picker, on a tileset with a large feature table (synthetic) and on a dense city scene.
- **What it says.** The primary metric is `gpuP50` on ticks without a pick (B is expected lower, since with its switch on the opaque pass stops writing the full-screen ID target). Guardrails are `pickMsP95`, `cpuP50` and `settleMs`. Run it on a quiet machine, with the Lab's parity suites for the rendering change:

  ```text
  dyno measure start suite --tier pick --engines 2.0 --primary gpuP50 --guardrails pickMsP95,cpuP50,settleMs --hypothesis "…"
  ```

  - The pick tier runs pick-table and pick-city with the pick-orbit scenario.
  - The orbit itself makes no picks, so `gpuP50` is the cost of ticks without a pick.
  - `pickMs` is the p50 over all three sequences, and `pickMsP95` the p95.
  - Arm B is `2.0+tune.pick.window=true`, which has no effect until CS-1919.
- **The gate.** Step 4b goes ahead if B's `pickMsP95` is within one tick of A's, and its per-tick cost is no higher. If not, 4a still merges (its switch stays off), and the result goes to the owner as a decision item that 4b then `needs`, with CS-1500's options B (a 64-bit always-on target) and C (the 32-bit target with reused slots) beside it. The arms for hidden, drill and rectangle set whether a picker skips the hidden draw, and confirm the bounds; they don't gate 4b.

## The plan

Each step is a work item in project CS-191, filed by the main session. Each writes the tests for the code it builds, with fake timers, fixtures and the fake GPU, and updates its handbook tab. A step that changes rendering runs the Lab's parity suites.

Each step's item begins with a design check against the code at that point (the owner, CS-1578). The notes in the last column are inputs to that check, risks the note's reviews found, not settled answers.

| # | Step | Builds | Needs | Notes for the step's design check |
| --- | --- | --- | --- | --- |
| 1 | One ID space on the CPU, identity for one hit | The slot space; the hold, counting every GPU read that carries IDs (picks and ray casts), released once its slots are turned into identity, or when it fails; `identityAt`, replacing `World.feature` and `labelsOfSlot`; the reverse index; the first-ID map, the only reader of the 32-bit word, with the identity table's ranges on it and first-ID ranges reused after the hold. CPU only: no shader, no public type | none | Removes the cause of CS-1442's hang; its test (3000 primitives, keys above 2⁵³) lands here. No shader and no 64-bit target: the full-screen target stays the pick source until 4b (CS-1500). The hold must cover ray casts: `query/drawBackend.ts:122-134` awaits `castRays`, then `idOfSlot`; today a removed range is never reused, so a late hit names nothing (`scene/identity.ts:1848`). Release on aborted maps too: `whenMapped` swallows `AbortError` (`render/view/picks.ts:55-61`). The identity table reads the word itself: `at` (`scene/identity.ts:1830-1846`), the reverse index's `entry.first + local` (`:1542`, `:1706`). The "no longer live" row checks `identityAt`'s record, not `PickHit` (a step 5 type). A read ends once its slots are turned into identity, not at its map: the ray readback's `finally` sits inside `castRays` (`scene/world/rays.ts:384-398`), and `idOfSlot` runs after it (`query/drawBackend.ts:133-134`). |
| 2 | The pick query service | The registry's core (CS-1469's mechanism); requests, states and reasons; scheduling, bounds and latest wins; disabled, removed and ended views; `RenderDevice.canPick`, with WebGL 2 settling at once with `"unsupported"`; the interim sink, so the service is the only settler; failed maps through `destroyGpu`; the seam test; `"pick"` in `EngineErrorKind`, with `api/surface.txt` rerun and a changeset | 1, CS-1469's contract | CS-1442 (the host's hang) closes when this step lands, with step 1's test: it is the first step that settles picks through the service. WebGL 2's resolvers (`webgl2/device.ts:201-203`) sit outside the service, so the seam test fails there unless this step removes them. The sink replaces the renderer's resolvers in `resolvePicks` (CS-1442's branch `render/view/picks.ts:491-571`); the map-rejects and lost-device rows run through it. A failed map's readback ends through `destroyGpu`, never directly: the break in CS-1442's round 2 (branch `picks.ts:81-96`). No Engine import of the renderer's pick code (`SEAM_EDGES`, `test/importBoundary.test.ts:1209-1232`). `"pick"` changes a public union (`gpu/EngineErrors.ts:14-21`). The seam test's "no readback outside the renderer tier" must be scoped to pick readbacks: rays (`scene/world/rays.ts:384`), patches (`scene/world/patches.ts:275`) and render targets (`scene/renderTarget.ts:273`) read back in the scene tier. |
| 3 | The encode-only seam | `RenderDevice.encodePicks` over today's passes on WebGPU; the readback pool in the renderer tier; the pick-only tick for idle views; the sink, `servePicks`, `serveIdlePick`, `frame.pick` and `pendingPicks` go | 2 | The pick-only tick runs inside `destroys.begin()`/`end()`, since `servePicks` runs outside them today (CS-1442's Minor 1). The window gets its own view block, so nothing is copied over the view's (Minor 2; built in CS-1667). Rerun step 2's map and device rows against `encodePicks`. `gpuDestroySeam`'s allowlist stays empty (`test/gpuDestroySeam.test.ts:8-27`). The seam types (section 5): `PickWindowRequest` names no view, while `RenderDevice` serves every view, so name the view or put the call on `ViewRenderer`; say whether `encodePicks` runs before `RenderDevice.render`, the tick's one submission (`scene/renderSeam.ts:44-49`), or `RenderTick` carries the requests; `RawPickWords` must carry the candidate records and the hidden word; the pooled sizes leave out the candidate buffers (about 12 KiB for a 16-layer drill). |
| 4a | The window behind a switch, measured | The window as an internal path for every pick: the tick's variant, culled to the window, candidates and the tie rule, translucent draws, the hidden draw, drill peels and rectangle sizes; with the switch on, the opaque pass stops writing the full-screen target while no stage reads IDs; the Dyno measurement with its arms. The switch stays off | 3 | Arm B must stop writing `featureId.msaa` (`render/view/viewFrame.ts:205-211`), or the primary metric can't differ between the arms. Shared edges: each sample belongs to one triangle, so the shared-edge row is for rays only; the coplanar row is for both. The 4-ulp tolerance bounds only surfaces from the same vertices through the same arithmetic, in eye-relative coordinates; the window's and a ray's distances are different computations (section 7). The candidate list uses storage atomics, as `shaders/raycast.slang:221-232` does, and its record holds the four domain floats of `PickOut.domain` (`shaders/surface.slang`) plus the distance. The window must draw its tick's variant (custom shader discards, clips, style collapse, curvilinear placement) and cull by bounds (`writePickBlock`, `World.pickBundle`). Arms: hidden, a 16-peel drill, a 256-pixel rectangle. If the gate fails, file a decision that 4b needs. The depth-space gate (section 7) rests on `@invariant` positions and the same vertex variant in both draws; check that the window's pipelines keep that. A drill peel whose floor is the last layer's depth can skip a coplanar second feature unless the peel steps past the gate, not past the depth. Overflow: the slot and feature are separate words, so the atomic min is of the slot only, and past 16 candidates the lowest slot's fragment may not be recorded (the ray kernel's min holds one combined word, `shaders/raycast.slang:221-237`); either a third gated draw records the min slot's fragments, or the CPU takes the lowest recorded slot and the ties follow raster order. The second draw's depth compare isn't the first's: under reverse-Z (`math/mat4.ts:147-150`) the first is "greater", so the second uses "always" with the gate in the shader, or a test that admits fragments up to the gate behind; the gate's direction follows reverse-Z; the window stays single sample, so the depth is a `texture_depth_2d` read at the fragment's pixel. |
| 4b | The window as the only ID pass | Past the gate: the switch goes, and the always-on target with it; the GPU writes (slot, local feature) in every pass and in rays; `identityAt` maps a twin's slot to its source; `FragmentInput.draw` and `feature`; `postIdAt` and the pair product, and the stable-ID image, each while something reads it; `SceneItemOptions.pickable`; the first-ID ranges and map go. `api/surface.txt` rerun and a changeset | 4a, and the owner's decision if the gate fails | Twins: a twin's record carries its source's first ID today (`scene/world/variants.ts:29-33`); once the GPU writes the twin's own slot, `identityAt` maps it to the source. Public shader inputs change: `FragmentInput.featureId` (`shaders/cesium.slang:96`, used by `examples/csg/look.ts`) and `postIdAt` (`scene/postStage.ts:45-48`, `:273`; `render/post/chain.ts:273`). Rays write the pair (`shaders/raycast.slang:221-232`). `pickable`'s default follows CS-1543 (`scene/SceneItem.ts:66`). The Lab's parity suites for the removed target. The pair product holds for its tick only; its docs say so. The stable-ID image's per-draw tables are built only while it is read, within a budget, so the cost of CS-1442's hang doesn't come back. The products and their per-draw tables end through `destroyGpu` when the last reader goes, keyed by the generation-tagged draw handle (section 4). |
| 5 | The host API | CSS pixels, `PickOptions` (`signal` and its crossing to a worker, `in`, `reportHidden`), the picker and `dispose`, `PickAnswer` and the reasons; `api/surface.txt` and a changeset; `GlobeController`, `Viewer.ts`, `design-globe/cursor.ts`, csg's hover and crs's `pickInFrame` move to it | 2, 4b | An `AbortSignal` can't cross the thread protocol (`thread/protocol.ts` has no signal handling): a `cancel` message, with a late answer dropped. A later `at` on a picker a worker's end disposed settles with `"engine-ended"`. The union's comments name no plan steps. Callers that coalesce for themselves: `scene/GlobeController.ts:1011-1017`, `Viewer.ts:954-965`, `examples/design-globe/cursor.ts`, csg's seven center-first offsets (`examples/csg/main.ts:921-929`), and crs's two requests (`pick.ts:344-376`). `RenderDevice` isn't public (`scene/renderSeam.ts:7`), so a host learns of `"unsupported"` only from its first answer: consider reporting picking in `View.support`, a public addition. Today `PickResult` is classed as `type` in the thread protocol (`thread/protocol.ts:139`) although it holds `item`; the answer's engine objects cross as page-side handles (section 6). A surface with depth but no identity (today's bare ellipsoid, `scene/pick.ts:77`, which `GlobeController` anchors on, `scene/GlobeController.ts:1011-1017`) either answers `"nothing"`, with `GlobeController` keeping its `ellipsoidAt`, or gives a hit whose identity is optional: decide. A second `dispose()` does nothing, and a disposed request's readback still ends and releases the hold. The fields, under section 6's rule, as inputs: `PickHit` from today's `PickResult` (`scene/View.ts:101-137`: `id`, `key`, `scope`, `labels`, `name`, `properties`, `item`, `basis`, `coverage` and `sample`; `draw` replaced by `live` and the draw's stand-in; `camera` and `time` moved to `bound`), plus the content, the node and the instance; `ContentPoint` from today's `CorePick` (`scene/pick.ts:69-145`) less `view`, `draw`, `feature`, `item`, `camera` and `seconds`, with `domain`'s `primitive` optional for a b-rep face and `instance` optional for a draw without instances (`scene/pickDomain.ts:66-79`). Each consumer of `CorePick` and its replacement field: `PickInterpreter.interpret` (`scene/pick.ts:148-150`; the frames interpreter reads `pick.draw` for the draw's own placement and for `placements(draw)`, `packages/frames/src/pickInterpreter.ts:140`, `:215-224`); frames' `truePick`, `locatePick` and `pixelFootprint` (`packages/frames/src/pickTruth.ts:84`, `:112`, `:156`; `curvilinearRoute` falls back to `pick.view.anchorRoute`, `:74-81`) and `pickIn` (`packages/frames/src/pickIn.ts:161`, reading `view` and `seconds`); crs's `PickCamera` and `PickView` (`packages/crs/src/engineering/pick.ts:33`, `:49`), `pickDesign`'s tile and item (`:269-280`, `:401`, returned as `DesignPick.draw` and `.tile`, `:140-142`), and snapping (`snap.ts:456-457`, `:519`, `:547`). Test row: structured-clone an answer whose hit is drawn through a curvilinear map under a frames `Frame` render root; it must clone, and its handles must resolve on the page side. |
| 6 | Batch variants | `pickRect` and `drill` in the host API, bounded, over 4a's sizes and peels, with each hit's pixels in `PickAnswers`; `api/surface.txt` rerun and a changeset | 4b, 5 | The surface rerun and changeset were missed in the plan's first fix round. `PickAnswers` keeps each hit's pixels, or csg loses its center-first order. A rectangle's targets and readback (up to 1 MiB) are per pick, through `destroyGpu` (section 4, "Sizes"). A rectangle that finds nothing answers `"nothing"` with `bound`, so a hit answer's `hits` is non-empty; a rectangle partly outside the view is clipped to it, or settles `"outside"`: decide. |
| 7 | One hit rule | `hitRule.ts` shared by picks and rays; the CPU geometry backend for refinement and Node tests; snapping and measurement through the service | 1, 5 | Rays take the lowest slot today (`shaders/raycast.slang:133-143`), and the window and rays share the rule, not a promise of the same ties (section 7). Snapping's calls (crs `snap.ts:403`, `:442`) and measurement (measure `drawn.ts:28`) move to the service. The lowest-slot tie depends on load and unload history, since slots are reused first in, first out: it is the same within a tick, not across runs, while stable IDs are. Decide whether ties after distance go by stable ID instead. |

**Order.** Step 1 goes first: it removes the cause of the host's hang (CS-1442) by computing identity for one hit, and touches no shader. CS-1442 closes when step 2 lands. Steps 2, 3, 4a and 4b follow in order, then 5 and 6. Step 7 follows steps 1 and 5. After every step main works: picks resolve on WebGPU, settle at once with `"unsupported"` (as `undefined` until step 5) where nothing can answer, and never wait forever. WebGL 2's picking is a later design (section 8), not a step here.

**What each step's tests show.**

1. Load and unload a synthetic large-table tile many times, past where today's counter would wrap, and every pick still resolves to the right feature, with the first-ID high-water mark bounded (CS-1472's test). A ray cast in flight while its draw is removed and its range reused names the removed draw's identity or nothing, never the new draw's; so does one whose map is aborted, and the hold is released either way. One name drawn by thousands of draws unregisters within a bound that fails on today's code, with the same stable ID and draw chosen (CS-1475's). CS-1442's synthetic tileset of 3000 primitives with large declared tables and 64-bit key values above 2⁵³ picks with one identity computed (CS-1442's test). A draw removed between encode and map resolves to its own identity, and `identityAt`'s record marks it as no longer live. Filling the ranges reports once and collides with nothing.
2. Fault injection, each settling exactly once within a stated number of ticks: an encode that throws, a map that rejects and a lost device (both through the interim sink, the failed readback destroyed through `destroyGpu`), a resolve that throws, a view removed mid-flight, a view disabled mid-flight, the engine ended mid-flight, a full queue and a superseded picker request. A pick on WebGL 2 settles at once with `"unsupported"`, without a tick, and carries no `bound`. A failure reports with the kind `"pick"`. The seam test fails on a resolver called outside the service.
3. An idle view's pick settles with no rendered tick. A throw in the window encode destroys nothing before its submit (CS-1442's Minor 1). Step 2's map and device rows pass against `encodePicks`. The import and destroy seam tests pass unchanged.
4. In 4a, with the switch on: a translucent item is picked; a hidden feature gives `"hidden"`; coplanar faces of two features in one draw give the lowest feature, on the window and on rays alike, and a ray through a shared edge gives the lowest slot, then feature; a custom shader that discards half a surface, a clip, a style that collapses a feature and a curvilinear placement each give the hit the image shows; with no stage reading IDs, the opaque pass writes no full-screen target. With the switch off, nothing changes. In 4b: a `pickable: false` item isn't picked, an item below full opacity is picked by default, a pick in a twin names its source, and the Lab's parity suites show no pixel change from removing the always-on target.
5. CSS pixels at a pixel ratio of 2 hit what device pixels did. An answer whose hit is drawn through a curvilinear map, under a frames `Frame` render root, survives structured clone, and its handles resolve on the page side. An aborted signal rejects with its reason, in the engine and through the worker façade. A picker's own `dispose()` settles its held request with `"disposed"`, and so does a later `at`; one disposed by a worker's end settles with `"engine-ended"`. An answer settled before binding carries no `bound`; a bound one carries its tick. `pickInFrame` makes one request, and the migrated callers make no picks of their own on hover.
6. A drill pick through three stacked surfaces returns three layers, nearest first. A rectangle over two features returns both, each with its pixels in CSS pixels. Both refuse past their bounds.
7. A pick and a ray through the same pixel name the same feature. The CPU backend in Node names the same feature as the GPU on the fake GPU's scene.

## What folds in

| Item | Disposition |
| --- | --- |
| CS-1442 (held by CS-1498) | Not merged. Round 1's identity locals (`featureLocals`) are superseded by step 1's identity for one hit. Round 2's settle paths are replaced by steps 2 and 3. Its test of a synthetic tileset with large tables carries into step 1, which removes the hang's cause. Its branch stays, unmerged; the item closes when step 2 lands, the first step that settles picks through the service, with step 1's test. |
| CS-1442's Minor 1 (an idle pick destroys its buffers before its submit) | Gone in step 3: the pick-only tick runs inside `destroys.begin()`/`end()`. |
| CS-1442's Minor 2 (the view's block not restored after a window throw) | Gone with CS-1667: the window has its own view block and copies nothing over the view's. |
| CS-1442's Minor 3 (a leftover `frame.pick` on a removed view) | Gone in steps 2 and 3: there is no `frame.pick`, and removing a view settles its requests through the service. |
| CS-1064 (one pick a tick for the engine, unbounded queues, no latest wins) | Step 2: `PICKS_PER_TICK` per view, `MAX_PENDING_PICKS`, and the picker's latest wins, with `"superseded"` settled at once. Closes with step 2. |
| CS-1469, its pick part | Step 2 builds the registry's core and picks as its first user. CS-1469 keeps the contract for loads, workers, jobs and `Engine.create`, and the fault injection beyond picks, building on step 2's core. |
| CS-1472 (the 32-bit slot space wraps) | Step 1 stops the wrap (first-ID ranges reused after the hold) and carries its test. Step 4b makes a draw cost one slot whatever its table's size, as its done-when asks. Closes with step 4b. |
| CS-1475 (unregistering is quadratic) | Step 1: the reverse index with constant-time removal. Its test carries over. Closes with step 1. |
| CS-40 (picks and outputs on WebGL 2), its pick half | Step 2 makes WebGL 2 picks settle at once with `"unsupported"`. Pick parity goes to WebGL 2's own picking design (section 8). CS-40 keeps outputs and the custom shader rows. The main session narrows its done-when. |
| CS-669 (drill pick) | Step 4a peels the window; step 6 exposes it as `view.drill`. Its "no re-rendering" and "the compositor's per-pixel list" give way to CS-1500's window, since every pick now draws one. The rays' all-hits option moves to step 7's query path. Closes with step 6. |
| CS-961 (feature ID and instance ID) | Its picks and rays part lands in steps 4b and 5: the window writes the instance, and `PickHit` carries both IDs. CS-961 keeps the identity derivation itself and the ID image's channel, with CS-813. |

**Related, not folded:** CS-1464 (depth-short positions) is likely addressed by step 4a's exact points, and stays open until a test shows it. CS-1465 folds into CS-1518, whose `in` option step 5 passes through. CS-225 (the GPU snap pass) builds on step 7.

## The owner's answers

The note first raised four questions, and four more came from its reviews and its neighbors. The owner answered them on 2026-11-29. Q1 to Q4 and CS-1578 were answered as recommended; CS-1574's item records no recommendation, and CS-813's answer and the answer on what an answer holds came through orch-11.

**Q1, a pick that can't complete: CS-1540, "Own abort rejects (Recommended)".** Only the caller's own signal rejects, with its reason, as `fetch` does. Everything else (superseded, view disabled or removed, no world, engine ended) resolves with a reason. **Reversed by CS-1865 (2026-12-05):** a removed view, an ended world and an ended engine now reject with an `AbortError`, like every other async call ("B: all reject AbortError"); the other endings still resolve. The answer is kept here as history. CS-1865 chose what was then an option not taken, rule 1 as written (an aborted signal, a removed view and the engine's end reject with an `AbortError`). The other option not taken: everything resolving.

**Q2, the per-pixel ID host code reads: CS-1541, "Slot + feature pair (Recommended)".** The pair of draw slot and draw-local feature, produced only while a stage reads it. The owner asked first why the engine needs the per-pixel ID, and whether outline and emphasis effects shouldn't be host-supplied code. They are: the engine implements no such effect, and offers the ID as a render product on request, as CS-813 does for other products. Sections 3 and 4 and step 4b carry it, narrowed by the answer on CS-813 below: the pair stays inside the engine and GPU-side host code. The options not taken: a 32-bit global ID from a second allocator, and no per-pixel ID product.

**Q3, the error kind: CS-1542, 'Add "pick" (Recommended)'.** `EngineErrorKind` gains `"pick"`. Section 1 and step 2 carry it. The option not taken: keeping `"frame"`.

**Q4, the default of `pickable`: CS-1543, "Pickable at any opacity (Recommended)".** `pickable` defaults to true at any opacity above 0, and a host sets `pickable: false` on a ghosted item. Section 4 and step 4b carry it. The option not taken: opaque items only, as today.

**WebGL 2 in the plan: CS-1574, "Narrow WebGL 2 out".** WebGL 2 picks stay `"unsupported"` throughout this plan, its step is removed, and WebGL 2 parity gets a design of its own after CS-36 to CS-39. Section 8 carries it. The other options were as orch-11 put them in its session; the item doesn't list them.

**How the plan proceeds: CS-1578, "Yes, split it".** The design note merges, and each step becomes its own item, beginning with a design check against the code at that point. "The plan" carries it, with notes for each check. The option not taken: a clean slate, starting the picking design over.

**What an answer holds: "Rule now, fields at step 5".** One rule replaces the field-by-field list: plain values only, every engine object as a generation-tagged page-side handle, and no pair on the CPU; the exact fields are step 5's design check. Section 6 carries it. Asked with the question tool in orch-11's session on 2026-11-29, after a third review round found an engine object in the field list; recorded as given.

**Stable IDs at the API: CS-813 against CS-1541, "Pair inside, stable outside".** The ID pass writes the (slot, feature) pair, as CS-1541 says. Picks, queries, selections and styling take and return stable IDs at the API, and the engine maps a host's set of stable IDs to the current pairs. A stable-ID image is a render product a host stage or an export can ask for: 64-bit, two u32 words per pixel, built from per-draw tables only while something reads it. Sections 3, 4 and 6 and step 4b carry it. The answer was relayed by orch-11 on 2026-11-29; CS-813's item gets the note from the main session.

## Appendix A: today's code

From main at `6d14e77424` unless marked; "branch" is CS-1442's at `5e26c96c32`.

**The host API.** `View.pick`, `pickPosition` and `pickPoint` push onto `pendingPicks` and wake the loop (`scene/View.ts:734-740`, `:1189-1241`). None takes an `AbortSignal`. x and y are device pixels, clamped to the view's width (branch `render/view/picks.ts:257-264`), and each caller converts for itself (`Viewer.ts:954-965`, crs `pick.ts:336-338`).

**Scheduling.** `needsTicks` stays awake while an enabled view has picks (`scene/Engine.ts:2212`). A view is dirty for a pick only while its renderer has no image (`:2289-2299`). `device.servePicks` runs before render (`:2325`). A rendered tick takes one pick per view while `raster.picks` is empty (`render/view/renderTick.ts:370-374`). `serveIdlePick` serves one more pick, with its own encoder and submit (branch `picks.ts:579-602`).

**The ID target and the window.** The opaque pass writes a full-screen, multisampled `rg16uint` target every tick (`render/view/viewFrame.ts:205-211`; `shaders/surface.slang:2835`), as the record's first global ID plus the local feature (`surface.slang:1057-1070`). The pick pass reads its sample 0. The pick variant redraws a 3-pixel window into `rgba32uint` and `rgba32float` targets with `depth32float` (`render/layout.ts:449-459`; `surface.slang:2103-2175`), today for `pickPoint` and curvilinear placements only (`render/view/pickDomain.ts`).

**The ID space.** `addDraw` advances `nextFeatureId` by the declared feature count (`scene/world/draws.ts:628-633`). The ranges never shrink, and removal only marks the draw (`:1037`). `World.feature` searches the ranges (`scene/World.ts:1884-1924`), and `IdentityTable.slot` computes every pending draw's IDs (branch `scene/identity.ts:1940`). Draws themselves are slots reused with generations (`scene/world/types.ts:350-357`).

**Other readers of the global ID.** Custom shaders' `FragmentInput.featureId` (`shaders/cesium.slang:96`), used by `examples/csg/look.ts`. Post stages' `postIdAt`, with `reads: ["ids"]` (`scene/postStage.ts:45-48`, `:273`; `render/post/chain.ts:273`). Rays' hit slots (`shaders/raycast.slang:221-232`).

**Settling to nothing,** in seven places: `settlePick` (branch `picks.ts:104`), WebGL 2's loop (`webgl2/device.ts:200-204`), `removeView` and `destroy` (branch `Engine.ts`), three `removed` checks (branch `View.ts`) and the leftover check in `renderTick.ts`.

**Readbacks,** in two pools with four release paths (encode, resolve, `failPick`, the window's read), one of which destroys a buffer outside `destroyGpu` (branch `picks.ts:81-96`).

**WebGL 2.** `servePicks` resolves every waiting pick to undefined, skipping views that render, and its renderer's `rendered` is always false (`webgl2/device.ts:109`, `:194-206`). By reading, a WebGL 2 pick through the engine loop is never served.

**Which hit wins,** decided in four places merged by depth in `resolvePicks`: the ID target, the CPU translucent terrain stand-in (`Globe.stoppingTerrainHit`), the window and its terrain stand-in. Rays answer separately, with their own tie rule (`raycast.slang:133-143`).
