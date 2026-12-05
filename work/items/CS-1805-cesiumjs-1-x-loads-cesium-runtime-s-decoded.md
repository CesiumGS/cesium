---
id: CS-1805
title: CesiumJS 1.x loads cesium-runtime's decoded tiles through a content codec in its existing hook
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1795, CS-1791, CS-1439]
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 13, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- CesiumJS 1.x loads cesium-runtime's decoded tiles through a content codec in its existing hook, as CS-1439 designs how 1.x loads and pins the runtime (CS-1791). 1.x gets data only, no shader code (the owner, 2026-12-05).
- A 1.x page draws the same MVT source 2.0 draws, through the same job types.
- This asks the CesiumJS team to take cesium-runtime's WebAssembly package; their agreement is recorded here before the merge.
