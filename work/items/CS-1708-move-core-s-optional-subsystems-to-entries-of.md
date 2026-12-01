---
id: CS-1708
title: Move core's optional subsystems to entries of their own, so a page that doesn't use them doesn't load them?
kind: decision
state: done
created: 2026-12-01
project: CS-389
decider: owner
answer: "A. A. Split them into their own entries: b-rep, georeference, transforms and geometry queries get subpath entries; their names leave the main entry (api/surface.txt and package-map.md change, so the merge comes to you). About 12% fewer modules at the core entry, more after the b-rep draw-path follow-up. Then re-measure coldstart."
answered_at: 2026-12-01T17:19:14.774Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-765 (optional subsystems load lazily) found that the core entry re-exports four optional subsystems by name: b-rep (BrepBuilder, tessellateBrep, brepGeometry and the like), georeference (webMercator and the like), function maps in transforms (bend and the like) and geometry queries. A re-exported name can't load lazily, so every page loads their modules, about 45 of the 379 the core entry pulls in (about 12%). The done-when's "a page that uses none of them loads none of their modules" needs these names to move to entries of their own (for example cesium/brep, cesium/georeference, cesium/transforms), which removes them from the main entry in api/surface.txt and changes package-map.md's core row. The done-when also says "no removal", so the two can't both hold. Which do you want?

Cesium IR, the route compiler, Slang and the WebGL 2 backend already load lazily (CS-794 and earlier). The branch so far adds only a test that pins what the core entry loads and fails if another optional subsystem joins; no engine code changed, so no coldstart change is expected yet (a baseline run is queued). Dyno's dev server pays per module, and a host's build only tree-shakes what it doesn't import. Follow-up once names move: the world's b-rep draw path (scene/world/brep.ts, about 15 modules) behind a seam. Pre-alpha: no host depends on these names yet.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Split them into their own entries: b-rep, georeference, transforms and geometry queries get subpath entries; their names leave the main entry (api/surface.txt and package-map.md change, so the merge comes to you). About 12% fewer modules at the core entry, more after the b-rep draw-path follow-up. Then re-measure coldstart.
- B. B. Keep the names on the main entry: The public API stays as it is. Dyno's dev server pre-bundles core instead (a bench-only change), which cuts the dev server's module requests but also hides the module count in the dev measurement. A host's build is unchanged.
- C. C. Both: Split the entries as in A, and pre-bundle core in Dyno's dev server as in B.

Recommended: A. Split them into their own entries. It is what the done-when asks for, it helps a host's own build as well as Dyno, and it keeps the dev measurement honest. Pre-bundling (B) can follow if the dev server is still slow.

If unanswered by 2026-12-03T12:00:00Z: B. Keep the names on the main entry.

## Answer

Recorded in the front matter once answered.
