---
id: CS-1698
title: Merge CS-1697, the umbrella package becomes cesium
kind: decision
state: done
created: 2026-11-30
project: CS-615
decider: owner
answer: "A. A. Merge it: It joins the next train and merges if green; CS-1696 then resumes on the new names."
answered_at: 2026-12-01T05:08:51Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1697 into main? The umbrella @cesium/next becomes cesium (2.0.0-poc.0), with subpaths cesium/time through cesium/ion and browser files cesium.mjs and cesium-*.mjs, as you chose ('Now, with CS-1696'). Every live reference moves; dated records keep the old name. The packed set's install fragment overrides cesium, so a host never gets 1.x's cesium from the registry, and the host docs say so. api/surface.txt is unchanged (it names entries by path); the lockfile changes only the importer name. The package name change is why this needs your word.

A Sonnet review found no Important; the full suite and test:data passed on the branch; the packed set verifies whole. Its Minors are cosmetic. One question is filed separately: whether the classic script (cesium-next.js, global CesiumNext) follows the rename, since a global named Cesium would collide with 1.x's. CS-1696 (the browser build's ion entry) restarts on the new names once this merges; then the set is packed and the bundle made.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next train and merges if green; CS-1696 then resumes on the new names.
- B. B. Hold it: The umbrella keeps @cesium/next; CS-1696 waits.

Recommended: A. Merge it. It is the rename you chose, mechanical and checked, and the host re-pins once.

If unanswered by 2026-12-02T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
