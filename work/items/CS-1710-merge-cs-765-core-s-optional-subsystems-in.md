---
id: CS-1710
title: Merge CS-765, core's optional subsystems in entries of their own
kind: decision
state: done
created: 2026-12-01
project: CS-389
decider: owner
answer: "A. A. Merge it: It merges now. Imports of the moved names change to the new entries; examples, bench and the handbook already use them."
answered_at: 2026-12-01T18:14:49Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-765 into main? As you chose on CS-1708 (A, split entries), 148 names move off core's main entry into five entries, each as `@cesium/core/<name>` and `cesium/<name>`: brep, caps, georeference, geometry and transforms. None is removed; api/surface.txt moves each name's entry, package-map.md's core row and the handbook's Public API tab say where they went, and the changeset is major for @cesium/core and cesium. One more than you named: `caps` (BrepCaps, MeshCaps and the cap styles), because otherwise they keep about 20 b-rep modules in the core entry. The clip names (clipFilter, ClipShape, ClipFilter) stay on the main entry with World.addClip.

The core entry's static module graph drops from 379 to 336 modules (a ratio of 0.89); the b-rep and geometry modules still in it are the world's draw path, CS-1709's proposal. Dyno run 2026-12-01T17-46-21-254Z-mac-apple measured base and tip interleaved, 20 loads, all valid: without Dyno's own board the first frame comes at about 0.89 of the base's (about an eighth sooner) with about 7% fewer module requests; with the board, no clear change. Both are still over the 1.4 s budget, which stays for CS-1218. A Sonnet review found no Important; its Minors are fixed. Train TTT passed the full suite and test:data; Lab parity is identical on main and the replay. Nothing widens trust or privileges.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It merges now. Imports of the moved names change to the new entries; examples, bench and the handbook already use them.
- B. B. Merge without caps: A round moves BrepCaps, MeshCaps and the cap styles back to the main entry, which keeps about 20 b-rep modules in the core entry, then it comes back to you.
- C. C. Hold it: Core keeps every name on its main entry for now.

Recommended: A. Merge it. It is the split you chose, checked and green, and caps follows the same reason as the other four.

If unanswered by 2026-12-03T12:00:00Z: C. Hold it.

## Answer

Recorded in the front matter once answered.
