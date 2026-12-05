---
id: CS-1160
title: Hosts drive orthographic and projective cameras, with navigation
kind: milestone
state: planned
created: 2026-11-23
project: CS-188
outcome: A host sets an orthographic or general projective camera, fits it to bounds, dollies between projections, and moves it with @cesium/navigation's orbit, globe and inspect controllers, with level of detail and picking right in each projection.
done_when:
  - "c1: A host sets an orthographic camera, fits it to bounds, and dollies between perspective and orthographic."
  - "c2: The camera record carries a general projective transform, and level of detail, culling, picking, depth and translucency's layer order are right in each projection."
  - "c3: @cesium/navigation moves the camera with orbit, globe and inspect controllers, transitions and flights, on core's public API only."
constraints: [CS-218 c1, CS-1117 c2, CS-1176 c2, CS-1124 c3, CS-1297 c2, CS-1298 c2]
check: "demo a gallery page that dollies a scene from perspective to orthographic, fits bounds, orbits and picks in each projection"
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

## Notes

Grouped from alpha.1's loose work items (CS-1157): the owner put the orthographic camera in alpha.1, as a constructor on the camera record (CS-1117), with `@cesium/navigation` (CS-1124). CS-218 left CS-425 for it.
