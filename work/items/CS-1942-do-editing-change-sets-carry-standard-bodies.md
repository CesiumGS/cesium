---
id: CS-1942
title: "Do editing change sets carry standard bodies: JSON Merge Patch for updates and GeoJSON geometry, inside the engine's own envelope?"
kind: decision
state: done
created: 2026-12-05
project: CS-579
decider: owner
answer: "A: standard bodies (Recommended): an update's patch is a JSON Merge Patch over a GeoJSON Feature, inserts carry GeoJSON Features, the CRS sits in the envelope until OGC JSON-FG's status is read; Mesh, StableIds, undo values and base versions stay the engine's"
answered_at: 2026-12-06T00:09:04Z
answered_via: question-tool
answered_by: owner
---

> **Source:** the owner, 2026-12-05, asked: "are there any other places in our overall design where we've reinvented something that an open standard would apply to and replace/make better?" A survey of the design notes found this case, and the owner asked for it to be filed. Basis: public commitment (a format others will read). Not yet checked with `hitld rights who` or `hitld precedent match`.

## Question

`docs/design/editing.md`, "Change sets", defines the engine's own JSON: `ChangeSet`, `ChangeOp` (insert, update, delete), `FeaturePatch` (properties set, or removed with `null`) and `GeometryData` (a named CRS, "GeoJSON's nesting" for vector types, or a mesh). CS-862 answered A: the engine's own JSON at 0.x, experimental until a second writer exists (built in CS-847). The parts have standard forms: `FeaturePatch`'s set-or-null-removes rule is JSON Merge Patch (IETF RFC 7396), and features and geometry are GeoJSON (RFC 7946), which dropped CRS; OGC JSON-FG adds a CRS and solids, and OGC API Features Part 4 covers create, replace and update (neither's status read yet). No standard bundles a multi-operation JSON transaction (WFS-T's `Transaction` is XML), so the envelope stays the engine's. Should the bodies inside it be the standards, so servers and tools apply them with no translation?

## Options and recommendation

- **A (recommended):** standard bodies inside the engine's envelope: an update's `patch` is a JSON Merge Patch over a GeoJSON Feature; inserts carry GeoJSON Features; vector geometry is GeoJSON geometry, with the CRS in the envelope until JSON-FG's status is read and it can carry it. "Mesh", 64-bit `StableId`s, `before` values for undo and base versions stay the engine's. A round on the change-set types and CS-847's serialization.
- **B:** keep CS-862 A's form as it is: names of our own whose semantics match the standards, mapped to them only inside writers.

## Answer

The owner chose A through the question tool on 2026-12-05. It amends CS-862 A's bodies; the envelope stays the engine's own JSON at 0.x.
