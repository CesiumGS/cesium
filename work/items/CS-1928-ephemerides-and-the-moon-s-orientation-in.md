---
id: CS-1928
title: "Ephemerides and the Moon's orientation in cesium-runtime's frames crate: the DAF, SPK and PCK readers ported from @cesium/frames under CS-1792's rules, with the data as CS-1925 says"
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1927, CS-1925, CS-1940]
---

> **Source:** CS-1880's design, `docs/design/frames-graph-in-cesium-runtime.md`, section 12.1, relayed by orch-11.

## Done when

- The DAF, SPK and PCK readers are ported from `@cesium/frames` into the frames crate under CS-1792's rules (reviewed crates, sandboxed, untrusted input).
- The data comes as CS-1925's answer says, and every answer names the ephemeris it used.
- The frames data tests pass against the ported readers.

## Notes

Item 2. CS-1925 was answered B on 2026-12-05: the packs come as a separate optional data package per runtime release, with its own NOTICE, known by hash as the default; a host may bind another ephemeris. Legal confirms the license reading before the package ships.

The owner, 2026-12-05, asked where the graph's build items go: "All four in alpha.1 (Recommended)". Committed to milestone CS-1786, clause c4.

It also waits on CS-1940: whether the default package is SPK and PCK excerpts, read by this item's readers, or `cesium-chebyshev-pack/1` files.

## Note (2026-12-06, ANISE)

The owner, 2026-12-06: "for the ANISE thing, let's use it and leave an outside wait item to check with legal before we'd publish a release". So this item reads ephemerides and the Moon's orientation through ANISE (DAF, SPK and binary PCK, checked against SPICE), not through a port of `@cesium/frames`' readers. Before it lands: ANISE's review under CS-1792 (pinned version, its dependencies, the wasm32 build, its size in the module, and fuzzing of the readers it exposes); hifitime, which ANISE brings, doesn't replace CS-1927's time scales, which stay the one copy. Writing CS-1940's SPK and PCK excerpts may also use ANISE. Release-gated by CS-1972 (legal's reading of MPL-2.0).

The owner, 2026-12-06, a few minutes later: "actually no, let's stay away from any MPL code". So ANISE isn't used: this item ports `@cesium/frames`' DAF, SPK and PCK readers as first planned, under CS-1792's rules (or a crate with a permissive license, if CS-1792's review finds one). No MPL-licensed code goes into the runtime.
