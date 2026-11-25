---
id: CS-1376
title: Merge CS-569, Mars is a known body, so a Mars tileset loads on its own ellipsoid
kind: decision
state: done
created: 2026-11-25
project: CS-188
decider: owner
answer: "A. A. Merge it: It joins the next batch; once the batch's full suite passes, the orchestrator merges it with merge-item.sh. A Mars tileset then loads on Mars, and CS-202 and CS-1339 build on it."
answered_at: 2026-11-25T20:45:57.908Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-569 into main? MARS joins EARTH and MOON as a known body: a tileset whose 3DTILES_ellipsoid declares Mars's radii loads on Mars's ellipsoid instead of refusing, and a view on Mars says, once, that its sun is the Earth's placeholder.

MARS has the IAU's radii (equatorial 3,396.19 km; polar 3,376.20 km, the mean of NAIF's north and south), compared with the Cesium Mars tileset's 3DTILES_ellipsoid, which match. tilesetBody resolves a tileset within 0.01 m of those radii to MARS, and radii of no known body still refuse. Horizon culling and selection use Mars's radii. The frame tree has no Mars body-fixed reference frame, and asking for one now refuses with one shared text (packages/frames/src/noFixedFrame.ts), never a silent Earth anchor. MARS.terrainBand is -11,000 m to 24,000 m, stated as a margin around MOLA's extremes, since the areoid's offset from the ellipsoid has no cited source here. A view whose body is neither the Earth nor the Moon reports once through Engine.errors (kind support) that it is lit with the Earth's sun, a placeholder that CS-202 (sun direction in the body's axes) and CS-1339 (strength by distance) replace. A browser check loaded the owner's Mars tileset on the executor's own server, with the token from .env.local only. Reviews: Opus, then two scoped checks; two Importants (a terrain band narrower than the terrain; Mars lit as if by the Earth's sun with no word) were fixed, and the last check found no new Important. Owner paths: api/surface.txt and packages/core/src/index.ts each gain the one MARS export. Handbook: goals.tsx and DESIGN.md updated. Changeset: @cesium/core and @cesium/frames, patch. Follow-ups: CS-1339 (filed); a Mars geographic CRS so a 3D Tiles 2.0 georeference can place on Mars (sent to the chief of staff); a sentence on View.body's doc that a view on another body uses the placeholder sun, which the orchestrator adds when CS-202 merges (CS-202 rewrites that doc). Focused tests pass (321, the one failure being checkBundle with no ui build in the worktree); tsc --build and tsc -p . pass; test:data under heavy load had only timeouts in files this change doesn't reach, and the batch's full suite runs it again. Checked by the orchestrator on the replay 47172d249e (changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch; once the batch's full suite passes, the orchestrator merges it with merge-item.sh. A Mars tileset then loads on Mars, and CS-202 and CS-1339 build on it.
- B. B. Hold it: Nothing merges; a Mars tileset keeps refusing with TilesetBodyError.

Recommended: A. Merge it. It meets the done-when, both Importants are closed, the placeholder sun is reported instead of silent, and the only owner-path change is the one MARS export.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
