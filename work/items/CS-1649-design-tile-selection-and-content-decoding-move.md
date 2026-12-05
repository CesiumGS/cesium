---
id: CS-1649
title: "Design: tile selection and content decoding move into cesium-runtime: what moves, the engine's seam to it, threads and memory, and what stays in TypeScript"
kind: work
state: done
created: 2026-11-29
project: CS-1648
needs: [CS-1457]
claimed_by: orch-11-CS-1649
---

## Done when

- A design note in `docs/design/` says which parts of tile selection (traversal, screen-space error, the request queue, the cache) and of content decoding (tileset JSON, glTF and 3D Tiles payloads, Draco, Basis, meshopt) move into cesium-runtime, and which stay in the engine's TypeScript.
- It defines the seam between them in the terms of the content-source seam (`docs/design/content-source-seam.md`): what crosses, as which buffers, on which thread, and who owns memory and cancellation.
- It measures or cites the costs that decide it: WebAssembly size and start time, copies across the boundary, and today's selection and decode times in Dyno.
- It says what Cesium Native would share, from CS-1457's answer.
- Options with a recommendation, and decision items for the owner. The note settles none of them.

## Notes

The owner, 2026-11-29: "we need a cesium-runtime project if we don't have that already, and the milestones should be things related to its vector rendering runtime, tile selection and decoding moving to it, integration with cesium-native, etc. those milestones probably all go in alpha.1".

CS-1437 (a tileset's JSON parsed and flattened in the runtime's decoder) is its first piece and joins the same milestone, CS-1651.

Not decided here:

- The relationship with Cesium Native, which is CS-1457's.
- Off-main-thread selection in TypeScript (CS-98, CS-464), which stands until this design's answer.
- The styling runtime's packaging (CS-1342).

## Note (2026-12-05, one pipeline)

The owner chose "Yes, one pipeline" (2026-12-05), after CS-1787's decoded tile: the decoded tile is cesium-runtime's one tile output for every source, 3D Tiles included (a glb decodes into the same structure). Transcoded sources (MVT, PMTiles, PostGIS, GeoParquet, GeoJSON, KML, CZML) plug into the same tile tree, selection, cache, memory budget and request queue. A viewer has one interface: select tiles, receive decoded tiles. Drawing and the view-dependent pieces (geomorphs, curved-map warps) stay with each renderer, as CS-1649 decides. Measured in Dyno against today's TypeScript path before anything gives way. Writing tiles to files is a non-goal (the owner, 2026-12-05).

## Note (2026-12-05, what the design starts from)

The owner, 2026-12-05: "i assume that the selection and decoding design will be informed by our 2.0 implementations and ideas (handling all of the prediction stuff, sharing caches across worlds, selection based on multiple viewports, selection for physics and ray queries, etc.)". So the design starts from 2.0's own selection, as built and as designed, and says where each piece goes in the runtime, or why it stays in the engine:

- **Today's selection:** `docs/design/tile-selection-and-memory.md` and the tile-tree kit as built (budgeted selection, stepwise traversal, touch-order eviction, deadlines, occlusion feedback, casters, level-of-detail transitions and geomorphs, curved-map warps).
- **Prediction:** prefetch along camera velocity and at flight destinations, deadlines for tiles the camera's motion will reveal, and CS-320's prefetch band sized by hit rate.
- **Caches shared across worlds:** one cache and one memory budget across every world and view in an engine (the host-owned budget, CS-321 and CS-322; scene items across worlds, CS-572).
- **Several viewports:** selection over many views at once, with view weights and fair queueing of an origin across tilesets (CS-318).
- **Selection for physics and ray queries:** a non-view client asks for full detail where it needs it (bodies, rays, picks, heights and clamping), not where the camera looks (CS-672's physics region of interest, from CS-1741).
- **The one pipeline** (the owner, 2026-12-05): 3D Tiles and every transcoded source go through the same selection, cache, budget and request queue, producing CS-1787's decoded tiles.

Each piece is measured or cited in Dyno against today's TypeScript path before anything moves.

## Note (2026-12-05, selection algorithms)

The owner, 2026-12-05: "and the rest of the budgeted selection algorithm implementation, the 1.x style selection algorithm for parity, any other selection algos we want to try (should be selectable and configurable through the runtime)". So the selection that moves into the runtime covers:

- **`Budgeted`, complete:** today's policy (`packages/core/src/streaming/Budgeted.ts`, the globe's `GlobeBudgeted.ts`) and the parts of `docs/design/tile-selection-and-memory.md` not built yet.
- **`Stepwise`, for parity:** 1.x's default base traversal as reproduced in `packages/core/src/streaming/Stepwise.ts`, for fair comparisons and selection parity tests against 1.x.
- **Other algorithms to try:** room for new policies beside them.
- **Selectable and configurable through the runtime:** selection is a policy interface in cesium-runtime. A host picks a policy per tileset or source and sets its options (its screen-space error target, budgets, prediction, view weights) through the runtime's interface, and Dyno compares policies on the same scenes.

## Result (2026-12-05)

The design note is `docs/design/tile-pipeline-in-cesium-runtime.md`. Everything below is its proposal, not a decision. Under the one-pipeline answer, it proposes moving the tile table, traversal and screen-space error, every policy, prediction, the tile-level budget, eviction choice, the request order and every payload decode (tileset JSON, glTF and 3D Tiles payloads, Draco, meshopt, KTX2 with Basis, terrain, transcoded sources) into cesium-runtime, and proposes keeping drawing and the view-dependent stages (geomorphs, curvilinear warps, LOD fades, mixed-LOD clipping), the GPU occlusion test, uploads and GPU memory, the per-origin request window, image decoding and queries over what is resident in the engine (sections 4 and 5). Its proposed seam is a stateful session per engine, in a dedicated worker in browsers, ticked with views, interest regions, a grant and feedback, with decoding as pure jobs (section 6). That session would amend CS-1779's answer and CS-1457's section 4.3, which decision 10.1 names. Selection as a policy interface is the owner's; the note proposes its shape, with `Budgeted` complete, `Stepwise` for parity and room for others, compared in Dyno on the suite's tile scenes, L1 and L1′ (section 7). Costs are cited from run `2026-12-04T23-16-15-224Z-mac-apple` and the decoders' sizes, with selection's and decoding's own times "can't tell" until build item 1 adds them as Dyno metrics (section 8). A Dyno measurement of today's runtime module's size and start (`dyno lab stylingRuntime`, handle `m-2026-12-05T04-47-20-082Z-92c0`) was waiting for a quiet machine when the note was written. It writes out seven decisions for the owner (section 10) and twelve build items (section 11): seven new, and five that fall to existing items (CS-1662, CS-318 and CS-317, wholly or in part). It proposes retargeting those, CS-320, CS-319 and others to the runtime's session rather than filing duplicates, and recommends what happens to CS-272. It settles none of them.

## Note (2026-12-05, Lab baseline)

The stylingRuntime Lab baseline section 8.1 asks for is run 2026-12-05T07-30-17-457Z-apple-metal-3 (measurement m-2026-12-05T07-29-21-587Z-7e42).
