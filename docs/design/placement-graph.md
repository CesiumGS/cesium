# A host's placement graph on 2.0 (CS-1518, design, 2026-12-04; review fixes 2026-12-05)

**What this holds:** How a host application's own placement graph maps onto 2.0: sites, contents placed relative to them, a small scale from geolocation, and content whose coordinates are Earth-fixed. It extends [transform-graph.md](transform-graph.md) (the graph of reference frames and curvilinear maps) and [bodies-frames-and-engineering-coordinates.md](bodies-frames-and-engineering-coordinates.md) (bodies, anchors and engineering coordinates). It builds on [scene-model.md](scene-model.md) (CS-572: an item's parent is a handle, and groups) and on [tile-pipeline-in-cesium-runtime.md](tile-pipeline-in-cesium-runtime.md) (CS-1649: tile selection moves into a session in cesium-runtime). It serves CS-1752's c1, and its build items are c2 to c5.

**What it read.** Main at `c628aaceb2`, 2026-12-04, and CS-1649's note as merged there (`89318d0fe8`), with the owner's answers to its section 10 as the main session filed them on 2026-12-05: 10.1 A, a session in a worker (CS-1833); 10.2, 10.3, 10.5, 10.6 (CS-1839) and 10.7 A; 10.4 open. Paths are under `packages/core/src/` unless they start with `docs/`, `test/` or `handbook/`.

**What to read first.** "The design in one page", then "Decisions for the owner".

**Words.**

- A **node** is any place in a world's transform table: the table's root (`World.root`), an anchor, or a transform (`World.addTransform`), and later a group (CS-1559). It is not a node of the graph of reference frames in [transform-graph.md](transform-graph.md) (the frames package's `TransformNode`), which the handbook's Georeferencing tab means in "Tilesets under nodes". A tileset reaches one of those through an anchor bound to it.
- A **site** is a host's unit of placement, such as a project on the ground.
- A **content** is something a host places: a tileset, a model, a draw, a light, or content a source opened.
- **Body-fixed** means in a body's fixed reference frame (the Earth's is ITRF, Earth-centered and Earth-fixed).
- The **session** is CS-1649's tile pipeline session in cesium-runtime: the tile table, per-tile state and every selection policy, in a dedicated worker in browsers (10.1 A).

## The need

A host has its own placement graph. Several contents sit in a site, each with a placement relative to it, and a site's placement sometimes includes a small scale from geolocation. The host wants to mirror that graph into 2.0 once, and have every content follow when its site moves. Two more needs came from a host placing reality data beside its own models under one site:

- an Earth-fixed tileset hangs under a site today only if the host passes the site's place inverted as a float64 `modelMatrix`, and rewrites it whenever the site moves;
- a content's bounds are readable only as `Tile.ownVolume`, in its anchor's coordinates, with the `modelMatrix` already in it.

The host withdrew its narrower asks (anchors relative to anchors, a scale in `placeAnchor`, more anchor slots) once shown this direction. This note keeps to the need under them: one graph, mirrored once, with every content under any node and every answer in any node.

## Where 2.0 stands

Checked in code, and by `test/placementGraph.test.ts` where it says so.

- **The transform table is already a tree of nodes.** `World.addTransform(matrix, parent)` (`scene/World.ts:1206`) composes parent × local in float64. A transform carries rotation, scale and shear. Moving a node is one `setTransform`, and every node below it is composed again on the next tick.
- **Most content already hangs under any node.**
  - A draw: `DrawOptions.parent`.
  - A model: `PlacementOptions.parent` (`scene/gltfModel.ts:183-190`).
  - A light: `LightOptions.transform` (`scene/lights.ts:32`).
  - The test "several contents under one site node follow it when the host moves it once" places a model, a draw and a light under one site node, moves the node once, and checks that each follows. "A scale node under a rigid site node" checks a 1.01 similarity on the node that holds the contents.
