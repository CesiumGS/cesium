---
id: CS-1777
title: How do cesium-runtime and Cesium Native relate?
kind: decision
state: done
created: 2026-12-04
project: CS-1648
decider: owner
---

## Question

Does cesium-runtime replace Cesium Native, does Native become a thin shell over it, do they sit side by side, or something else? The owner asked on 2026-11-26: "Does cesium-runtime replace cesium-native? is cesium-native a thin shell around cesium-runtime?" Source: `docs/design/cesium-runtime-and-cesium-native.md` (CS-1457, on hitld/CS-1457-native-design at 597ea142a9, fact-checked: 51 outside facts). Section 3. CS-1652's c2.

## Options

- A. The runtime replaces Native: the integrations call its C interface directly, and Native is retired.
- B. Native becomes a thin C++ shell: its API stays, and selection, decoding and the cache move into the runtime, with Native converting decoded content into CesiumGltf::Model.
- C. Side by side: Native keeps everything and calls the runtime for styling only.
- D. One tiling engine in C++: Native in WebAssembly becomes 2.0's tile pipeline, which reverses CS-1436 B; the runtime keeps styling and vector preparation.
- E. A shared core in gated steps: Native keeps its API, glTF types, clients, overlays and math; the runtime becomes the one implementation of styling, then of the tileset's tree as the tile table, then of selection if CS-1649 moves it, each step first passing a parity test and a native measurement.

Recommended by the note: E.

## Answer (the owner, 2026-12-04)

"i think native as a thin shell is correct. if we were writing this from scratch today the architecture i'd imagine would be the rust-based cesium-runtime as we've scoped it, cesium-native being a thin adapter to call into it, and the plugins (cesium for unreal/unity/omniverse) consuming that cesium-native library. entirely possible that the thinness of that shell means that the plugins should consume the runtime directly, we'll have to explore that, too. for purposes of this work, let's assume that cesium-runtime will be adopted by the native team either with a thin shell version of cesium-native or as a wholesale replacement for it to go into the plugins. that way, we can make the right decisions for long-term runtime features here. starting point is definitely styling (vectors and other datatypes too), tile decoding, tile selection, and client-side tile transcoding, plus whatever else might be helpful to share (math libraries?) across viewers."

So: B, a thin Native shell over the runtime. For planning, assume the Cesium Native team adopts cesium-runtime, either under a thin Native shell or as a wholesale replacement that goes into the plugins, so the runtime's long-term features are decided here. Whether the plugins consume the runtime directly is to be explored. The runtime's starting scope is styling (vectors and other data types), tile decoding, tile selection and client-side tile transcoding, plus whatever else helps to share across viewers, math libraries perhaps.
