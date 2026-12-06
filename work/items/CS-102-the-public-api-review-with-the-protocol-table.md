---
id: CS-102
title: The public API review, with the protocol table and the façade's constraints
kind: work
state: planned
created: 2026-11-13
project: CS-437
needs: [CS-101, CS-430, CS-431, CS-432, CS-433, CS-454, CS-567, CS-572, CS-834, CS-1205, CS-1206, CS-1344, CS-1945]
---

The public API review, with CS-101's map and the façade's constraints. It also designs observed value types for in-place writes (three.js-style `camera.position.x = 5` becoming commands, owner 2026-11-13) and checks the API against three.js, Babylon.js and MapLibre idioms. Needs CS-101. The review collects the renames and open API questions the design notes left for it.

## Done when

- Set by its plan, and also, from the owner on 2026-11-21: the review covers the package and seam map (CS-834) together with the API, so package names, seams and API names are settled as one.

## Plan

`docs/superpowers/plans/2026-11-13-worker-facade.md`, its milestone table.

## Notes (2026-11-22)

- An outside reviewer made a first pass of this review on 2026-11-22. It covered the surface map, the systemic problems and a proposed order for this review. The pass isn't in the repository; its findings are filed as their own items, whose source lines name it.
- The owner's answers: tiers and names in one review (CS-975 B); `dispose()` everywhere (CS-976 A); alpha.1's packages may be renamed until this review (CS-973 C).

## Questions from CS-848 (2026-11-24)

CS-848's fix round (render features register passes in named slots) raised five API questions for this review, each with the executor's recommendation:

1. Splat picks return their own shape (`SplatPick`, `RenderFeaturePick`, with a string ID) beside CS-832's `PickResult`. Recommended: return `PickResult` once CS-815's stable IDs reach splats, and mark these provisional until then.
2. Free functions (`registerRenderFeature`, `pickRenderFeatures`) or methods (`engine.renderFeatures.register(world, f)`, `world.renderFeatures`)? Recommended: the method form, decided with the rest of the engine's surface.
3. Passes restate their slot's reads and writes, which must match exactly. Recommended: derive them from the slot, or let a pass declare less.
4. `RenderFeatureRayAdapter` is exported but no cast calls it, and `RenderFeatureRayHit` mixes `t` (a share of the segment) with accuracy in meters. Recommended: unexport it until casts call it (CS-1313), or settle the units now.
5. The ground and overlay slots are exported and always refused. Recommended: keep them, documented as reserved (CS-1311, CS-1312).

## Questions from CS-810 (2026-11-24)

CS-810's review (the imagery and terrain provider seam) raised these for this review. The branch makes `ImageryProvider.tilingScheme` an object, a major change, and adds 10 exports per entry. The fix round settles only `TileRange`: its rows count from the north under a specific name, or it stays internal. The rest is this review's:

1. `levelFor` and the parent rule make the engine's level heuristics public. Should they be?
2. `TileMatrix` gives sizes and origin in "northing radians" (Web Mercator y over the WGS84 radius), an unusual public unit. Keep it, or state them in a named CRS's units?
3. The quantized-mesh availability methods sit on the generic `TerrainProvider` interface. Move them to a quantized-mesh provider or a capability?
4. The `"heightmap"` `TerrainTile` variant publishes a data layout before any decoder exists (CS-1319). Hold it back until CS-1319 lands?

## Notes

CS-1205 (StyleOutputs and the composition order) and CS-1206 (the viewer-input interface) joined its needs on 2026-11-24, when the owner planned them ("Plan all four"): the review settles both shapes.

## Note (2026-11-29, CS-1049 row 10)

The public view bit is a mask that can't carry a generation (CS-1049's design, Appendix D, row 10). The review decides how it's exposed.

## Note from CS-1338 (2026-11-24)

The content-source seam's model is amended: content as keyed components, and every answer at a declared accuracy that can be refined (`docs/design/content-source-seam.md`, "The model: keyed components, and answers that refine (CS-1338)"). It gives working names for four shapes this review settles: the schema's identity (`FeatureSchema.identity`, `taxonomies`, late columns), component declarations with one owner each, the staged answer, and `Placement`. Its question 2 asks the owner whether this review reserves them before it approves the seam (recommended), and its question 1, the key text of an integer key, which hosts save, is answered by CS-1363 (decimal).

A question for this review from CS-1338's fix round (the design's question 3): how a content source supplies a B-rep's face materials, since `DrawSink` creates no material. A: a B-rep sink that takes plain data, face material records included, uploaded by the engine as CS-556's model sink is (recommended). B: material records on `DrawSink`. The design assumes A until this review decides.

A second one from that round (the design's question 4): edits to a component another source adds name that component's owner, which changes the change-set JSON form from 0.2.0 to 0.3.0. A: an optional owner field on each op, in 0.3.0 (recommended). B: no format change; such components stay read-only until CS-831's writers need them.

## Note (2026-12-05): merged now, reviewed here

The owner merged three changes as built and left their API to this review: "this seems functional but worthy of review at the whole api review, no? would you recommend merging it as is for now and then we clean up the API then?" (on CS-1511, answered "A: merge, review later (Recommended)").

- CS-1511 (containment): `View.world` is `World | undefined`; `removeWorld` no longer removes the views showing that world, so a host also calls `removeView`; `dispose()` and `disposed` on Engine, World and View, with `destroy()` an alias until CS-978; creating on a disposed container throws, as do `removeWorld`, `removeView` and `link` given another engine's nodes, and `setStarMap` and `setSkyPack` after dispose; `Engine.viewBit` returns 0 for a view that isn't the engine's (or should it throw?); `Engine.dispose` disposes tilesets.
- CS-218 (the orthographic camera): `Camera.setOrthographic`, `Camera.orthographic`, `CameraOrthographic` and `projectionFromOrthographicHeight` on core, all experimental ("A: keep, experimental (Recommended)"). `fitBounds`, `fitPose` and `ProjectionDolly` stay unexported until `@cesium/navigation` exists (CS-1123 A).
- CS-1947 (change sets carry standard bodies): three shapes for "a feature with its CRS": a sibling `crs` field (`ChangeSet.crs`, `FeatureVersion.crs`, `Override.crs`, `EditLayer.insert`'s and `replace`'s parameter), a wrapper (`SourceQueries.feature` returns `{ feature, crs? }`), and `SourceContent.crsOf` ("A: keep as built (Recommended)"). This review may make them one.
