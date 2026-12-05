---
id: CS-1803
title: "The CZML reader in cesium-runtime: packets, intervals and references, static graphics as features, every time-bound value to the time side channel, streaming updates"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1795, CS-1796, CS-1788]
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 11, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- CZML read into decoded tiles: packets, intervals and references; static graphics as features; every time-bound value, availability included, to the time side channel (CS-1788); streaming updates.
- CS-658 narrows to its 2.0 half, needing this item and CS-648.
- Tests on recorded documents, with hostile inputs refused within stated limits.