- **A reference frame is rigid.** A rig roots at a node named by `World.frameOf`, but only a rigid one: "a node whose matrix (or a parent's) scales or shears can't be a rig's reference frame" (`scene/World.ts:1375-1380`). The camera layer refuses the place with `NotRigidError` (`camera/CameraLayer.ts:631-633`), reports it, and keeps the view's last good placement and pose. The test "a rig roots at the rigid site node and refuses the scale node under it" checks it.
- **Tilesets hang only under an anchor.** `TilesetOptions.anchor` is fixed at load (`streaming/tilesetTypes.ts:169-183`). When the tileset joins its world, it makes its own transform under that anchor, which holds the `modelMatrix`'s change since load (`streaming/Tileset3D.ts:695-704`). Before that, `Tileset3D.anchor` and `Tileset3D.world` throw (CS-1511's notes).
- **Content a source opens has no place of its own.** Its models sit under their anchor, the Earth's by default (`source/types.ts:715-719`), and its items "draw in the same place" (`source/content.ts:11`).
- **A tileset's scale is read once, at load.** Each tile's geometric error is its JSON error times the largest axis scale of its transform, `modelMatrix` included (`streaming/Tile.ts:333-341`). A `modelMatrix` set at run time moves every tile's volume by the change (`Tileset3D.moveVolumes`, a walk over the whole tree) and keeps the load-time errors, as `TilesetOptions.modelMatrix` documents. The two tests under "a tileset's modelMatrix scale" check both.
- **Selection is moving into cesium-runtime.** Today selection runs in TypeScript and reads each view's camera in the tileset's anchor (`View.anchorCamera`). CS-1649's note moves the tile table, bounds, geometric errors, screen-space error and visibility into the session (its sections 4.1 and 6.1). The owner's answers put the session in a worker (10.1 A) and move `Stepwise` first, then `Budgeted` as built; each TypeScript policy gives way once Dyno shows no regression (10.6 A). The session's tick inputs (its section 6.1) carry views, interest regions, the grant and the renderer's feedback. None carries a content's placement or scale.
- **Answers come back in a few fixed places.**
  - `View.pickPosition` answers in the view's body anchor's coordinates, whatever the render root (`scene/View.ts:1225-1239`).
  - `View.toPixel` takes an anchor or `World.root` (`scene/View.ts:1133`).
  - `View.pickPoint` gives render space and the hit draw's anchor, with the item that drew it (`scene/pick.ts:69-160`).
  - `pickIn` (`packages/frames/src/pickIn.ts`) carries a pick to a node of the graph of reference frames or a catalog reference frame, not to a node of the world's transform table.
  - The table resolver already resolves any node to the table's root: an anchor by its place (`placeAnchor`), and a transform named by `World.frameOf` by its anchor's place times its anchor-relative matrix (`camera/tableResolver.ts:17-60`).
- **A tileset's body defaults to the Earth under a body-less anchor.** `resolveTilesetBody` (`streaming/tilesetBody.ts:163-194`) takes the option, then `3DTILES_ellipsoid`, then the anchor's body, and else the Earth. An anchor with no body adds no source, so the Earth wins (CS-1466).
- **The sun is a placeholder in Earth-fixed axes** (`Engine.sunDirection`, `scene/Engine.ts:856-861`), and every view has a body, the Earth by default (`ViewOptions.body`).

## The design in one page

1. **One graph.** A host's site is a node, and each content hangs under a node. The graph is the world's transform table, which already exists. Nothing new is walked per tick: a change is applied when it is made, as [scene-model.md](scene-model.md) has it.
2. **Anchors stay rigid roots of an eye.** An anchor's place in render space is set per view, and it is rigid. Precision within one anchor doesn't depend on how many anchors there are (see "When a site needs its own anchor"). A host founds a site on an anchor for a place of its own, cheap moves, a reference frame of its own and reach, not for precision.
3. **A rig roots at a rigid node.** A site's own numbers live in a rigid node. Geolocation's small scale goes on a node under it, which holds the contents.
4. **Every content hangs under any node** (c2). Tilesets and source content get the parent that draws, models and lights already have. In the session, a content's placement crosses the tick as one row when it changes, and views are carried into the content's coordinates, so a node's move walks nothing.
5. **Answers come back in any node's coordinates** (c3), from one float64 carry between nodes, and a pick names the content and the node it hit.
6. **A scale set at run time reaches selection** (c4), in the session, from the same placement row. No TypeScript stopgap.
7. **Content can say its coordinates are body-fixed** (c5), and the engine keeps it where it is on its body under whatever node it hangs from, from the views' placements of its anchor.
8. **Engineering coordinates:** a node's similarity covers a site's geolocation now. Shear and curvature go through a reference frame bound to an anchor, as built.
9. **Body-less nodes are first-class:** a node's body is its anchor's, and a body-less anchor's subtree has none. Defaults read the node, never the Earth by assumption.

## When a site needs its own anchor

**What gives precision.** Every transform's origin reaches the GPU split into a high part of whole meters and a low remainder. The cull kernel subtracts the anchor's eye from it, highs as integers, before any rotation: `relativeMatrix` in `shaders/cullTables.slang:172-184`, with `SplitPosition.difference`. The handbook's Precision tab has the arithmetic. So two sites 1,000 km apart under the Earth's one anchor draw with rounding of the same order as two sites under anchors of their own. It isn't the same rounding: the products are formed in another order, and Metal may sum them in another order still, as `cullTables.slang`'s own comment says. The only reach limit is the split's: a view hides an anchor's draws when its eye is more than 2³¹ m (about 2.1 million km) from the anchor's origin (`scene/anchorEyes.ts:24-27`, `shaders/common.slang:24-26`).

