# The full scene model (design, 2026-11-25, amended and answered 2026-11-29)

**What this holds:** The full version of scene items, for CS-572. It extends [scene-items.md](scene-items.md), whose small version is built, and covers what that note left for a later brainstorm:

- models and per-node transforms;
- `DrawHandle`, `MeshHandle` and `ModelPlacement` as items;
- the globe as an item;
- one tileset shared across worlds;
- groups;
- editing;
- how far the model follows USD's composition.

The owner set this for before the public API review (CS-454, answered 2026-11-18), so that the review (CS-102) names the scene model once. No engine code changes here.

**Amended 2026-11-29, for CS-1049's row 9.** The lifetime and boundary design merged, and it replaced the rules this note first cited: referrer lists and fixed or re-pointable references became containment, handles and counted use. Its Appendix D row 9 asks this item for three follow-ups. This amendment writes their design. Their code isn't written here: it is in follow-up items that need CS-1511 and CS-1512 (see "Follow-ups for the main session"), which this note names "the follow-up for the parent handle" (CS-1557), "the follow-up for content as content's child" (CS-1560) and "the follow-up for the decode cache" (CS-1558).

- an item's parent as a handle, with a cycle check and a re-parent operation (see "An item's parent");
- content as content's child (see "Content as content's child");
- the decode cache as a pool, with its charge and annotation (see "The decode cache").

"How the model fits the lifetime and boundary design" is rewritten against the merged rules, and the questions and the list for CS-102 follow it. Row 1 (CS-1511, the tree) and row 5 (CS-1512, annotations and one byte unit) aren't built yet. Where this note needs a piece of theirs, it adopts it as those rows describe it, and names it.

**Answered 2026-11-29.** The owner answered the four questions and the two rule changes this note asked, all A (CS-1552 to CS-1556). Each answer is written where its question was, and "Questions for the owner" lists them with their items:

- groups join the model, applied to flat records at write time (CS-1552);
- a source may open other content as its children, by the host's policy (CS-1553);
- content stays in one world each, and worlds share a decode cache (CS-1554);
- the engine doesn't save scenes yet (CS-1555);
- CS-1049's rules 3 and 4 are amended (CS-1556), and [lifetime-and-boundary.md](lifetime-and-boundary.md) already has them.

The filed follow-ups are in "Follow-ups for the main session". Names are still working names until the API review (CS-102).

**What it builds on.**

- The content-source seam, [content-source-seam.md](content-source-seam.md) (CS-552), and its answered decisions: render features public from alpha.1 (CS-841 B) and the globe as content placed as an item (CS-842 A).
- Editing, [editing.md](editing.md) (CS-831).
- The SimReady study, [simready-and-usd.md](simready-and-usd.md) (CS-833), and the USD reader comparison, [usd-readers.md](usd-readers.md) (CS-900). CS-901 A chose the TypeScript subset reader.
- The transform graph, [transform-graph.md](transform-graph.md).
- Labels and picks, [semantic-metadata-and-picking.md](semantic-metadata-and-picking.md) (CS-832).
- The lifetime and boundary design, [lifetime-and-boundary.md](lifetime-and-boundary.md) (CS-1049), merged. This note cites its ten rules by number, and its Appendix D rows by number: row 1 is CS-1511, row 5 is CS-1512, row 9 is this item's follow-ups, and row 10 is CS-102's public view bit.

**What it read.** Main at `0471a0a60a`, 2026-11-25, and again at `c2f35bfbc4`, 2026-11-29, where each file and line below was checked again. Paths are under `packages/core/src/` unless they start with `docs/` or `test/`. Outside facts are cited where they are used, each with the date it was read.

**What to read first.** "The model in one page", then "Questions for the owner".

**Words.** **Content** is what a source opened. An **item** is content placed once in a world. A **part** is a node inside content (a glTF node, a USD prim). A **group** is a slot in the world's group table that items and other groups take as a parent. **Containment**, **handle**, **dependent** and **counted use** are CS-1049's words. A **record** is a row in the world's GPU tables. These are working names. CS-102 names them.

## Where today's code stands

