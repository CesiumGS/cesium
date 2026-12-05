---
id: CS-1518
title: "Design: a host's placement graph maps onto 2.0, with anchors as precision roots and every scene item under any transform"
kind: work
state: done
created: 2026-11-28
project: CS-189
claimed_by: orch-11-CS-1518
touches: [docs/design, handbook/src/tabs]
---

> **Committed by the owner (2026-11-29):** "lets take a wide angle look at those new items...let's be sure we're not just implementing what the other CoS wants, but we think about the underlying need and design the right solution that is general and solves their problem", then "Yes, file that". Source: a host application placing several contents in one scene, on 2.0 at bf1eaf1192, relayed on 2026-11-29. The host withdrew its narrower asks (anchors relative to anchors, a scale in `placeAnchor`, more anchor slots) once shown this direction.

A host has its own placement graph: several contents in a site, each with a relative placement, sometimes including a small scale from geolocation. It wants to mirror that graph into 2.0 once, and have every content follow when its site moves.

In 2.0 an anchor is a precision root: a rigid placement with a per-view eye slot (`MAX_ANCHORS`, 31 per world), so content far from the origin doesn't jitter in float32. Placement below an anchor is a transform tree: `addTransform` takes a parent and carries rotation and scale. A tileset takes an `anchor`, fixed at load, and a float64 `modelMatrix` that can change at run time and carry scale.

## Done when

- **A design note** in `docs/design/`, extending `transform-graph.md` and `bodies-frames-and-engineering-coordinates.md`, covering:
  - **anchors stay rigid precision roots,** and the note says when content needs its own anchor (widely separated sites) and when a transform is enough;
  - **every scene item hangs under any transform,** tilesets included: a `TransformHandle` parent, not only an anchor plus a matrix, so several items can share a placement node that the host moves once;
  - optionally, **precision roots chosen by the engine** from where content sits, so most hosts never pick anchors;
  - **answers in any node's coordinates:** picks and positions answer in any transform node's coordinates, and a pick says which content and which node it hit (this generalizes CS-1465);
  - **scale at run time:** a tileset's selection follows a changed transform or `modelMatrix` scale, with its geometric errors scaled at run time and not only at load;
  - **engineering frames** for contents in different coordinate systems (geolocation's shear and curvature), with a transform's similarity scale meanwhile;
  - **a host guide:** one anchor per site, and a transform for each content in the site.
- **Tests,** where the note specifies behavior: several items under one transform follow it; a scaled `modelMatrix` changes selection as it should.
- **Decisions for the owner** come back as decision items.
- **The handbook tab** that describes frames and placement is updated in the same change.

## Note (2026-11-29, from a host)

- A host confirmed the shared-anchor pattern on 2.0 at bf1eaf1192: picks on a tileset whose `modelMatrix` carries a 1.01 scale report `truePosition`, `anchorPosition` and `position` in the anchor's frame with the scale applied, within 0.216 mm over 8 hits.
- The placement a host gives (its anchor or transform node) should be readable from the item before any view draws it. CS-1511's note covers when a tileset joins its world.

## Note (2026-11-29, from a host application)

Two more needs for the design, from a host placing reality data beside its own models under one site anchor:

- An Earth-fixed tileset hangs under an anchor today only if the host passes the anchor's place inverted as a float64 `modelMatrix` (an Earth-radius translation) and rewrites it whenever the anchor moves. The design should let content say its coordinates are Earth-fixed and have the engine re-express them under the node it hangs from.
- `Tile.ownVolume` is the only way a host reads a tileset's root bounds, and its sphere includes the load-time `modelMatrix`. A content's bounds should be readable in any node's coordinates, as the design's other answers are, so a host can found a site on a reality model safely.

## Note (2026-12-04, shaping CS-1752)

CS-1518 moved from CS-1159 to its own alpha.1 milestone, CS-1752 (a host's placement graph maps onto 2.0), on the owner's word. The owner chose that the milestone closes once a host can do it in alpha.1, not at the design. So the note serves CS-1752's c1, and its report lists the build items for c2 (items under any transform), c3 (answers in any node's coordinates), c4 (run-time scale) and c5 (Earth-fixed content under a node), with their needs, for the main session to file into CS-1752. Engine-chosen precision roots and engineering frames beyond a similarity scale stay options for the owner, not clauses.

## Note (2026-12-04, done)

The design is `docs/design/placement-graph.md`, with pointers from `transform-graph.md` and `bodies-frames-and-engineering-coordinates.md`, and the host guide in the handbook's Scene representation tab. `test/placementGraph.test.ts` checks what is built: several contents under one site node follow it, a node's similarity scale, and a tileset's `modelMatrix` scale at load and at run time (today's rule, which c4 changes). The note's "Decisions for the owner" holds eight decisions, and its "Build items for CS-1752" the items for c2 to c5 and the check, for the main session to file. One finding changes the framing: precision within one anchor doesn't depend on the number of anchors (each transform's origin is split against the anchor's eye), so the guide founds sites on anchors for a place per view, cheap moves and a reference frame of their own, not for precision.

## Note (2026-12-05, review fixes)

The review's findings are fixed in `docs/design/placement-graph.md`. c2 and c4 now follow CS-1649's session: the tick carries a placement row per content and a view's rows per anchor, and selection measures in the content's own coordinates. Those inputs join CS-1843, and c4 joins CS-1662's `Stepwise` item, so c4 has no TypeScript stopgap. c2 keeps one, which feeds today's walk until the TypeScript policies give way. The guide roots a rig at a rigid site node and puts geolocation's scale on a node under it, which `test/placementGraph.test.ts` checks. c5 takes its anchor's place from the views' placements, not from `World.placeAnchor` alone. Decision 7 is split into 7 and 8, precision roots become decision 9, and decision 10 lists the new public members. Proposed wording for CS-1752's outcome and this item's title is in the note's "Build items for CS-1752", for the main session.
