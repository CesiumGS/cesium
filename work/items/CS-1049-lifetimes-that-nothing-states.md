---
id: CS-1049
title: "One lifetime and boundary design: an ownership tree, and capability objects at every seam"
kind: work
state: done
created: 2026-11-22
project: CS-191
claimed_by: orch-11-CS-1049
---

> **Committed by the owner (2026-11-25): "Yes, one note".** CS-848's fourth round with new Importants made the owner ask for a step back: "the looks like a patch chain, no? let's take a step back. we already thought about disposal techniques hard before, right? was our design from that wrong? how does this intersect with that work? we need to think about this as a holistic system". On CS-1338's patch chain the owner asked for the same look. Two read-only reviews found one missing design behind both chains. This item grows from the Fable seams review's finding 14 (Minor, a paragraph on who destroys what) into that design, due before alpha.1 because render features are public there. It folds in CS-1318.

## What the reviews found

- **Lifetime.** The earlier work wasn't wrong: one word for end of life (CS-976), create, dispose and create again (CS-708), and the content seam's "Destroyed means closed". But it never became a lifetime design. There is no ownership tree. `Engine.removeWorld` ends things from a hand-ordered list, `Engine.destroy` uses another order, and `World.destroy` ends none of the world's children (CS-1318). Render features (CS-848) live in a side table and end through a device method that WebGL 2 leaves empty. Standing queries hang off the engine's tick, not off the world they ask about. CS-972's deferred GPU destruction (`destroyGpu`) is the first real end-of-life rule, and it stands.
- **Boundary and budget.** A source holds `sinks.draws`, a Proxy over the live World, which reaches internal writers such as `addPatchMesh` and `items`. CS-556's model sink is handed by reference. Inlets are described in prose, not one table, so a rewrite deleted the columns push's apply rules. Bounds count in six units (ops, keys, nodes, typed-array bytes, self-declared bytes, string bytes), and a push never charges a string's length. Every CS-1338 round opened a new hole in bounds or the boundary.
- **Where they meet:** what a seam hands across, and who ends it.

## Done when

A design note says, with each rule checked against today's code (file and line) and the rule's test named:

1. **One ownership tree.** The Engine owns Worlds and Views, and a View refers to a World. A World owns its content, tilesets, render features, the standing queries over it, and its device mirror. Ending a parent ends its children, newest first, inside the parent's own `dispose()`. `removeWorld` becomes "unlink, then dispose". Creating anything under a dead parent throws. When a world ends, the views that show it are detached (CS-1318's case).
2. **One way each kind of resource ends, the same on both devices.** Engine-side children end through the tree, device-side per-world state through the device's world mirror, and GPU memory through CS-972's `destroyGpu`. No device method may be one that a device leaves empty.
3. **Registration belongs to an owner.** A render feature, a content source or a standing query registers on a live owner of this engine, on a device that can run it. Its `dispose()` is idempotent, its owner also calls it, and its listeners, queries and stages are its children.
4. **Handed objects are capabilities.** A source or a feature gets one frozen object that the engine builds. Every function on it is an inlet. It has no getters that return engine objects, no Proxy, and no structural copy of an `@internal` member. Engine-side writers and end of life sit on a grant only the engine holds. Ending the owner revokes the capability, so every member throws. The test walks everything reachable from the handed object.
5. **One inlet table.** Each row has the schema, the byte charge, what happens on refusal (throw, invalidate or drop) and the apply rules, which carry the two-outcome rule. A design that adds an inlet adds a row. The walk's test requires every function it finds to map to a row.
6. **One byte unit.** Typed arrays count their bytes, and strings count 2 bytes per UTF-16 unit, charged at copy-in. The per-source budget is at least the per-push budget, by the constants themselves. Op counts stay only as a CPU bound. The note says whether retained bytes are charged from measurement rather than from the source's `settle`, and if that is for the owner, asks.
7. **Thread kinds follow rule 4.** Anything holding a function the engine calls later is a callback or a handle, never a snapshot.
8. **Declarations are enforced where the effect happens,** not checked on a list.

The note lives in `docs/design/architecture.md`, or in a lifetime note it links to, plus sections in `docs/design/trust-boundary.md` ("What a seam hands", "One budget"). The handbook's architecture tab is updated in the same change.

It also lists, for the main session to file or amend:

- **CS-848's next round:** delete `releaseWorld`, `follow` and `RowsContent`; route rows to a feature by its custom sink's ID, as `content-source-seam.md` already says; move features under the World; bind registration to a live world and the engine's device; fix the snapshot-or-callback kinds.
- **CS-1338's next round:** its inlets and bounds become rows in the table, its rows restore the apply rules, and B-rep patches write through the engine's grant.
- **CS-1189** (replace the draws Proxy with a capability, and put render features' `addMesh` through the boundary), a follow-up to CS-1188 (string bytes, the reachability walk, and the table's outcome and budget columns), CS-556's follow-ups, standing queries owned by their world, and CS-978 (the rename rides on the tree).

## Not covered here

- Writing the code. Each item above changes its own code after this note lands.