**What an anchor gives.** An anchor is a top-level node whose place in render space is set per view. The camera layer sets it from the world's resolver for every view on a rig. It does so for a view on the default rig too, once any anchor of its world has been placed with `World.placeAnchor`, and then re-places an anchor after a host's own `View.setAnchorPlacement` (`camera/CameraLayer.ts:93-99, 364-381, 593`). Otherwise a host sets it with `View.setAnchorPlacement`. The engine computes, per view, the eye in each anchor's coordinates and the rotation to the view's shading axes (`scene/anchorEyes.ts`). That gives four things a transform doesn't:

- **A place of its own per view.** A site drawn in its design space in one view and on the globe in another needs anchors placed differently relative to each other in the two views. A transform has one place per world. The camera layer places each view's anchors from the world's resolver, so their places relative to each other agree across views unless the resolver itself answers per view (a switch node in the graph of reference frames, [transform-graph.md](transform-graph.md)). Without one, a view whose anchors sit differently needs a world on the default rig where no anchor is placed with `placeAnchor`, and the host's own `setAnchorPlacement` in each view.
- **A move that composes nothing.** Moving an anchor changes one placement per view. Moving a transform composes its whole subtree again and uploads it: every tile transform under it, and, until the session lands, every tile volume of a tileset c2 hangs there (see c2).
- **A reference frame of its own.** An anchor can be bound to a catalog reference frame (`FramesResolver.bindAnchor`), and only an anchor's content is drawn through a curvilinear map that its neighbors aren't.
- **Reach.** A view hides an anchor's draws once its eye is more than 2.1 million km from the anchor's origin, so content where the eye goes far from the Earth (another planet) needs an anchor near it.

**When a transform is enough.** Content in a site. Sites on one body that the host moves rarely and never places per view, however far apart. And every site past the table's capacity: a world holds 31 anchors (`MAX_ANCHORS` is 32, and slot 0 is the root), so a host on the Earth has 30 for its sites besides the Earth's own.

**The host guide** (c6), in the handbook's Scene representation tab:

- Found each site on an anchor, and place the anchor in the body's fixed reference frame (`World.placeAnchor`, or a reference frame bound to it) with geolocation's rotation and translation: an anchor's place is rigid. Up to 30 sites per world on the Earth.
- Under the anchor, keep a rigid site node for the site's own numbers. That is where the host's camera numbers are, and where a rig roots (`World.frameOf(site)`), or the rig roots at the anchor itself.
- Under the site node, put geolocation's small scale on a scale node, and place each content under the scale node: directly, or under a node per content when a content moves within the site. Never root a rig at the scale node or below it: a reference frame must be rigid, and the camera layer refuses it (`NotRigidError`) and keeps the last good pose. An answer may still be asked in the scale node's coordinates; it comes back in the contents' own units (c3).
- Past 30 sites, or for sites the host never moves, hang the same pair of nodes per site under the body's anchor: it is as precise.
- Give the views a rig (`engine.cameras.setRig`), or place every anchor with `World.placeAnchor`: either way the camera layer places each view's anchors from the world's resolver. A host that places anchors per view itself (`View.setAnchorPlacement`) places none with `placeAnchor`, since the camera layer then replaces the host's placements.

## Every content under any node (c2)

**The rule.** Every content hangs under a node, given when it is made: draws, models and lights already do. A tileset and content a source opens take a `parent` node too. A tileset's own transform (the one holding its `modelMatrix`'s change) hangs under that node, and its anchor is the node's anchor.

- **The parent names its world.** A node object that knows its world (decision 1) makes a tileset loaded with a parent belong to that world at creation, so `Tileset3D.anchor`, its node and its world are readable before any view draws it. That is the settle point CS-1511's notes ask for. It follows CS-1554 A: content belongs to one world, and a second world opens it again.
- **The parent is fixed at load.** Re-parenting is CS-1557's (the parent handle, with the cycle check and the subtree's anchor slots). This rule is the part of CS-1557 that alpha.1 needs. CS-1557 widens it to one item class with a place per item, and keeps the option.
- **Several items under one node.** The test above covers draws, models and lights. The build item adds a tileset and a source's content under the same site node, moved once.

