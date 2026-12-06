---
id: CS-1511
title: "Containment, handles and counted use: Engine, World and View end their children through dispose(), and no table is keyed by a node"
kind: work
state: done
created: 2026-11-28
project: CS-191
needs: [CS-1049, CS-972, CS-1405, CS-1518]
claimed_by: orch-11-CS-1511
---

> **Planned** from CS-1049's design (`docs/design/lifetime-and-boundary.md`, Appendix D, row 1), merged on 2026-11-29 on the owner's CS-1481 A. The appendix lists what this row builds and its tests.

## Done when

- Containment is one shared primitive that every container uses: `dispose()` on Engine, World and View, with `destroy()` kept as an alias until CS-978. `removeWorld` takes out, then disposes. Create on a dead container throws.
- The 26 tables in Appendix B become slot tables, members of their node, or bits per view slot (amended by orch-11, 2026-12-05: object references with a liveness check, and NodeSlots, in place of handles and a slot table for every node).
- The pools: views acquire and release render targets. `stringIds` into the Engine: moved to a follow-up; FeatureStyle compiles literal ids at construction, before it has an engine (amended by orch-11, 2026-12-05).
- View IDs gain a generation, and a view's bit is cleared from every mask before reuse.
- `View.world`, links and standing queries hold handles. Dependents end through their target's container, and a view whose world ends stays (CS-1405) (amended by orch-11, 2026-12-05: object references with a liveness check, and NodeSlots, in place of handles and a slot table for every node).
- Tilesets are contained by their world (this also settles CS-1485's destroy).
- CS-88's four notes, and CS-1318's test and Minors.
- Tests: `test/ownershipTree.test.ts`, and the table check and the device test in `test/seams.test.ts`.

## Note (2026-11-29, from a host)

`Tileset3D.anchor` throws ("the tileset has no world yet") until `world.add` has made an item, and a loaded tileset that no world draws is missing from `Engine.tilesets`. So a host holding a content's tileset before any view shows it can't read its placement. With tilesets contained by their world (this item), the tree should settle when a tileset belongs to its world: at creation, so its anchor and its place in the engine's lists are readable at once, or a stated state before it's added.

## Note (2026-11-29, a second report)

A host application reported again that `Tileset3D.anchor` and `.world` throw until an item exists, so it can't read where a loaded tileset hangs before adding it to a world.

Needs CS-1518 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: Tileset anchor and world settle semantics (placement readable before drawn, hanging under any transform node) are what CS-1518's design reshapes.

## Result (2026-12-05)

`scene/containment.ts` holds the containment primitive (`Container`), state kept on a node (`NodeSlots`, `SlotKey`) and counted use (`CountedPool`). The Engine, a World and a View dispose their children through it, and every creator on them throws once they are disposed, `Tileset3D`'s binding to a world included. The tables keyed by a node became state on the node, or bits per view number; view numbers carry a generation, and a removed view's bit is cleared from every mask that names views one by one before the number is handed out again: in the masks the owner set on a draw with per-view variants too, and never in a mask built as a complement. A view acquires its render target from a counted pool; whether a target is composited is decided each tick from its enabled views. `Viewer.destroy` removes its views before its world, since a world's end leaves the views that show it (CS-1405).

owner, 2026-12-05: A, merge as built; the API is reviewed at CS-102.

Merged with main on 2026-12-05, over CS-1645's device loss and CS-1919's pick window. After a lost device, the replacement raster counts the views' targets again, and each view's frame, overlay resources, probe, city light place and persistent image from the lost device are cleared from its slots. A view without a world draws an empty world made again on the replacement. `Engine.dispose` stops watching the suspended stages, and the views that draw are the enabled ones whose shown world is on the render context.

Deviations:

- `Engine.setSkyPack` still pending when the engine is disposed resolves `undefined`, where CS-88's note 4 says it rejects with an `AbortError`.
- `World.dispose` ends its children before it leaves its engine.
- The item's two host notes (a tileset's anchor and world readable before it is added) are left to CS-1518, whose design reshapes them.
- `SlotTable` and `Handle` are dropped: nodes keep their own state (`NodeSlots`) and name each other by object reference plus a dead flag.
- Complement masks are left whole (a bit above `highestViewId`). Limits: a mask naming a live view and a not-yet-handed-out one is never cleared, and once 32 views have been handed out a complement mask loses its "every view" meaning.
- `addTileset` on a disposed world now throws "Tileset3D: the world is disposed."
- `EMPTY_WORLD`'s capacities (`maxDraws: 1`, `maxMaterials: 1`, `vertexBytes: 4096`, `indexBytes: 4096`) are the least the engine allows, not the defaults.

Follow-ups for the main session to file:

- kind work, project CS-191: "stringIds become per-engine values a style's shader reads (override constants or a uniform), counted and released when the style unbinds instead of by FinalizationRegistry".
- Clearing per-view-number state before a number is reused, with a guard on the occlusion readback.
- View masks stored in their options rather than read back from records.
- Pair arrays searched by node identity.
- Rule 7's narrower exemption.
- One signal tree for the engine, its worlds and its views.
- Engine creators without a direct live check: `addTerrain`, `open`, `addHeightCapture`, `onTick`, `onAfterTick`, `loadModel`.
- A caster-mask case in the variants test.
