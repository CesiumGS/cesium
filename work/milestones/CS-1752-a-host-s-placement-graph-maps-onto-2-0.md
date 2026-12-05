---
id: CS-1752
title: A host's placement graph maps onto 2.0
kind: milestone
state: planned
created: 2026-12-04
project: CS-189
outcome: "A host mirrors its own placement graph into 2.0 once and it works in alpha.1: anchors stay rigid precision roots, every scene item hangs under any transform, answers come back in any node's coordinates, and scale and Earth-fixed content follow the node they hang from."
done_when:
  - "c1: A design note (CS-1518) says how a host's placement graph maps onto 2.0, and the owner has answered the decision items it raises. The build items it calls for are filed and join this milestone."
  - "c2: Every scene item, tilesets included, hangs under any transform node, not only under an anchor plus a matrix. Several items under one node follow it when the host moves that node once."
  - "c3: Picks, positions and a content's bounds answer in any transform node's coordinates, and a pick says which content and which node it hit."
  - "c4: A tileset's selection follows a scale changed at run time, on its transform or its modelMatrix: its geometric errors scale at run time, not only at load."
  - "c5: Content can say its coordinates are Earth-fixed, and the engine re-expresses them under the node it hangs from, so a host no longer passes an anchor's inverse as a modelMatrix and rewrites it when the anchor moves."
  - "c6: The handbook tab on frames and placement carries a host guide: one anchor per site, and a transform for each content in it."
constraints: [CS-1518 c1, CS-1465 c3, CS-1486 c2, CS-1470 c2, CS-1466 c2, CS-1467 c2]
check: "demo a gallery page with one site anchor and several contents (an Earth-fixed tileset and models) under transforms: moving the site's node moves them all, a pick names its content and node with node coordinates, and a run-time scale changes the tileset's selection"
---

## Done when

Drafted on 2026-12-04 for the owner's review. The clauses, the check and CS-1518's clause are in the front matter. The build items for c2 to c5 come from CS-1518's decisions, and join the constraints when they're filed.

Asked whether the milestone ends at the design and its decisions or once a host can do it, the owner chose "Built for alpha.1": it closes when a host can mirror its graph in alpha.1.

## Check

A gallery page founds one site on an anchor, hangs an Earth-fixed tileset and two models under transforms below it, and moves the site's node: every content follows. A pick names the content and node it hit, with coordinates in that node. Changing the node's scale at run time changes which tiles the tileset selects. Backing: the tests CS-1518 and its build items add (several items under one transform follow it; a scaled modelMatrix changes selection).

## Not decided here

- Precision roots chosen by the engine from where content sits. CS-1518's note may propose it; it joins this milestone only if the owner decides so.
- Engineering frames for contents in different coordinate systems, beyond a transform's similarity scale.

## Notes

Split from CS-1159 (time and reference frames say what they are) on 2026-12-04. Asked where CS-1518, the placement-graph design, should go, since it serves a different outcome, the owner chose "Its own milestone": a new alpha.1 milestone in CS-189, with CS-1518 as its design item. It joins CS-530's needs, as CS-1159 did.
