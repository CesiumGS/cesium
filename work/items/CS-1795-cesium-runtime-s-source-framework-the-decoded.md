---
id: CS-1795
title: "cesium-runtime's source framework: the decoded tile (one glTF-shaped structure in buffers with a float64 origin), feature columns, host-driven reads, and the job types every viewer calls"
kind: work
state: done
created: 2026-12-04
project: CS-1648
needs: [CS-1787, CS-1649, CS-1794, CS-1825]
claimed_by: orch-11-CS-1795
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 2, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- cesium-runtime defines the decoded tile: one glTF-shaped structure in buffers (meshes and accessors, feature IDs and property tables in the EXT_mesh_features and EXT_structural_metadata model) with a float64 origin per tile and optional float64 source columns, versioned as one of the runtime's payload formats (CS-1779).
- Sources are read by the host: the runtime asks for bytes (open, feed, tile) and never fetches, so credentials stay with the host.
- The job types every viewer calls are in the WebAssembly module, and the decoded tile is the same output the runtime's 3D Tiles decoder produces, so transcoded sources join the one pipeline CS-1649 designs.
- Tests: a decoded tile reads back field for field in TypeScript, and its buffers are read in place with no copy.

## Note (2026-12-05, no math job type)

CS-1863 (the owner, "With CS-1795") means there is no math job type yet: CS-1795 and CS-1796 add what their own jobs need from the math crate. CS-1825 (the math crate) is in `needs`.

## Note (2026-12-05, order)

Needs CS-1794 too, so the Dyno spike runs before the framework is built: if reading decoded tiles in place isn't the fastest, CS-1787 comes back to the owner first (the owner's order, 2026-12-05).
