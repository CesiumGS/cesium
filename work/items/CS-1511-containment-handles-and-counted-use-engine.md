---
id: CS-1511
title: "Containment, handles and counted use: Engine, World and View end their children through dispose(), and no table is keyed by a node"
kind: work
state: planned
created: 2026-11-28
project: CS-191
needs: [CS-1049, CS-972, CS-1405, CS-1518]
---

> **Planned** from CS-1049's design (`docs/design/lifetime-and-boundary.md`, Appendix D, row 1), merged on 2026-11-29 on the owner's CS-1481 A. The appendix lists what this row builds and its tests.

## Done when

- Containment is one shared primitive that every container uses: `dispose()` on Engine, World and View, with `destroy()` kept as an alias until CS-978. `removeWorld` takes out, then disposes. Create on a dead container throws.
- The 26 tables in Appendix B become slot tables, members of their node, or bits per view slot.
- The pools: views acquire and release render targets, and `stringIds` moves into the Engine.
- View IDs gain a generation, and a view's bit is cleared from every mask before reuse.
- `View.world`, links and standing queries hold handles. Dependents end through their target's container, and a view whose world ends stays (CS-1405).
- Tilesets are contained by their world (this also settles CS-1485's destroy).
- CS-88's four notes, and CS-1318's test and Minors.
- Tests: `test/ownershipTree.test.ts`, and the table check and the device test in `test/seams.test.ts`.

## Note (2026-11-29, from a host)

`Tileset3D.anchor` throws ("the tileset has no world yet") until `world.add` has made an item, and a loaded tileset that no world draws is missing from `Engine.tilesets`. So a host holding a content's tileset before any view shows it can't read its placement. With tilesets contained by their world (this item), the tree should settle when a tileset belongs to its world: at creation, so its anchor and its place in the engine's lists are readable at once, or a stated state before it's added.

## Note (2026-11-29, a second report)

A host application reported again that `Tileset3D.anchor` and `.world` throw until an item exists, so it can't read where a loaded tileset hangs before adding it to a world.

Needs CS-1518 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: Tileset anchor and world settle semantics (placement readable before drawn, hanging under any transform node) are what CS-1518's design reshapes.