- **Two item classes.**
  - `SceneItem` (`scene/SceneItem.ts:278`) draws a tileset. Its options (`:46-134`) are placement (the dual-position parameter), tint, opacity, view mask, show, shader, `curvilinearAt`, `id` (the item's key), labels, taxonomies and identity.
  - `ContentItem` (`source/content.ts:926`) places content a source opened. Its options (`:105-119`) are `id`, labels, show and view mask, and nothing else.
  - `World.add` has one overload for each (`scene/World.ts:954`, `:968`). `World.items` lists the tileset items only (`:1003-1006`): content items aren't in it.
- **Where an item sits.**
  - A tileset's anchor is fixed at load (`TilesetOptions.anchor`, `streaming/tilesetTypes.ts:157`), so its items all sit at the same place. They differ in where vertices go only by the dual-position parameter and `curvilinearAt` (`scene/SceneItem.ts:98-107`).
  - A content item has no place of its own: "Items have no placement of their own yet, so they draw in the same place" (`source/content.ts:11-12`).
  - A model placement takes a matrix with an anchor or a parent transform (`scene/gltfModel.ts:170-216`).
- **Models aren't items.**
  - `ModelResource` (`scene/gltfModel.ts:405`) is content bound to one world (its `world` field, `:404`).
  - `ModelPlacement` (`:1282`) is a root transform with draws and lights.
  - Placing a model flattens its glTF nodes into one transform per node under the root (`:1061-1066`). No node can be named or moved afterward, and no animation plays.
- **A transform's parent is an index set once.** `addTransform` stores the parent's index in `transformParent` (`scene/world/transforms.ts:215`, `scene/world/worldScene.ts:18`), with no generation. There is no operation to re-parent a transform. `removeTransform` frees the transform and its whole subtree (`:328`, `freeTransformTree` `:363`), so a child can't outlive its parent. Nothing guards a cycle today because nothing can make one.
- **A transform tree already exists below anchors.** `World.addTransform(matrix, parent)` (`scene/World.ts:1205`) builds it, and `setTransformVisible` hides a transform "and everything below it" (`:1218`, `scene/world/transforms.ts:268`). An anchor is a top-level transform that names a reference frame (`scene/world/types.ts:420`).
- **Records are public.** `MeshHandle` (`scene/world/types.ts:120`), `DrawHandle` (`:355`), `TransformHandle` (`:409`) and `BrepHandle` (`scene/world/brep.ts:98`) are handles to the world's tables. `World.addMesh` (`scene/World.ts:589`), `addDraw` (`:782`) and `addBrep` (`:699`) write them directly, outside any item.
- **The globe isn't an item.** `Globe extends Tileset3D` (`globe/Globe.ts:381`), and `World.add` refuses it (`streaming/Tileset3D.ts:728-735`). Eight `.isGlobe` checks sit outside `Tileset3D`: one in `query/terrainBackend.ts`, two in `scene/Engine.ts`, four in `scene/HeightClamping.ts` and one in `scene/heightCaptures.ts`. CS-842 A decided it becomes content placed as an item, and CS-555 builds that.
- **One world.** A tileset (`streaming/Tileset3D.ts:737-741`) and content (`source/content.ts:585-589`) each belong to the first world they're added to.
- **Edits are the content's.** The edit layer is per content and keyed by the source's key (`source/editLayer.ts`). Every item of the content shows the same edits ([editing.md](editing.md), "The edit layer").
- **View masks are bits that outlive their views.** A view's bit is its ID (`Engine.viewBit`, `scene/Engine.ts:1677`). `removeView` puts the ID back on the free list (`:1701-1705`), and the next `addView` takes it (`:1663`). An item's `viewMask` keeps the old bit, so an item shown only in a removed view shows in the next view added. Draw records' masks (`World.setViewMask`, `scene/World.ts:1537`) keep it the same way. This is a break of CS-1049's rule 2 (an index stored without its generation), and CS-1511 (row 1) fixes it inside the engine.
- **No decode cache exists.** A search of `packages/core/src` finds none. Each content decodes its own tiles, so CS-1049's Appendix B lists the cache as planned.

## The model in one page

Six concepts. The renderer sees only the last one.

| Concept | What it is | USD | glTF and 3D Tiles | Today |
| --- | --- | --- | --- | --- |
| Content | What a source opened: one selection, one cache, one namespace of feature IDs, one edit layer | The asset a reference targets: a layer stack, composed | A glTF file; a tileset | `Tileset3D`, `SourceContent`, `ModelResource` |
| Item | Content placed once in a world: its place, its look, its views, its key | A prim with a reference or payload arc to that asset | A glTF 2.1 node that references an external asset (in draft) | `SceneItem`, `ContentItem`, `ModelPlacement` |
| Part | A node inside content, named by a path from its item, with overrides the item holds | A prim under the referenced prim, overridden by an `over` in a stronger layer | A glTF node; 3D Tiles has none | Flattened, not named |
| Group | A slot that holds items and other groups: its place is their parent, and its look and views compose into theirs | An `Xform` prim of kind `group` or `assembly` | A glTF node with children | None |
| Place | Where an item sits: an anchor that names a reference frame, then a chain of transforms | `Xformable` ops; USD has no reference frames | A node's matrix; a tile's `transform` | Anchors and `TransformHandle` |
| Record | A row in the world's GPU tables: meshes, materials, transforms, draws | Hydra's render index, not scene description | none | `MeshHandle`, `DrawHandle` |

**Flat records under an authoring tree.** The owner's rule from 2026-11-08 holds for the renderer: nothing walks a tree per tick, and GPU-driven drawing reads flat records. Groups, items and parts form a tree for the host to name and change. A change to the tree is applied when it is made, by writing the records it affects. Hiding a group sets its transform's hidden flag, and moving a group writes its transform: one write each, as `setTransformVisible` and `setTransform` are today (`scene/world/transforms.ts:248-280`). Changing a group's views, opacity or tint writes its items' draw records once. The tree has a cost only when it changes. Groups add a hierarchy beside the reference frame tree, where the 2026-11-08 rule put all hierarchy. The owner answered that this is allowed while the renderer stays flat (CS-1552 A, 2026-11-29): the tree is for authoring, and it is applied at write time.

**Groups add no transform machinery.** A group's place is a transform in the world's transform table, and its children's places are that transform's children (`World.addTransform`'s `parent`). Anchors and the reference frame tree stay where hierarchy that means something lives: which body, which reference frame, which curvilinear map. Groups are for organizing.

## What's taken from USD, adapted, or left out

The owner leans toward USD's concepts, expecting USD, 3D Tiles and glTF to converge (scene-items.md). The rule this note follows: take USD's concept where 2.0 has the same thing, and keep USD's word only where the meaning is the same. The glossary quoted here is OpenUSD 26.11's ("USD Terms and Concepts", https://openusd.org/release/glossary.html, read 2026-11-25).

### Taken

- **References.** "After SubLayers, References are the next most-basic and most-important composition arc." An item is a reference: content placed under a path, any number of times, loaded once. That is today's small version, and it stays.
- **Payloads.** "A Payload is a composition arc that is a special kind of a Reference." It loads when asked. Here a payload is a reference with a load policy: all, none or by view, as CS-833 reserved. By view, it loads under the shared budget, as CS-552 already allows for `whole` sources' deferred parts.
- **Paths.** "A path is a location in namespace." Items, groups and parts are named by paths, `/site/building-a` for an item in a group and `/site/building-a/Wheel_FL` for a part inside it.
- **Pruning visibility.** USD's visibility "models the simplest form of “pruning” invisibility": a hidden prim hides its whole subtree, and no descendant can show again. A group's `show: false` does the same to its items and their parts. This is what `setTransformVisible` already does for transforms.
- **Instancing.** "Instancing in USD is a feature that allows many instances of “the same” object to share the same representation". An item already shares its content's geometry with the content's other items. For many copies of one thing (a forest, a fleet), an item takes an instance array, as `PlacementOptions.instances` does today, and as USD's point instancers and glTF's `EXT_mesh_gpu_instancing` do.

### Adapted

- **Composition happens inside each source.** CS-833 settled this ("Composition happens inside the USD source, not in the engine"). A USD source composes its stage with its own reader (CS-901 A) and writes composed prims to sinks. The engine has no layers, no opinions and no strength order (USD's LIVERPS).
- **Three levels of override, strongest last.** The engine keeps three places where something overrides content. Together they cover what a stage's stronger layers do, without value resolution:
  1. the source's base content, composed;
  2. the content's edit layer: "the engine's overrides are like a session layer over the stage" (editing.md, "USD"). USD's session layer "provides for “scratch space”" and isn't saved, as drafts aren't committed;
  3. each item's overrides on its parts: a transform, show, opacity, a tint. These are local to the item, like an `over` authored on one referencing prim. Edits change features for every item, and part overrides change one item's parts.
- **Variants are content options.** USD authors a variant selection on the prim that holds the variant set, so a referencing prim can choose its own. Here the selection is the content's, not the item's: that is the adaptation. CS-833 reserved `AssetRef.options.variants`, a selection per prim path and variant set. Two items that need different selections are two contents. One content serves one selection, because composition happens inside the source, and the source writes one composed result. The transform graph's per-view switch nodes, "like a USD variant set" (transform-graph.md), stay a transform graph tool.
- **Kinds become one flag.** USD's kinds (`assembly`, `group`, `component`, `subcomponent`) and its rule that "Only group model prims can have other model children" become one structural fact: a group holds items, and an item holds parts. Nothing else of kinds is taken.
- **Cross-kind references go through the engine.** A reference inside one kind stays the source's: USD to USD, glTF 2.1 to another glTF, an external tileset. A reference to another kind (a USD prim that names a 3D Tiles tileset, or a glTF 2.1 node that names a USD file, if the draft allows it) needs the engine, since no source opens another kind. The owner answered that a source may ask for it, through `SourceHost.reference` and by the host's policy (CS-1553 A, 2026-11-29). See "Content as content's child".

### Left out

- **Layers and opinions in the engine.** Composition is the source's. A host that edits a USD stage edits it through the source's writer (editing.md, "USD").
- **`EditTarget`.** It names "which contributing site in the stage’s network of composition arcs should receive the opinions you are about to author". The engine writes back through the content's writer, and only the source knows its layers.
- **Purpose.** USD's purpose gives "client-driven “visibility categories”". 2.0's views and items' view sets already choose what each view draws, and labels by taxonomy (CS-832) carry categories. No third mechanism.
- **Relationships, inherits, specializes and class prims.** They are composition, inside the source.
- **Deactivation.** USD's deactivation is "non destructive and reversible prim deletion". The edit layer's hide does that for features, and an item's part override does it for parts.

## Each part of the scope

### Content and items

- **One item class.** `SceneItem` and `ContentItem` become one class, and `World.add(content, options)` takes one options type. Every kind of content gets the look that tilesets have: show, views, opacity, tint, shader and labels. What only some content has stays an option of its kind: the dual-position parameter needs a tileset with a second position.
- **An item has its own place.** A parent handle (an anchor, a group or a transform; see "An item's parent") and a local matrix, set per item and changeable. A tileset's anchor moves from the content (`TilesetOptions.anchor`, fixed at load) to its items. So one tileset can be drawn twice at two places, which transform-graph.md lists as "The same content twice in one view ... instancing (a reference node), later". A source's declared axes and scale (a USD stage's `upAxis` and `metersPerUnit`) are corrected here too, through the item's place and never by rewriting vertices, as CS-833 reserved.
- **One selection over every item's place.** A `tree` source's selection runs once per (view, item place), with each place applied to the tree's bounds, as a further view would be. Tiles stay loaded once. Three costs follow:
  - **`SourceTick` changes.** It carries views today. It must carry each item's place too, so a source's selection sees every place it is drawn at. That is a change to the seam, for CS-102.
  - **Transforms.** A draw has one transform (`DrawOptions.transform`, `scene/world/types.ts:199-212`), and an item's twin draws share the tile's (`origin: placement.transform`, `scene/SceneItem.ts:635`). An item at a place of its own needs a transform per tile it draws, under its root, or a second transform on each draw record that the vertex stage composes. The first costs one transform per tile per item and fits today's tables. The second costs a word per draw record and a matrix product per vertex. CS-554 chooses by measurement.
  - **Instanced content and point clouds.** Today they "draw only once, however many items a tileset has" (`scene/SceneItem.ts:625-627`). A second place needs their instance ranges and point records twinned, which CS-554 must build or refuse with a report.
- **`World.items` lists every item.** It is a list in the order added, with groups as items that hold items. Nothing walks it per tick. Picks find their item by the draw's record, not by walking the list as `World.itemOfDraw` does today (`scene/World.ts:1022-1030`).

### An item's parent

The parent is a handle, as CS-1049's rule 2 has it for every relation that isn't containment. An item doesn't own its parent and its parent doesn't own it: the world's transform table and group table own the slots, and the item holds `{ index, generation }`, resolved at use inside the engine.

- **What a parent can be:** an anchor, a transform or a group, all in the item's own world. The three share one handle shape, since a group's place is a transform (see "Groups").
- **Setting it checks the handle.** The parent must resolve now: a handle of a removed slot, or of a slot reused since (its generation differs), is refused, with an error that says which.
- **A bare handle can't say which world it is from.** `TransformHandle` is `{ index, generation }` (`scene/world/types.ts:409`), so one from another world that matches a live slot here resolves as if it were this world's. So the engine never takes a bare handle from outside. The public parameter is an object that knows its world (a group, an anchor), and the world checks that object's world is its own, as CS-1049 has the public API keep objects "whose getters resolve the handles they hold". Today `AnchorHandle` is public (`World.bodyAnchor`, `scene/World.ts:1310`), so a world-tagged anchor object is part of item 3 in the API list.
- **The cycle check.** Re-parenting asks one more question: does the new parent's chain of parents reach the thing being moved? The check starts at the proposed parent itself, so a parent of self is refused at the first step. It then walks up through the parent handles, one step at a time, and refuses if any step is the thing being moved. It compares a step's slot and generation with the moved thing's: for an item, its root transform's (an item's own tile transforms hang under that root, so they are in the chain); for a group, its transform's. The walk is bounded by the table's size, never by a count read from content, and it stops at the world's root. The check keeps the parents a tree, so every walk ends. Today nothing needs it, because no operation re-parents (`scene/world/transforms.ts:215`).
- **The re-parent operation.** A working name, `world.setParent(child, parent)`, for items and groups. It runs the checks above, then does three things:
  1. writes the child's parent handle;
  2. walks the child's subtree and sets each descendant's anchor slot to the new parent's. A transform's anchor slot is copied from its parent once, when it is made (`transformAnchor`, `scene/world/transforms.ts:241-243`), and composition writes it into every record (`:638`) with nothing recomputing it. Without this walk, a group moved under another body's anchor composes under its new parent but draws in the old anchor's reference frame. The walk is bounded by the table's size, like the cycle check;
  3. marks the subtree pending, for the next tick's composition.

  It runs to the end on the engine's thread without yielding, and the worker façade serializes calls to it, so its checks and its writes can't interleave with another re-parent or with a parent ending. It writes no draw record. An item's local matrix is kept across it, so the item moves with its new parent unless the host also sets a matrix. A host that wants the item to stay where it is sets its matrix from the world-space matrices of the item and the new parent (`World.worldMatrix`), which is the host's choice, not the engine's.
- **What derived state does.** The item records the handle it resolved. When it resolves to something else, or to nothing, what the item derived from the old place is dropped: its tiles' transforms and its selection's bounds. CS-1049's rule 2 says the same of any state derived from a handle.
- **When a transform or group parent ends,** the item doesn't end with it. CS-1049's rule 3: "An item whose parent ends doesn't depend on it: it resolves to its world's root and is reported once." The item keeps its local matrix, now relative to the world's root. Its subtree's anchor slots are reset to the root's by the same walk, since an orphan that kept its old slot index (an index with no generation) would land in whatever anchor reuses the slot (rule 2's stale-index case). The host is told once.
- **An anchor parent never ends under an item.** `removeAnchor` refuses while anything hangs under the anchor (`scene/world/transforms.ts:494-498`), and the follow-up for the parent handle keeps that. An anchor is a body's or a reference frame's place, so the host re-parents or ends what hangs under it first.
- **What `removeTransform` must change.** Today it frees the transform and its whole subtree (`scene/world/transforms.ts:328`, `freeTransformTree` `:363`), so a child can't outlive its parent. CS-1049's Appendix C says it "clears its children's parent handles rather than freeing their trees". `freeTransformTree` recurses through every descendant (`scene/world/transforms.ts:363-376`), so the change can't be limited to direct children. This note says the free stops at every item or group anywhere in the subtree, however many plain transforms lie between: that item or group isn't freed, its parent handle is cleared, and it resolves to the root as above. Without that, an item under a plain transform that hangs under another would have its root transform freed under its live draws when the upper one is removed. A plain transform with no item or group below it is freed as today, because a raw transform is a record the host made and holds a handle to, and freeing those is a larger change than the parent handle needs. That is a refinement of Appendix C, which says it clears all children's parent handles, and CS-1511 or the review may widen it. The follow-up for the parent handle tests a grandchild (see below).

- **What the tests will be** (the code is in the follow-up for the parent handle, and each is its own):
  - a parent of self is refused, and so is a parent that is a descendant (a cycle), for an item and for a group;
  - a stale handle (a slot reused since) and another world's object are refused, each with its own error;
  - re-parenting moves the subtree, rewrites every descendant's anchor slot to the new parent's, and writes no draw record;
  - a transform or group parent that ends orphans its item once: the item resolves to the root, the host is told once, and its subtree's anchor slots are reset;
  - a grandchild item survives `removeTransform` of a plain transform above it, with its draws, and a plain transform with no item below it is still freed;
  - `removeAnchor` still refuses while anything hangs under the anchor;
  - setting a parent drops what the item derived from its old place (its tiles' transforms and its selection's bounds).

### Models and per-node transforms

- **A model is content, and a placement is an item.** `ModelResource` becomes the `gltf` kind's content (CS-556), and `ModelPlacement` becomes an item. `model.place(options)` becomes `world.add(model, options)`. `Engine.loadModel` stays as shorthand, as CS-556 has it.
- **Nodes are parts.** A glTF node is a part of its item, named by a path of node names. Where a name repeats among siblings or is missing, the path uses the node's index in the file's `nodes` array (`/body/node[12]`), which doesn't shift when a sibling is added elsewhere in the tree. Parts are named, not made into items: a model with 2,000 nodes stays one item.
- **A part override** is held by the item: a transform, show, opacity and tint. Setting one writes the part's transform or its draws' records once. The next tick reads nothing new.
- **Animation plays through the item** (CS-556's done-when). Channels target parts by path, and properties by path once `KHR_animation_pointer` lands (transforms-and-instancing.md, "Animation by property path"). Each item has its own controller: play, pause, a rate and a time offset on the world's scene clock (CS-960 A's `SceneClock`). So two placements of one model animate apart. Evaluating an animation writes the animated parts' transforms each tick. That is per-tick work over animated parts only, never over the tree.
- **Built for a placed model (CS-1563, 2026-12-05).** `ModelPlacement.parts()`, `ModelPlacement.part(path)` (a `ModelPart` with `matrix`, `show`, `tint` and `opacity`) and `ModelPlacement.animations` (a `ModelAnimation` per glTF animation: `play`, `pause`, `stop`, `rate`, `timeOffset` and `loop`; CS-1889 C). The placement keeps the parts' tree on the CPU and its transforms flat, as above: a change composes the changed node's subtree and writes those nodes' transforms or draw records once. Tint and opacity compose down a part's subtree, as a group's into its items. Node translation, rotation and scale channels play; weights and `KHR_animation_pointer` stay CS-278's. A `gltf` content's items share one place until CS-554, so they have no parts yet. The names wait on CS-102.
- **Skins and morph targets** are the renderer's (transforms-and-instancing.md, "Compute skinning and morph targets"). Their weights and joints are parts' properties like any other.

### `DrawHandle`, `MeshHandle` and `ModelPlacement` as items

- **`ModelPlacement`** becomes an item, above.
- **`MeshHandle` and `DrawHandle` aren't items. They're records.** A mesh is geometry content shares, and a draw is one record. Both are what items become, as Hydra's render index is to a USD stage.
- **Geometry an application makes becomes content.** It opens a first-party in-memory kind (`HostContent` as a working name) that the host writes through the same sinks a source does. Its draws then get items, places, stable IDs, edits and an owner, like any content's. editing.md's "Application layers" are features behind an adapter source; this kind does the same for meshes and draws.
- **The records tier is engine-internal by default.** Sources reach records through their sinks, and render features through their context capability (CS-1049, rules 4 and 5). Whether `World.addMesh`, `addDraw`, `addTransform`, `addMaterial`, `addPointMesh`, `addPatchMesh` and `addBrep` stay public is for CS-102 (below). B-reps move to the B-rep sink (CS-1338's `ContentSinks.breps`, a working name).

### The globe as an item

This agrees with CS-552 ("Sources and scene items") and CS-842 A.

- **The globe is content composed of sources:** one terrain source (or none, for a smooth ellipsoid) and an ordered list of imagery layers. It is placed per body as an item. CS-552 writes `world.add(globe, { anchor: earth })`, where `earth` is the body's anchor (`World.bodyAnchor`, `scene/World.ts:1310`); under this note's place, that option is `parent`.
- **Its sources are its children** in the ownership tree, named as parts: `/terrain`, and `/imagery/<key>` for each layer in its order. Layers' order, opacity and blending are the globe's, as CS-552 says, so every item of a globe shows the same layers. Today layers are composited into slices per terrain tile that the globe's items share (`globe/GlobeImagery.ts:152-195`), and showing different layers per item would need blending at draw time. A layer part takes no overrides: its transform and tint mean nothing.
- **USD has nothing that matches.** A host that writes its scene as USD writes the globe as a prim of its own schema.
- **The globe's special cases become capabilities.** The eight `.isGlobe` checks become checks of what a source offers (`queries` for heights, being a receiver for imagery), as CS-555's done-when has it.

### One tileset shared across worlds

Today content belongs to the first world it is added to. Two shapes were possible, and the owner chose the first (CS-1554 A, 2026-11-29):

- **Content under one world, as today (chosen).** A second world opens the same declared name again and gets the same feature IDs (CS-1087 A), with its own selection, cache and edit layer. The second open can reuse the first's decoded data through the decode cache (below). Uploads are per world in either shape, since a world owns its geometry arena.
- **Content under the engine (not chosen).** Content stays contained by the source runtime from open to end, and items in any world refer to it, with one selection, one cache and one edit layer. But three contracts of the seam name one world, and each would need a rule for two:
  - a source sees "the scene time of the content's world" (CS-960 A, `SourceClock`), and two worlds have two scene clocks, which may differ;
  - draws and B-rep patches are written "into the content's world" (CS-1049's Appendix A, rule 8);
  - labels by feature are kept by the world (content-source-seam.md, "Keyed state, three owners").

  It would also change CS-1049's rule 1, which has a world contain its placed content.

Content whose time matters (a live feed, CZML, a time-dynamic tileset) can't serve two clocks with one selection, so the first shape stands. It fits CS-1049's rule 1 as written. Edits don't cross worlds: a host that wants an edit in two worlds applies it to both. The second shape would need a rule for each of the three contracts above, and it would change rule 1 and Appendix D's row 1. It wasn't chosen, so this note doesn't design it.

### The decode cache

CS-1049's Appendix B lists "a decode cache's entry" as a pool to build, and row 9 asks this item for it. This is the design, and the follow-up for the decode cache (CS-1558) builds it. It is what makes the chosen shape above cheap, and it is the one thing worlds share (CS-1554 A).

- **What is cached.** The plain-data result of one decode job: what a source's decoder returned for one content key, before any sink took it. Never an edit (the edit layer is the content's own), never anything uploaded (uploads are per world), never a draw.
- **Where it sits.** A source asks for the cache on the job it already submits. `SourceJobs.submit` takes an optional `cache: { key }`, where `key` is the content key the source already names. The engine asks the pool first, and on a hit answers the job without running it. A source never sees the pool. So the cache adds no inlet. It is one more field on an existing inlet, which rules 8, 9 and 10 already cover, and the source module is the same code on both sides of a hit, since the key includes the kind. A hit returns a fresh copy, as CS-1049's capability walk requires of anything an outlet returns that can't be frozen.
- **The key.** (declared name, kind, the open's options as plain data compared structurally, version, job type, content key). Two opens of one declared name that differ in kind, or in the options that reach decoding, never share an entry. The version is the asset's `ResolvedAsset.version`, fixed at open.
- **Only declared names hit.** A session name is 32 random hexadecimal digits that no second open shares (content-source-seam.md, "Two IDs from a name"), so undeclared content never hits, and nothing about its locator enters the key.
- **It is a pool** (CS-1049's rule 4, shared counted use, in which the pool's own retention counts as one use: CS-1556 A). One pool holds the entries and the decodes in flight, and it is contained by the source runtime. The users are the submits waiting on an in-flight decode, and the pool's own retention of a stored result. A second submit of a key whose decode is in flight joins it, and the job runs once. It is canceled only when its last waiter releases. A waiter releases when its job settles, or is canceled by its content's `dispose()`, which is the one release path. A stored result ends with its last release, the pool's included.
- **No content holds an entry for its life.** A waiter holds a decode only until it settles, and a hit is a copy. So a tree source that streams for hours pins nothing beyond the pool's own retention, which the limit bounds.
- **Its charge.** The pool's bytes are the engine's own meter (CS-1406): a result's bytes measured at copy-in, typed arrays at their length and strings at 2 bytes per UTF-16 code unit (rule 9's unit). They count against the engine's shared byte budget, with a limit for the pool's own retention, a working name `MAX_CACHE_BYTES`. Over the limit, it evicts results nobody is waiting on, least recently used first.
- **Its annotation** (CS-1049's rule 9, on the `cache` field's schema node, in CS-1512's format):
  - **byte charge:** measured, as above, with a per-entry limit;
  - **refusal:** a result over its limit, or over what eviction can free, isn't stored. The job's result still goes to its waiters, and no error is raised, since the cache is an optimization: a refusal costs time and never correctness;
  - **after its container ends:** a submit with `cache` throws, as any submit does;
  - **apply rules:** the two-outcome rule, below.
- **The two-outcome rule, and what it costs.** CS-1049 says a pushed value "applies to what is resident, or is dropped or invalidated so the source's reload brings it". A cache must never bring back state from before a change. The runtime can't tell which entries a change touches: a region alone is the source's to map to keys (`source/runtime.ts:822-825`), and a `features` change names feature keys that the engine maps only through resident rows, holding nothing for a key that isn't loaded (`source/sinks.ts:151`). So the rule is coarse: **any invalidation of a content drops every entry of its name.** The hook is on the runtime's one invalidation path, so it covers a pushed `invalidate` or `features` change (and `columns` and `schema` when CS-1338 adds them), and the engine's own invalidations too: the collapse of a full queue, a change set that fails its resolve, a stale batch. A narrower rule, by key, can come later, if measurement shows a source pushes often enough to need it. Samples don't touch the cache. They update resident points by name and are outside the two-outcome rule (a stated loss), and a source that selects by push has no decode by view to cache.
- **The race.** A decode that started before a change can finish after it. So the pool keeps an epoch per name, raised at each invalidation. A decode records the epoch at submit. At its put, if the epoch has moved, the result isn't stored, and a later submit can't join it. A waiter already attached still gets its result: its source keeps its own rule, "what a source writes is at or past the last change it pushed" (content-source-seam.md). So a reload after a change can't hit an entry from before it, and a deferred commit's pending override (editing.md, "The edit layer") isn't dropped onto reloaded tiles that lack it.
- **What the tests will be** (the code is in the follow-up for the decode cache, and each is its own): a hit serves a second world's open; a session name never hits; two opens that differ in kind or options never share; an invalidating push drops every entry of the name and a later open decodes again; an in-flight decode joined by two submits runs once, and is canceled only when both release; a decode in flight across an invalidation isn't stored; a result over its limit isn't stored and its waiters still get it; a submit with `cache` after the runtime ends throws; two contents in two worlds end in both orders and the job or entry ends once, after the last release; and the pool's retained bytes never pass `MAX_CACHE_BYTES`.

### Content as content's child

CS-1049's rule 1 gives this a place: "content a source opens for it is contained by that content". Content a source opens through `SourceHost.reference` (CS-1553 A) is a child of the content that opened it.

- **Containment.** The child content is contained by its parent content. Ending the parent ends the child, newest first, and a call in flight when the parent ends rejects with an `AbortError` (rule 1's signal tree: the child's signal is under the parent's).
- **Its wants go through its container's `BudgetClient`.** The child asks for nothing the parent's grant doesn't cover, so a child can't take more than the content that opened it. A payload loaded by view is a want of the parent's.
- **Its placements are dependents** (rule 3's first sentence: "a holder that means nothing without its target is ended when the target ends"). A child content's item sits under the part that referenced it, in each item of the parent, with the part's place as its parent handle. The engine made it for the reference, not the host, so it isn't the ordinary case of an item that resolves to the world's root. Rule 3 as amended says the line is who set the parent handle (CS-1556 A). It ends when its parent item ends, and the parent content finds it by scanning its child contents' placements' parent handles, as rule 3 says, with no list kept on the target.
- **A child item's key** is made from its parent item's key and the part's path, never from an ordinal, so an evicted payload that loads again has the same instance IDs (CS-957 A).
- **One child per resolved declared name.** Two parts that reference the same declared name share one child content, and both parts' child items are placements of it. An undeclared reference gets a session name minted at open, and CS-1149 A forbids judging sameness from locators. So each undeclared reference opens its own child, and the cost is the one that note states: two opens of one undeclared asset share nothing.
- **A file's bytes drive references, so they are bounded.** Two bounds, both cheap: a depth (a working name `MAX_REFERENCE_DEPTH`) and the parent's want budget on the number and size of its children. A child whose declared name is already among its ancestors' is refused outright, which stops a file that references itself. An undeclared chain is stopped by the depth alone. A refusal throws to the source (rule 9).
- **It adds no node kind.** Content is already in rule 1's closed list, and a child is content.

- **The host's reference policy** is plain data. It names the resolvers and origins a reference may reach, and the engine refuses any other. A child gets no header or credential of its parent's (CS-966), only what its own resolver gives for its own origin. With no policy, a reference reaches nothing. The policy's shape is for CS-102 and for the follow-up for content as content's child (CS-1560).
- **What the tests will be** (the code is in the follow-up for content as content's child, CS-1560, and each is its own):
  - ending the parent content ends its child, newest first, and a call in flight in the child rejects with an `AbortError`;
  - a child's wants go through its parent's `BudgetClient`, so a child can't take more than the parent's grant;
  - a child's placement ends with its parent item, and an ordinary item whose parent ends resolves to the root instead;
  - a child item's key is the same after its payload is evicted and loaded again;
  - two parts that reference one declared name share one child content, and two undeclared references each open their own;
  - a reference past the depth bound, and one whose declared name is its own ancestor's, are refused and throw to the source.

### Groups

- **A group holds items and other groups.** It has a place, show, views, opacity and tint, and no content of its own. Its children's places hang from its place.
- **A group is a slot, not a node.** It lives in a group table that the world owns, as draws, meshes and transforms do, and it is named by a `{ index, generation }` handle (CS-1049's rule 2). It has no children of its own to end, so it adds nothing to rule 1's closed list of node kinds. A group's place is a transform in the world's transform table, so one handle shape serves an anchor, a transform and a group as a parent.
- **Its look composes into its children's at write time.** Show prunes, as USD's visibility does, through the group's transform's hidden flag. Views intersect. Opacity and tint multiply.
- **A group carries no labels.** CS-832's precedence keeps its levels (host, feature, content and its ancestors, item), so semantic images don't change. A host that wants a group's label on its items sets it on each item.
- **Its parent is a handle too.** A group's parent can be an anchor, a transform or another group, and "An item's parent" has the checks, the cycle walk and the re-parent operation for it. Cycles are the case groups make possible: two groups that each name the other.
- **When a group ends,** its children don't end with it. By rule 3 they resolve to the world's root and the host is told once, and "An item's parent" says what that rewrites. A host that wants a group's items gone ends them. This matches what CS-1405 decides for a view whose world ends: the referrer stays, and its handle stops resolving.
- **An item's key doesn't include its group,** so moving an item to another group keeps its instance IDs. Its path does include its group, so a path changes when the item moves, as a USD prim's does when it is re-parented.
- **The owner answered A** (CS-1552, 2026-11-29): groups are an authoring tree applied to flat records at write time. The follow-up for groups is CS-1559. It needs the parent handle (CS-1557), since a group is one of the three things a parent can be.

### Editing

There are two kinds of edit, and they stay apart.

- **Feature edits** go through the content's edit layer and its writer (CS-831). Every item shows them.
- **Scene edits** add, remove, move, regroup and restyle items and parts. They are the host's state. The engine keeps no history of them, and offers no undo: a host keeps its own document, its own undo stack and its own collaboration, and applies what they say to the world. For the host, an item's place and its part overrides are plain data it can read back and save.
- **Saving a scene.** The engine doesn't save scenes yet (CS-1555 A, 2026-11-29). The host owns its scene document, and the model maps onto USD closely enough that a host, or a later writer, can save it as a USD layer. A scene document is a format others would write, so it is a one-way door. It waits until CS-559 has a USD source that can read one back, and then the question is asked again.

## How the model fits the lifetime and boundary design (CS-1049)

CS-1049's design has three relations and ten rules ([lifetime-and-boundary.md](lifetime-and-boundary.md)). This is where each concept of the model sits in them, rule by rule, and where it doesn't fit.

**Fits.**

- **Rule 1, the tree.** Its list of node kinds is closed, and the model adds none.
  - Content with its placements (the items) is in the list. A world contains its placed content, and content not yet placed is contained by the source runtime.
  - A tileset and the globe are in the list, contained by their world.
  - Content a source opens through `SourceHost.reference` is contained by the content that opened it (see "Content as content's child").
  - A group is a slot in the world's group table, as a draw is in its table, and a part is data in its item's own state, as a tile is in its tileset's. Neither is a node.
- **Rule 2, handles.** An item's parent is a handle `{ index, generation }`, resolved at use (see "An item's parent"). A group is named by one. The re-parent operation rewrites the subtree's anchor slots, and an orphan's reset to the root's. A view's bit in an item's view set is cleared inside the engine by CS-1511 (row 1) before the slot is reused, and the public form is CS-102's (row 10, item 5 below). The cycle check and the re-parent operation are this item's own.
- **Rule 3, dependents.** As amended (CS-1556 A), the line is who set the parent handle. An item whose host-set transform or group parent ends resolves to its world's root and is reported once. An anchor parent can't end under an item, since `removeAnchor` refuses. An item the engine made for a reference ends with its parent item (see "Content as content's child").
- **Rule 4, counted use.** The decode cache is a pool contained by the source runtime. Its users are the submits waiting on an in-flight decode, and the pool's own retention of a stored result, which rule 4 as amended counts as one use (CS-1556 A; see "The decode cache").
- **Rule 5, no table keyed by a node.** The model holds its per-item state on the item or in a slot table its container owns: part overrides, an item's animation controllers, a group's look. It adds no `Map`, `WeakMap`, `Set` or `WeakSet` keyed by an item, a group or a part, and the cache is keyed by values that aren't nodes. Two tables keyed by an item exist today: `Tile.items` (`streaming/Tile.ts:203`) and `placed` (`source/content.ts:173`). They are tile state and content state, which Appendix B's check passes, but the item merge converts them to slots on the item.
- **Rule 6, one way to end.** Items and groups end through the tree and the slot tables. A group's transform ends through the world's transform table, and the cache's entries through their pool. No device method ends any of it.
- **Rule 8, capabilities.** `SourceHost.reference` is an inlet on the frozen host object. The handle it returns is frozen and holds functions only. Its `release` has an empty parameter list, so it is an outlet by rule 8's definition, annotated like any inlet. The cache adds no inlet: it is an optional field on `SourceJobs.submit`.
- **Rule 9, annotations.** The reference inlet and the cache field carry their outcomes as annotations on their schema nodes, in CS-1512's format (row 5), not as rows of a table.
  - `SourceHost.reference` takes an `AssetRef` as plain data, the part's key, a load policy (all, none or by view) and bounds. Its byte charge is a small per-call budget (strings at 2 bytes a unit). A refusal throws to the source, and so does a call after its container ends. Its apply rule is that the engine resolves the locator through resolvers the host allows, opens one child content per resolved declared name, and returns a frozen handle.
  - The handle's `release` takes nothing. After its container ends it does nothing, since ending the parent ended the child.
  - The cache field's annotation is under "The decode cache".
- **Rule 10, thread kinds and declarations.** The reference handle is a `handle` in the protocol table, not a `snapshot`, and its options are plain data, since in worker mode they cross threads. A declaration, `SourceCapabilities.references`, is copied at open and enforced at the inlet where its effect happens: content that declares none can't call it, as `pushes` is.

**Doesn't fit, or changes it.** The first and fourth of these were the two rule changes the owner answered (CS-1556 A), and `lifetime-and-boundary.md` now has both.

- **A child content's placements were an exception to rule 3's sentence on items, and the rule now says so.** It said "An item whose parent ends doesn't depend on it", with no exception. An item the engine made for a `reference` is a dependent by rule 3's first sentence, and ends with its parent item. The line between them is who set the parent handle: the host, or the engine for a reference (owner, 2026-11-29, CS-1556).
- **A source names a locator, and the engine opens it.** That widens a trust boundary: a locator read from a file's bytes reaches the host's resolvers and its credentials. CS-966 keeps a source's credentials on their origins, and that must hold here: a child gets only what its own resolver gives for its own origin, never its parent's headers or credentials. Which resolvers and origins a reference may reach is the host's policy, as plain data. The owner answered that this is the host's policy, in plain data (CS-1553 A).
- **`removeTransform` frees a subtree today.** The change above, to stop the free at every item or group, is the follow-up for the parent handle's.
- **The cache and rule 4's wording, now amended.** Rule 4 said a counted resource "ends with its last user's release, never before", which read as forbidding a pool that keeps a stored result after the last waiter is done. Rule 4 now counts the pool's own retention as one use, released at eviction or invalidation (owner, 2026-11-29, CS-1556).
- **Content under the engine** (the shape the owner didn't choose, CS-1554) would have changed rule 1, which has a world contain its placed content, and Appendix D's row 1, which writes it. Neither changes.

## For the public API review (CS-102)

Names here are working names. Each is a change the review should take up, with a recommendation.

1. **One item class.** Merge `SceneItem` (`scene/SceneItem.ts:278`) and `ContentItem` (`source/content.ts:926`) into one `SceneItem`, with one `World.add(content, options)` and one options type. `World.items` lists all of them. _Recommended._
2. **The dual-position parameter's name.** `SceneItemOptions.placement` is a number from 0 to 1 that moves vertices toward a second position. It clashes with `ModelPlacement`, `PlacementOptions` and the transform graph's "placement" (content sitting at a node). Rename it, for example `dualPosition`. _Recommended._
3. **An item's place.** A parent handle (an anchor, a group or a transform, in the item's world) and `matrix` on the item, both changeable. `TilesetOptions.anchor` moves to the item. `PlacementOptions.modelMatrix`, `at` and `anchor` fold into these. The parent is a handle, as CS-1049's rule 2 has it. A bare `TransformHandle` has no world (`scene/world/types.ts:409`), so the public parameter should be a world-tagged object (a group, an anchor), which the world checks is its own. The review names those types, and what `AnchorHandle` becomes.
4. **Models.** `ModelResource` becomes the `gltf` kind's content, `ModelPlacement` becomes a `SceneItem`, and `ModelResource.place` becomes `World.add`. Keep `Engine.loadModel` as shorthand (CS-556), and decide whether `Engine.uploadModel` stays.
5. **Views, not bits.** Replace `viewMask: number` with `views`, a set of `View`s that the engine turns into bits. A removed view leaves every set, so its bit can't carry over to a new view. `Engine.viewBit` stays for the records tier only. This is CS-1049's row 10, which chooses between views named by handle and a mask built from views at each call that the engine checks. CS-1511 clears a removed view's bit inside the engine, but not a bit a host stored.
6. **Parts.** `item.part(path)` gives a part handle with `matrix`, `show`, `opacity` and `tint`. Paths are `/`-separated node names, with the node's index in the file where a name repeats or is missing (`/body/node[12]`). The review settles the syntax and its escaping.
7. **Groups** (CS-1552 A). `world.addGroup(options)` makes a group and returns its handle, and an item's or a group's parent may name it.
   - **Re-parenting.** `world.setParent(child, parent)`, a working name, for items and groups. It refuses a parent that doesn't resolve, one that is another world's object, and one whose chain of parents reaches the child (a cycle). It rewrites the subtree's anchor slots and writes no draw record.
8. **Animation.** `item.animations`, with a controller per animation: play, pause, rate and time offset on the scene clock.
9. **The globe.** CS-552's `world.add(globe, { anchor: earth })` becomes `{ parent: earth }` under item 3. Its layers are named as parts (`/imagery/<key>`) and take no overrides. The review names the globe's content type.
10. **The records tier.** Which of `World.addMesh`, `addDraw`, `addTransform`, `addMaterial`, `addPointMesh`, `addPatchMesh` and `addBrep` stay public. _Recommended:_ application geometry goes through the in-memory kind (`HostContent`), B-reps through the B-rep sink, and the rest become engine-internal or `@experimental`, because a draw made outside content has no item, no stable ID beyond the host's, no edits and no owner but the world.
11. **`SourceHost.reference`** (CS-1553 A): its name, its handle's, the `references` declaration and the host's reference policy. The child content is contained by the content that opened it, and its wants go through that content's `BudgetClient`. Bounds: a depth (`MAX_REFERENCE_DEPTH` is a working name), and refusal of a child whose declared name is its own ancestor's.
12. **`SourceTick` carries item places.** A source's selection must see every place its content is drawn at, not only views (item 3). This changes an `@experimental` seam type.
13. **The decode cache's surface** (CS-1554 A, CS-1558). An optional `cache: { key }` on `SourceJobs.submit`, and an engine option for the pool's retention (`MAX_CACHE_BYTES` is a working name). _Recommended:_ both `@experimental`, since the field changes an `@experimental` seam type and the option tunes memory, and no host relies on a default yet.
14. **USD's words.** Keep "content", "item", "part" and "group", since an item isn't a prim with opinions, and the engine has no stage. Use USD's word only where the meaning is the same: "reference", "payload", "variant", "instance". _Recommended._

## Questions for the owner, answered

Each was framed by the architecturally right answer: no host relies on today's behavior yet. The owner answered all four on 2026-11-29, and chose A each time, which was the recommendation. The rule changes below them are CS-1556.

1. **Groups, and the rule from 2026-11-08 that put all hierarchy in the reference frame tree.** Answered A (CS-1552).
   - **A. Groups as an authoring tree, applied to flat records at write time.** A group is a slot in the world's group table, named by a handle, and its place is a transform. Its show prunes, and its views and look compose into its items' records when changed. A parent is a handle with a cycle check, and an item whose group ends resolves to the world's root. The renderer stays flat, and nothing walks the tree per tick. Hosts need to name and hide sets of items, USD, glTF and 1.x all have this, and the cost falls on changes, not ticks.
   - B. No groups. Hosts keep their own hierarchy and set each item themselves, with transforms through the transform table.
   - C. A scene graph walked per tick.
2. **Cross-kind references: may a source open other content as its children?** Answered A (CS-1553). It widens a trust boundary, since a locator read from a file reaches the host's resolvers.
   - **A. Yes, by the host's policy.** It goes through `SourceHost.reference(ref, { part, load, bounds })`, for content that declares `references`. The engine resolves the locator only through resolvers the host allows, by a policy in plain data (resolvers and origins). It gives the child no credential of its parent's (CS-966). It opens the child content contained by the parent content, with its wants going through the parent's `BudgetClient`, and places a child item under that part in every item of the parent. A child item ends with its parent item. With `load: "by-view"`, it loads as a payload, through the shared budget. Same-kind references stay inside the source. This is the point where USD, glTF 2.1 and 3D Tiles meet, it keeps every source's composition its own, and the host decides how far a file may reach.
   - B. No. A host reads what a source reports it couldn't open, and places that content itself.
   - C. A, but only for first-party kinds until after the API review.
3. **One content across worlds.** Answered A (CS-1554).
   - **A. One world each, with a shared decode cache.** Content belongs to one world, as today. A second world opens the same declared name again, with the same feature IDs, and the decode cache (a pool in the source runtime, counted and charged) saves the second fetch and decode. Edits don't cross worlds: a host that wants them in both applies them to both. A source sees one world's scene clock, writes draws into one world, and has its labels kept by one world, and content whose time matters can't serve two clocks with one selection. It fits CS-1049's rule 1 as written.
   - B. Content stays contained by the engine's source runtime from open to end, and items in any world refer to it, with one selection, one cache and one edit layer. It needs a rule for each of the three contracts that name one world, and changes CS-1049's rule 1 (a world contains its placed content) and Appendix D's row 1.
4. **Saving a scene.** Answered A (CS-1555). A scene document is a format others will write, so it is a one-way door.
   - **A. Not in the engine for now.** The host owns its scene document, and the model maps onto USD closely enough that a host, or a later writer, can save it as a USD layer. The question is asked again after CS-559 has a USD source to read it back.
   - B. A JSON scene document with a 0.x version, as the change-set format has (CS-862 A).
   - C. USD as the engine's scene format, with a writer, from the start.
5. **CS-1049's rules 3 and 4.** Answered A (CS-1556).
   - **A. Amend both.** Rule 3's line is who set the parent handle: the host (the item resolves to the root when its parent ends) or the engine for a reference (the item ends with its parent item). Under rule 4, a pool's own retention counts as one use. The chief of staff made both edits in [lifetime-and-boundary.md](lifetime-and-boundary.md) on 2026-11-29.
   - B. Leave the rules as written.

## Follow-ups for the main session

The main session filed these on 2026-11-29, from this note and the owner's answers. CS-1562 and CS-1563 are proposals (CS-686); the rest are planned.

| Item | State | Project | Title | Needs |
| --- | --- | --- | --- | --- |
| CS-1557 | planned | CS-191 | The parent handle: one item class with a place of its own. `SceneItem` and `ContentItem` merged, a parent handle and `matrix` per item with the cycle check and the re-parent operation (subtree anchor slots included), `removeTransform` keeping items and groups alive, `Tile.items` and `placed` converted to slots on the item, selection over each item's place | CS-554, CS-102, CS-1511 |
| CS-1558 | planned | CS-191 | The decode cache as a pool in the source runtime: an optional `cache` field on `SourceJobs.submit`, single-flight counted use, its byte charge and annotation, invalidation by name from the runtime's one invalidation path, and an epoch per name | CS-1511, CS-1512, CS-1554 |
| CS-1559 | planned | CS-191 | Groups, applied to records at write time | CS-1511, CS-1552, CS-1557 |
| CS-1560 | planned | CS-191 | Content as content's child, with cross-kind references through `SourceHost.reference`: content contained by content, its annotations, the `references` declaration and the host's reference policy | CS-1511, CS-1512, CS-1553 |
| CS-1561 | planned | CS-17 | A curvilinear map that folds where content sits is caught: its Jacobian determinant is checked over each draw's bounds. It comes from the transform graph, not from this note's design, and is listed because it was filed in the same round | none |
| CS-1562 | proposed | CS-191 | `HostContent`: an in-memory content kind for application geometry | CS-554, CS-102 |
| CS-1563 | proposed | CS-191 | glTF nodes as named parts with overrides, and animation per item on the scene clock. This is the amendment to CS-556 that this note proposed, filed as an item of its own because CS-556 merged | none |

The four decisions (CS-1552 to CS-1555) and the rule change (CS-1556) are answered, and no item waits on the owner. CS-1511 (row 1, the tree) already clears a removed view's bit from every item's and draw record's view mask, so it needs no amendment from this note.

## Risks

- **Selection per item's place** multiplies the selection's work by the items with different places. Most scenes have one item per content. A scene with many copies of one tileset at many places should use an instance array, not many items. CS-554's Dyno measurement should include a case with two items at two places.
- **Part paths depend on node names,** and glTF doesn't require them to be unique. The index fallback is stable while the file is, and changes when the file is edited. A source that knows better names (USD's prim paths) gives its own.
- **Group changes other than show and place** write a record per affected draw. Changing the tint of a group of a million draws writes a million records once. If that shows in Dyno, a group's look can become a GPU-side entry per group, read in the cull, at the cost of one more lookup per draw.
- **Re-parenting recomposes a subtree.** The operation writes no draw record, but it walks the subtree to rewrite anchor slots, and the next tick composes every transform below the child. A host that re-parents a large group each tick pays for that each tick. The cycle walk is bounded by the chain's length, which is at most the transform table's size.
- **The decode cache holds memory** that no content asked for. Its limit (`MAX_CACHE_BYTES`) and its eviction of results nobody is waiting on bound that. Dropping every entry of a name at any invalidation is coarse: a source that pushes often will rarely hit. Whether to narrow it by key is for the item that builds it, with a measurement of the second open's saving.
- **glTF 2.1 is a draft.** Its external references and node bounds are listed in its tracking issue, with schema and normative text still to come (scene-items.md). What this note says of it is a reading of that issue, and CS-556 proposes a follow-up when Khronos publishes.