**A content's placement.** One float64 matrix carries a content's own coordinates (its JSON's, with its tile transforms) to its anchor's: the node's anchor-relative matrix, times the `modelMatrix`, times the root transform. Selection reads volumes and errors through it: in TypeScript until each policy moves, then in the session.

**In the session: what the tick carries.** CS-1649's section 6.1 names no input for a content's placement, and doesn't say in which coordinates a view's rows are. This design adds two inputs:

- **A placement row per content,** sent when its placement changes: the content's id, the float64 matrix above, and its revision. A content that never moves sends one row. The tile table keeps each tile's volume and error in the content's own coordinates, as CS-1437 flattens them, with no placement in them.
- **A view's rows per anchor,** each tick: the view's eye and axes in each anchor that holds the session's content (what `View.anchorCamera` and `scene/anchorEyes.ts` compute per view and anchor today), and that anchor's rigid place in its body's fixed reference frame as the view places it, for horizon culling and regions. A view has at most 31 such rows.

The session carries each view into each content's coordinates (the placement's inverse times the view's row for the content's anchor) and runs visibility and screen-space error there. A node's move costs one row and walks nothing. Horizon culling carries the body's ellipsoid by the same rows. The other way is for the engine to carry each view into each content and post a row per view and content: it needs nothing new in the session, but it grows with views times contents every tick. Recommended: the placement row. _Design_, cheap to change until CS-1843 fixes the tick's format.

