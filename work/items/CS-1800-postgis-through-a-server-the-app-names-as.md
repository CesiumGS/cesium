---
id: CS-1800
title: "PostGIS through a server the app names, as decoded tiles: tests against recorded responses of an MVT tile server and an OGC API Features server"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1798, CS-1799]
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 8, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- PostGIS reaches the runtime through a server the app names (an MVT tile server or an OGC API Features server), as decoded tiles through items 5 and 7, with no database driver in the runtime.
- Tests against recorded responses of both server kinds.
- CS-663 closes as done by this item.
