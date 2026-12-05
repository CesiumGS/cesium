---
id: CS-1794
title: "Spike: decode time, memory and records built for MVT tiles and a GeoJSON file as decoded tiles read in place, through a glb round trip, and through a TypeScript decoder, measured in Dyno"
kind: work
state: done
created: 2026-12-04
project: CS-1648
claimed_by: orch-11-CS-1794
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 1, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- Throwaway readers under `spikes/` (a Rust MVT and GeoJSON reader built to WebAssembly, a minimal glb writer, a TypeScript decoder; none kept) produce the same tiles three ways: decoded tiles read in place, a glb round trip into 2.0's glTF parse, and a TypeScript decoder.
- A Dyno run measures each way's decode time, memory and records built on recorded MVT tiles and a large GeoJSON file, with run IDs cited.
- If reading decoded tiles in place isn't the fastest, the report says by how much, and CS-1787 comes back to the owner.

## Result (2026-12-05)

Dyno run `2026-12-05T07-37-19-104Z-apple-metal-3` (Lab, `tileDecode`; one run, Apple M2, default quiet bars). `spikes/tile-decode/README.md` has the details; values stay in Dyno's store.

- All three ways produce the same tiles on all 23 inputs, with two exceptions:
  - The glb round trip drops points, which 2.0's parse doesn't draw yet.
  - The TypeScript decoder's earcut 3.0.2 triangulates some polygons differently over the same vertices.
- Reading the decoded tile in place is the fastest way on both inputs. Each other way's median decode time, as a multiple of in place's (MVT tiles, then the GeoJSON file):
  - Copied out for a transfer: about 1.04, then 1.01.
  - TypeScript decoder: about 2.0, then 1.4.
  - glb round trip into 2.0's parse: about 6.5, then 3.0.
- In place builds no JavaScript property values. The glb round trip builds one per property per feature and holds about 1.8 to 3 times the vertices, because it unwelds triangles.
- CS-1787's interface stands; nothing goes back to the owner.
