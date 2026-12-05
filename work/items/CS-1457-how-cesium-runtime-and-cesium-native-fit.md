---
id: CS-1457
title: How cesium-runtime and Cesium Native fit together, and how Cesium for Unreal, Unity and Omniverse consume cesium-runtime
kind: work
state: done
created: 2026-11-25
project: CS-1648
claimed_by: orch-11-CS-1457
touches: [docs/design]
---

> **Committed by the owner (2026-11-26):** "for the native viewer project, we need to see how cesium-runtime (built with cesium-ir) interacts with cesium-native. Does cesium-runtime replace cesium-native? is cesium-native a thin shell around cesium-runtime? do cesium for unreal/unit/omniverse consume cesium-runtime natively? all to sort out. file that"

## Done when

- **What each has today.** A design note in `docs/design/` maps Cesium Native's libraries against cesium-runtime's crates. Cesium Native has tile selection, request scheduling, caching, the ion client, glTF and 3D Tiles readers, raster overlays and geospatial math. cesium-runtime has the styling runtime, tileset flattening (CS-1436, CS-1437), the decoders and the language front ends. The note marks where they overlap and where each has what the other lacks.
- **The relationship, as options with a recommendation:**
  - A. cesium-runtime replaces Cesium Native, in part or in whole.
  - B. Cesium Native becomes a thin C++ shell over cesium-runtime's C interface (CS-1129).
  - C. They sit side by side, and Cesium Native calls cesium-runtime for styling and shaders.
  - Any other option the reading turns up.
- **The integrations.** For each of Cesium for Unreal, Cesium for Unity and Cesium for Omniverse:
  - whether it would consume cesium-runtime natively, through Cesium Native or directly over the C interface;
  - what reaches the engine's material and shader system: cesium-runtime's WGSL through naga (CS-1455), or another back end;
  - what its build needs (Rust inside each engine's toolchain and its platforms).
- **Our own native viewer:** where it sits (wgpu with naga behind CS-1455's seam, or on top of one of the integrations), and what it shares with the browser engine.
- **Build and release:**
  - Rust inside C++ builds (CMake);
  - how the C interface is generated and versioned;
  - versions across repositories, outside 2.0's lockstep;
  - how CS-806 (Cesium Native in WebAssembly) fits in each option.
- **Sources.** Facts about Cesium Native and the integrations are read from their public repositories and documentation, each with the date it was read. "Can't tell" is an acceptable answer.
- **Decisions.** The owner's decisions come back as decision items, and the note settles none of them. Anything that needs agreement from the teams who maintain Cesium Native or the integrations is listed for "Follow-ups for other teams" (CS-19). No handbook change until the owner agrees.

## Note (2026-11-29, the WGSL restructure)

Kept by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12), reworded: cesium-runtime's WGSL through naga, with no cesium-ir crate.

Re-homed from CS-1456 to CS-1648 (cesium-runtime) on 2026-11-29, on the owner's word.

## Note (2026-12-04, shaping CS-1652)

The owner is the product manager for Cesium Native and the Unreal, Unity and Omniverse integrations too: "my decisions, i am the PM for all of those teams, too". So anything an option would need those teams to change comes to the owner as a decision item, not to the follow-ups for other teams (CS-19). The note serves CS-1652's c1. Its decision items cover c2 (the relationship), c3 (the integrations and our native viewer) and c4 (build and release).

## Result (2026-12-04)

The design note is `docs/design/cesium-runtime-and-cesium-native.md`. It recommends option E, a shared core in gated steps, and writes out the three decisions for CS-1652's c2, c3 and c4 (section 9), with follow-ups to file once they are answered (section 10). It settles none of them.
