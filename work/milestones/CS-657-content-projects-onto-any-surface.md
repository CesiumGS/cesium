---
id: CS-657
title: Content projects onto any surface
kind: milestone
state: planned
created: 2026-11-17
project: CS-190
outcome: Vector features, imagery and classification volumes project onto terrain, tilesets and models through one design.
done_when:
  - "c1: One reviewed design projects vector features, imagery and volumes onto terrain, tilesets and models, and puts lines, polygons, labels and CAD styles on one path."
  - "c2: Volumes classify what they enclose on terrain, tilesets and models, so reality meshes are picked and highlighted without feature IDs."
  - "c3: Imagery layers drape onto tilesets and models as well as terrain, sharp up close."
constraints: [CS-654 c1, CS-258 c1, CS-655 c2, CS-656 c3, CS-1311 c2]
check: "demo a gallery page that classifies part of a reality mesh with a volume, picks it, and drapes imagery on the same tileset"
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

## Notes

From the owner's release planning on 2026-11-17 (`docs/decisions/2026-11-17-release-plan-and-parity.md`). Release: beta.1. Its items are constraints marked `c?` until shaping links each to a clause.

CS-258 (the vector drawing design) joined on 2026-11-21 from CS-499, when the owner brought CS-657 into alpha.1.

CS-261 moved to CS-1639 (alpha.1) on 2026-11-29, from the owner's answer to CS-1258, so each item has one milestone and no release crossing.
