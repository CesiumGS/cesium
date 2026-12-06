---
id: CS-305
title: "The B-rep tiler: USD to 3D Tiles 2.0, coarse levels as meshes"
kind: work
state: done
created: 2026-11-13
project: CS-193
needs: [CS-304]
claimed_by: orch-11-CS-305
---

## Done when

A tiler writes the B-rep extension beside a fallback mesh, with coarse levels as meshes.

Detail: `docs/design/breps-and-geometry-queries.md`, "Order", step 9.

## Outcome

`tileUsd` and `tileBreps` (`packages/core/src/brep/tiler.ts`, with `tilerContent.ts`) turn USD's B-reps, read by `BrepSource.fromUsd`, into a tileset 2.0 reads: 3D Tiles 1.1's JSON with glTF content. `tileUsd` places each b-rep by its prim's world transform (turns and moves; one under a scale, shear or mirror is skipped with a reason). The finest level (geometric error 0) holds each b-rep as `BENTLEY_brep` beside its fallback mesh; every level above it is one plain mesh with no extension, within 1% of the tile's size and at least twice its children's error, leaving out b-reps smaller than that error unless they form a larger cluster (a pipe run). Each mesh states its real chordal error: the tessellator's bound, a grid cell on a trimmed face, and float32 rounding; coarse levels coarsen trimmed faces too. Each tile has its own center, which its transform adds back. Every tile names its b-reps by stable ID (`EXT_mesh_features` with an `ID` property). `upAxis` is required, as `metersPerUnit` is. `test/brepTiler.test.ts` builds USDA stages by hand, composes them with the subset reader, loads the result through `treeFromJson` and `parseGltf`, and checks the b-reps against the forms read and the meshes against the b-reps both ways, within the stated error, trimmed faces included. The tiler isn't exported: keeping it internal is the default until a command-line tool or an example needs it (orch-11's call). Not here: overrides for editing, a command-line tool (after CS-559), transforms that scale or mirror, and fallback meshes clipped to their trims. Closed by orch-11-CS-305 on 2026-12-05.

## Deviations

- NURBS entries in the extension (CS-1736's answer, C) aren't written: tiles store Bézier patches only, until the extension's schema and the client's direct split support NURBS entries.