**Where it is built.** The two inputs are part of the session's tick format: CS-1843 (CS-1649's item 3). Reading them in visibility and screen-space error is code every policy shares, so it is built with `Stepwise`, first in the session, under CS-1662 (CS-1649's item 4), and `Budgeted` (item 5) calls the same functions. CS-1843 specifies c2's session inputs, and c2's own item doesn't wait on it. c2's selection part joins CS-1662's item 4. The notes to add to those two items are under "Build items for CS-1752".

**Until the session: the one stopgap the order needs.** 10.6 A moves `Stepwise` first and `Budgeted`, the default, second, and each TypeScript policy gives way only once Dyno shows no regression. So TypeScript selection is what a host runs until CS-1662's items land, and c2's other parts (the parent at load, its world readable at creation, CS-1466's body rule) don't wait on the session. Until then:

- tile volumes stay in the anchor's coordinates, built at load with the node's anchor-relative matrix where the `modelMatrix` goes today, so a node's scale at load reaches the errors as a `modelMatrix`'s does;
- when `World.transformRevision` (world-wide) changes, the tileset composes its node's anchor-relative matrix again, compares it with the one its volumes were built with, and on a change moves them by the difference through the walk a `modelMatrix` change already takes (`Tileset3D.moveVolumes`).

It adds no selection code: it feeds a walk that exists, and it goes with the TypeScript path (CS-1662's share of CS-1649's item 12). The walk costs one transform per tile per move. A host that moves a site once in a while pays that once. A host that moves a node under a large tileset every tick pays it every tick until the session lands, so the guide says to put such content on an anchor.

## Answers in any node's coordinates (c3)

**One carry.** A float64 matrix that carries one node's coordinates to another's:

- within one anchor, `worldMatrix(to)⁻¹ × worldMatrix(from)`;
- across anchors, through each anchor's place: a view's placements at a tick (a pick uses its own tick's, `PickTick`), or the world's resolver without a view (`camera/tableResolver.ts`, which already resolves `World.frameOf` nodes);
- rigid between anchors, and any affine matrix within a chain, so an answer asked in a node with a scale comes back in that node's own units. Only a rig's root must be rigid; a parent and an answer's node may scale (decision 1);
- across a curvilinear map it throws `NonAffineRouteError`, and `pickIn` carries points through routes as it does today.

**What takes a node.**

- `View.pickPosition(x, y, { node })`: the position in that node's coordinates. Without one, decision 3's default.
- `View.toPixel(position, node)`: its anchor argument widens to any node.
- `View.pickPoint`: the pick adds the content it hit (the tileset, the model placement or the source's content, beside `item`) and the node that content hangs under (the host's node, never the engine's own per-tile transforms), with the hit in that node's coordinates (from `truePosition` where the pick resolved it, else from `anchorPosition`).
- A content's bounds in any node: a sphere and a box, carried by the same matrix, with the radius times the largest axis scale. It replaces reading `Tile.ownVolume` for a site's extent.
- `World.castRays` takes its `anchor` as a node by the same rule. It is listed so the API stays one rule. It isn't a clause of CS-1752.

These are new public members: decision 10.

**Precision and accuracy.** The carry is float64. Its rounding is about 10⁻¹⁶ of the largest coordinate along the chain, under a nanometer at the Earth's radius: that is the carry's precision. An answer's accuracy is the pick's: the depth buffer's, which CS-1464 found tens of millimeters short along the ray at about 50 m, and the content's own. A carried answer claims no more than the pick it came from. The host's check (picks on a tileset with a 1.01 scale agreed within 0.216 mm over 8 hits) is agreement between two computations, neither precision nor accuracy.

## A scale set at run time (c4)

**The rule.** The scale a content is drawn at reaches selection at run time, wherever it is set: on its node, on any node above it, or in its `modelMatrix`. It is built in the session only, from c2's placement row.

- **In the content's coordinates, a similarity's scale cancels.** The session tests volumes and computes screen-space error in the content's own coordinates (c2). There a tile's error and the view's distance are both in the content's units. Under a similarity (a rotation, a translation and one scale) their ratio is the same as in meters, so the error needs no factor, and a change of scale costs one placement row.
- **Under a non-uniform placement, the ratio of its stretches.** Let σmax and σmin be the largest and smallest singular values of the placement's linear part. A tile's error in meters is at most σmax times its error in content units, and the distance in meters is at least σmin times the distance in content units. So the session multiplies each tile's error, and the tileset's top-level error, by σmax / σmin. That never refines less than the drawn content calls for. It is exact for a similarity, where the ratio is 1, and conservative otherwise.
- **Why not one factor relative to load**, as the first draft had it: it isn't conservative. With a `modelMatrix` of diag(2, 1, 1) at load, a tile chain of diag(1, 10, 1) and a run-time change of diag(1, 2, 1), it keeps the tile's error at 10 where the drawn tile's largest axis scale is 20. Here the placement is diag(2, 2, 1), so σmax / σmin is 2: the tile's error of 10 content units becomes 20, against a distance in content units that is at most the distance in meters (σmin is 1).
- **Anything read in meters** (fog's density, dynamic screen-space error's height above the body) is read through the placement: a distance in content units times σmin, a height through the anchor's place in the body's fixed reference frame.
- **Against 1.x.** 1.x scales a tile's error by the largest axis scale and measures the distance in meters. Under a similarity the two agree. Under a non-uniform placement this rule can refine more than 1.x, never less, so a `Stepwise` parity scene with such a placement would differ. The build item names that case.
- **The screen-space error threshold doesn't change.** Only the errors follow the content's size.
- **Regions.** A region is geographic and stays where it is under a `modelMatrix`, as in 1.x. In the session it is a visibility rule: the geographic test holds only while the part of the carry above the content's root transform (the anchor's place in the view's rows, times the node, times the `modelMatrix`) is the identity within rounding. The root transform is left out: a region isn't moved by tile transforms, and 1.x carries it only by the change since load (`Tileset3D.ts` keeps regions in place). Otherwise the session tests the region's box and sphere carried with the rest, so culling never tests a region where the content isn't. Including the root transform would send a tileset with regions and a root transform down the carried branch and cull it in the wrong place; item 4's L1 parity check would catch that.
- **Where it is built.** In the session, with c2's inputs: the screen-space error and visibility functions every policy calls, built with `Stepwise` first (CS-1662, CS-1649's item 4) and called by `Budgeted` (item 5). c4 needs no item of its own: it joins CS-1662's items 4 and 5, with its tests named there; the default policy, `Budgeted`, meets c4 only with item 5.
- **No TypeScript stopgap.** CS-1752 and CS-1651 (where the session's selection lands) are both in alpha.1 (CS-530 needs both), so the order of the move needs none before the session. Until then a scale set at load reaches the errors (c2's stopgap), and a scale changed at run time moves the volumes and keeps the load-time errors, as today's documented rule. A stopgap would multiply errors where today's TypeScript policies read them, code that CS-1649's item 12 removes: built twice.
- **The tests**, when built: a scale of 2 set at run time on the `modelMatrix` doubles the screen-space error a fixed camera sees for every tile and changes which tiles it selects, and so does a scale on the parent node; a non-uniform placement refines at least as much as its largest stretch calls for. The current test that pins the load-time rule changes with it.

## Body-fixed content under a node (c5)

**The rule.** Content can say its coordinates are body-fixed: a working name, `TilesetOptions.coordinates: "parent" | "body-fixed"`, default `"parent"`. `"parent"` is today's meaning: under the body's anchor, the parent's coordinates are body-fixed anyway. With `"body-fixed"`, the engine sets the content's own transform to the inverse of its node's place in the body's fixed reference frame, so the content is drawn where it is on the body, whatever node it hangs from.

- **What it needs: the node's place as the views place it.** The node's place in the body's fixed reference frame is its anchor-relative matrix, then its anchor's place relative to the body's anchor. That second part comes from the views: each view's placement of the node's anchor relative to its placement of the body's anchor (`View.anchorPlacement`, at the tick). The camera layer's placements (any rig, or the default rig once anchors are placed with `World.placeAnchor`) agree across views unless the resolver answers per view, and a host's own per-view placements agree when it places every view alike.
- **Not `World.placeAnchor` alone.** It defaults to the identity and "moves no content by itself" (`scene/World.ts:1347-1353`). A host that places its site anchor only with `View.setAnchorPlacement` would get the content drawn offset by the site's full body-fixed position: about 6,378 km at the Earth's radius.
- **Views that disagree.** A content has one transform per world, so it can't be right in two views that place its anchor differently relative to the body's anchor. Then the engine reports it once, naming the anchor and the views, and keeps the transform the views last agreed on, or draws nothing until they first agree. The other way, drawing body-fixed content in the body's anchor's eye slot with the node only as its parent for answers, is right in every view, but it breaks "a content's anchor is its node's anchor", which c2 and c3 rely on. _Design_, cheap to change.
- **When the node or its anchor moves,** the engine composes the place again on `World.transformRevision` and the views' `View.anchorRevision`, compares it with the one in the content's transform, and writes the inverse on a change. The host no longer passes an anchor's inverse as a `modelMatrix`, and no longer rewrites it. Decision 4 asks whether body-fixed content stays on the body when its site moves (this rule) or follows the site after it is placed.
- **It must be rigid:** a route across a curvilinear map is refused, naming the map, and such content belongs under the body's anchor, where the map draws it.
- **Precision.** The inverse and the content's root transform both hold translations of about the Earth's radius, and they nearly cancel. Their product is formed in float64 on the CPU, so it rounds to about 10⁻⁹ m, then splits for the GPU as every transform does.
- **In the session,** nothing more is needed: the content's placement row (c2) includes this transform.
- **Its body** is the body its coordinates are fixed to, and decision 5's rule for the node doesn't apply to it.
- **The tests**, when built:
  - an Earth-fixed tileset under a site node under a site anchor draws at its Earth-fixed place, and stays there when the anchor and the node move;
  - the same, with the site anchor placed only per view (`View.setAnchorPlacement`, no `placeAnchor`): it draws at its Earth-fixed place, not about 6,378 km off;
  - two views that place the site anchor differently: the engine reports it once, naming the anchor.

## Engineering coordinates

A site's geolocation is a similarity: a rotation, a translation and a small scale. The anchor (or the rigid site node) carries the rotation and translation, and a scale node under the site node carries the scale ("a scale node under a rigid site node"). It is exact at the site's origin. Away from it, a design's flat axes leave the curved ground by d²/2R, the formula in [bodies-frames-and-engineering-coordinates.md](bodies-frames-and-engineering-coordinates.md): 0.78 mm at 100 m and 78 mm at 1 km. A projection's scale also changes across a site.

Content that must be drawn through its real coordinate reference system, shear and curvature included, goes under an anchor bound to that system's reference frame, with `rootTransform: "none"`. That is built (`test/tilesetFrame.test.ts`). A content under a transform node below such an anchor is drawn through the same route. Engineering reference frames beyond a similarity don't join CS-1752 unless the owner decides so.

## Body-less nodes (CS-1470's rule, for this graph)

A node's body is its anchor's body (`AnchorHandle.body`). A body-less anchor's subtree has no body, and nothing in it picks the Earth by assumption:

- a tileset's body (decision 5, CS-1466);
- horizon culling, which needs a body;
- height clamping, which needs a body's ground (`PlacementOptions.heightReference` is only for an anchor with a body);
- where answers default (decision 3);
- how a view is lit, and whether it has a sky (decisions 7 and 8, CS-1467).

## The five inputs, and what this design means for each

| Item | Recommendation | Why |
| --- | --- | --- |
| CS-1465, `pickPosition` in a given anchor's coordinates | **Fold into c3's build item.** Its tests (a body anchor, a local anchor under it, a body-less anchor) become that item's, with a transform node added. Close CS-1465 when that item lands. | c3 generalizes it: any node, not only an anchor, and `toPixel` and a pick's node by the same carry. Building it alone would add an anchor parameter that c3 widens at once. |
| CS-1486, `setRig` keeps the camera's numbers | **Build as filed,** with decision 6's option. It needs nothing from c2 to c5. | A rig's reference frame is any rigid node (`World.frameOf`; a scaled one is refused with `NotRigidError`), so a host with numbers in a site re-roots at the site's rigid node, never at the scale node under it (the guide). Keeping the numbers is a choice at the moment of re-rooting, independent of the graph. |
| CS-1470, body-less anchors are first-class | **Change it:** its rule reads "an optional node, defaulting to decision 3's", not "an optional anchor"; its audit table lists each API's node and body dependence; it needs c3's build item, so the audit checks the node APIs that exist. | The graph makes body dependence a property of a node (its anchor's body). The audit and the body-less test profile stay worth doing: they find what this note can't list. |
| CS-1466, a tileset under a body-less anchor has no body | **Fold into c2's build item,** with its rule written for a parent node, and decision 5's default. | c2 rewrites the same resolution (`contentAnchor`, `resolveTilesetBody`) to read the parent's anchor. Two items in one function would conflict. |
| CS-1467, a body-less reference frame lit by a given sun direction | **Change it:** a view may have no body (decision 7); the sun direction is given in the axes decision 8 chooses and carried to the view's shading axes each tick; and `Engine.sunDirection`'s placeholder becomes a per-view sun as [time-and-its-controls.md](time-and-its-controls.md) plans, with this as its override. Build it as its own item, after decisions 7 and 8. | A host's local reference frame is a node. Whether the direction's axes are any node's or the render root's is decision 8. |

## Build items for CS-1752

For the main session to file into CS-1752. Each needs CS-1518 and the decisions named.

| Clause | Kind | Project | Title | Needs |
| --- | --- | --- | --- | --- |
| c2 | work | CS-189 | A tileset and a source's content hang under any node: a `parent` node at load, its world, anchor and node readable at creation, CS-1466's body rule for a parent, and, until the TypeScript policies give way, volumes that follow the node through today's walk | CS-1518, decisions 1, 2 and 5 |
| c3 | work | CS-189 | Answers in any node's coordinates: a float64 carry between nodes, `pickPosition` and `toPixel` take a node, a pick names its content and node, and a content's bounds in any node (CS-1465 folds in) | c2's item, decisions 1, 3 and 10 |
| c4 | no new item | CS-1648 | Joins CS-1662's items 4 and 5 (`Stepwise`, then `Budgeted`, the default, which gets run-time scale with item 5): a content's placement read in the session's visibility and screen-space error, with c4's tests; CS-1752's c4 names CS-1662 (parent of both items) | CS-1843, c2's item |
| c5 | work | CS-189 | Body-fixed content under a node: `coordinates: "body-fixed"`, kept where it is on its body as its node and anchor move, from the views' placements of its anchor | c2's item, decisions 4 and 10 |
| check | work | CS-628 | A gallery page of a host's placement graph: one site, an Earth-fixed tileset and two models under transforms, a pick that names its content and node, and a run-time scale | the c2, c3 and c5 items, CS-1662 |

c5 needs c2's item because both change how a tileset's own transform is set (`Tileset3D.bindWorld`, `modelMatrix`). Built in that order, they don't conflict. CS-1486 and CS-1467 are filed already.

**Notes for the main session to add to CS-1649's items** (this branch edits neither):

- **CS-1843** (the session): the tick's inputs include a placement row per content, sent when it changes (the content's float64 matrix to its anchor, and its revision), and a view's rows per anchor (its eye and axes in each anchor that holds the session's content, and that anchor's rigid place in its body's fixed reference frame as the view places it). Source: this note's c2.
- **CS-1662**, its item 4 (`Stepwise` in the session): visibility and screen-space error run in each content's own coordinates, carried by its placement; a non-uniform placement multiplies errors by σmax / σmin; a region's geographic test holds only while the carry above the content's root transform (the anchor's place × node × `modelMatrix`) is the identity, so regions are not moved by the root transform; the L1 parity check catches a slip. Its tests add c4's: a run-time scale on the `modelMatrix` or on the parent node changes which tiles a fixed camera selects. Its item 5 (`Budgeted`) calls the same functions. Source: this note's c2 and c4.

**CS-1752's wording.** Its outcome says "anchors stay rigid precision roots", and CS-1518's title says "with anchors as precision roots". This note finds that precision within one anchor doesn't depend on the anchor. A wording for the main session, for CS-1752's outcome: "A host mirrors its own placement graph into 2.0 once and it works in alpha.1: anchors stay rigid roots, placed per view; every scene item hangs under any transform node; answers come back in any node's coordinates; a scale set on a node reaches selection; and Earth-fixed content keeps its place on the Earth under the node it hangs from." The last clause assumes decision 4's A; under B it reads "follows the node it hangs from once placed".

## Decisions for the owner

Each is a public API or a default, so each is the owner's (`hitld rights who`: owner, public commitment; `hitld precedent match`: no candidate).

1. **How a public API names a node.**
   - A: a node object that knows its world: `World.root`, an anchor, or `World.frameOf(transform)` (its name made optional), the keys the table resolver already takes; an anchor carries its world too. The engine refuses another world's node by its world, not by luck.
   - B: a bare `TransformHandle` (`{ index, generation }`), as `DrawOptions.parent` takes today.
   - Recommended: A. CS-1049's rule and [scene-model.md](scene-model.md) say the engine never takes a bare handle from outside, since one from another world can match a live slot here. CS-1554 A has content belong to one world, and a node that names its world states that world at creation. The same key then serves rigs, parents and answers. It is checked as rigid only where a rig roots at it (the camera layer's `NotRigidError`), never as a parent or an answer's node, which may scale.
