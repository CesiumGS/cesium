---
id: CS-1802
title: "The KML and KMZ reader in cesium-runtime: placemarks, folders, resolved styles and extended data as properties, time values to the time side channel, and network links, models and overlays reported to the host"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1795, CS-1796, CS-1788, CS-1792]
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 10, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- Every third-party crate it adds has a security review recorded here before it's added: maintenance and RustSec advisories, unsafe code, fuzzing history, license and wasm32 build (CS-1792). Adding one is the owner's merge.
- KML and KMZ read into decoded tiles: placemarks, folders, resolved styles and extended data as properties; every time-bound value (time stamps, spans, tracks) to the time side channel (CS-1788); network links, models and overlays reported to the host.
- CS-659 narrows to its 2.0 half (network links, overlays, drawing), needing this item.
- Tests on recorded documents, with hostile inputs refused within stated limits.
