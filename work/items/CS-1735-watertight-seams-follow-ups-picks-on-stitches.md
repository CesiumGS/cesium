---
id: CS-1735
title: "Watertight seams' follow-ups: picks on stitches, morphs across a seam, and the drawn set's border edges without skirts"
kind: work
state: planned
created: 2026-12-02
project: CS-17
needs: [CS-1734]
---

## Done when

- Picks hit the stitch meshes and return the terrain tile's feature or position as they do on the tile.
- A morphing tile's seam stays closed during its morph, without falling back to skirts.
- The drawn set's border edges, where no neighbor is drawn, close without skirts, or the item measures and states why a skirt must stay there, for the owner.
- The translucent globe shows no skirt or seam artifacts. Dyno gains a setting or probe for a translucent globe and picks if it has none (CS-1640 found it didn't).
- Run IDs for each check.

## Notes

The follow-ups the owner accepted with C on CS-1293 (2026-12-02).

Not decided here: the watertight placement itself (CS-1734).