2. **The tileset option.**
   - A: `TilesetOptions.parent` replaces `anchor` (an anchor is a node).
   - B: both, with `anchor` kept as a narrower alias.
   - Recommended: A. 2.0 is before its first alpha, so no host depends on the old name, and one option says one thing.
3. **Where answers default without a node** (`pickPosition`, `toPixel`, a pick's carried point).
   - A: the view's render root, the reference frame the camera's numbers are in (CS-1470's rule).
   - B: the view's body anchor, as `pickPosition` and `toPixel` do today.
   - Recommended: A. What a host gives the camera is what it gets back. For a view on the default rig, the render root is the table's root, and with the Earth's anchor at the identity it is Earth-fixed, so the answer doesn't change there. A host whose render root is a site's rigid node gets site coordinates without asking, which is CS-1465's case.
4. **What body-fixed content does when its node moves.**
   - A: it stays where it is on its body, and the engine re-expresses it under the node each time the node or its anchor moves.
   - B: it is re-expressed once, when it is placed, and follows the node afterward.
   - Recommended: A. It is what the host described (it rewrites the inverse whenever the anchor moves), and reality data surveyed on the Earth is right where it is: a site's geolocation moves the design to it, not it to the design. CS-1752's check reads "every content follows", which under A holds for the models and not the Earth-fixed tileset; the check would say the tileset stays on the Earth while the models follow. A host that wants B places the content with `"parent"` coordinates and its body-fixed place as the matrix.
5. **The body of a tileset under a body-less node** (CS-1466).
   - A: no body, so no horizon culling, unless the tileset declares one or the host gives one.
   - B: the Earth, as today.
   - Recommended: A. The Earth by assumption culls content in local coordinates against an ellipsoid that isn't there.
6. **Keeping the camera's numbers on re-rooting** (CS-1486).
   - A: an option, `setRig(view, rig, { camera: "keep" | "carry" })`, default `"carry"` (today's).
   - B: the same option with `"keep"` as the default.
   - Recommended: A. Carrying keeps the view still, which is what a host that doesn't know the new root expects.
7. **Whether a view may have no body** (CS-1467).
   - A: `ViewOptions.body: null`: no atmosphere, a clear-color sky, the sun's light outside air.
   - B: keep a body on every view.
   - Recommended: A. A body-less site placed at an invented spot on the Earth to get the sky and sun it wants is the workaround CS-1467 reports.
8. **In which axes a host gives a view's sun direction** (CS-1467).
   - A: any node's axes, carried to the view's shading axes each tick, as the view's override.
   - B: the render root's axes only.
   - Recommended: A. A host's local reference frame is a node, and its numbers may be in a node that isn't the render root. B is a subset of A, so A can follow later if B is chosen now.
9. **Precision roots chosen by the engine.**
   - A: not now. Precision within an anchor doesn't need them (see "When a site needs its own anchor"), and the guide covers when a host needs an anchor.
   - B: file a proposal for the engine to group content under anchors by where it sits, to bound per-tick composition, if a Dyno measurement shows moving nodes cost.
   - Recommended: A, with B's trigger stated: a measurement, not a guess.
10. **The public members c3 and c5 add:** `View.pickPosition`'s `node` option; `View.toPixel` and `World.castRays` taking any node; `CorePick`'s content and node; a content's bounds in any node; `TilesetOptions.coordinates` and its default `"parent"`; a source content's `parent`.
    - A: CS-1752's clauses (the owner's) decide that each capability exists; the API review (CS-102) decides each member's name and shape, as for every public member.
    - B: the owner decides each member's shape now, before the build items, and CS-102 reviews only names.
    - Recommended: A. The capability is already committed in CS-1752's clauses, and CS-102 reviews the whole surface at once. Decisions 1 to 3 settle the parts that shape the rest: how a node is named, the tileset option and the default.

## What CS-1511 needs from this design

- **A parent that names its world,** so content belongs to its world at creation (decision 1, c2): its anchor, node and world readable at once.
- **Content's parent is a handle,** not containment: the world contains the content, and the node is a relation that can end. When a transform or group parent ends, the content resolves to the world's root and is reported once ([scene-model.md](scene-model.md), CS-1049's rule 3). An anchor parent never ends under content: `removeAnchor` refuses while anything hangs under it.
- **The tables CS-1511 converts** gain no new table keyed by a node from this design: a tileset's node is its own transform's parent, kept in the transform table.

## Not decided here

- CS-1511's containment model. This note says what it needs from the graph, above.
- Precision roots chosen by the engine, beyond decision 9's options and recommendation.
- Engineering reference frames beyond a node's similarity scale joining CS-1752: built for anchors bound to a reference frame, and the owner's to add.
- The public names (`parent`, `coordinates`, the node object): working names until the API review (CS-102), as decision 10 asks.
- Re-parenting, one item class and groups: CS-1557 and CS-1559.
- The session's tick format: CS-1843's. This note says what it must carry for placement, not its layout.
- Whether CS-1752 may wait on CS-1662 for c4. This note finds no stopgap is needed while both are in alpha.1; if either leaves alpha.1, that is the owner's scope call.
- CS-1752's outcome wording and CS-1518's title: proposed above, for the main session.
