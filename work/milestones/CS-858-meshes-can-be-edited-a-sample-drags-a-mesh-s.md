---
id: CS-858
title: "Meshes can be edited: a sample drags a mesh's vertices, edges and faces through the edit layer"
kind: milestone
state: done
created: 2026-11-21
project: CS-579
outcome: A sample edits a mesh's vertices, edges and faces beside the CSG sample, through the edit layer that CS-831 designs.
done_when:
  - "c1: A gallery example picks and drags a mesh's vertices, edges and faces, with a mode for each, hover and selection highlights, undo, and live updates, beside the CSG sample."
constraints: [CS-578 c1]
check: "demo the mesh editing sample: drag a vertex, an edge and a face, then undo"
check_results: ["pass 2026-12-05 owner: the owner ran the mesh editing sample (#/examples/mesh-editing): dragged a vertex, an edge and a face in their modes, then undid"]
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

## Notes

From the owner's review of the Health view's exceptions, 2026-11-21: the editing project (CS-579) gets milestones, starting with CS-578's sample, in alpha.1. It builds on CS-831's editing design, and more editing milestones follow from that design.
