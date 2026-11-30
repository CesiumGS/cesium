---
id: CS-813
title: "A view hands out render products: depth, normals, motion vectors, and instance and semantic IDs beside color"
kind: work
state: planned
created: 2026-11-21
project: CS-437
needs: [CS-1610]
touches: [packages/core/src/scene/renderTarget.ts, packages/core/src/scene/renderSeam.ts, packages/core/src/render/**, packages/core/src/index.ts, test, api/surface.txt]
---

Synthetic-data tools and world models read more from a renderer than color:

- depth in meters, normals, motion vectors, and instance and semantic segmentation;
- each output paired with a label map.

Isaac Sim's and Replicator's annotators work this way, CARLA and AirSim have matching image types, and Cosmos Transfer is conditioned on depth and segmentation. Today `OffscreenTarget.read()` returns RGBA8 color only. The pick pass already keeps ID, value and depth textures internally (`src/render/view/pickDomain.ts`).

Source: the owner's review of 2.0's seams, 2026-11-21, after a survey of physical-AI practice (Omniverse Replicator and Isaac Sim, CARLA, AirSim, MuJoCo, Habitat, Cosmos, USD and glTF semantics). The owner put the four core seams in alpha.1. Why now: it changes the public render-target API. Rough size: medium. Decider: the executor, for formats within the contract below. Filed: 2026-11-21.

## Done when

- The ID pass writes the draw slot and feature pair; a stable-ID image (64-bit, two u32 words per pixel) is its own render product, built only while something reads it (CS-1593, replacing the owner's 2026-11-21 rule of 64-bit stable IDs in every ID image).
- A view or offscreen target asks for named outputs. Each readback is a typed array, paired with the frame's camera record (CS-814) and its scene time (CS-816).
  - `color`
  - `depth`: linear, in meters, along the optical axis
  - `normal`: in a named reference frame
  - `motion`: pixels per tick
  - `instanceId` and `semanticId`: uint32
- `depth` and `instanceId` ship first. The other names are reserved, and asking for one that isn't built yet is refused with a clear message.
- IDs in the images are CS-815's stable IDs, the same ones picks and ray hits return.
- Tests on `test/fakeGpu.ts` check the depth values and IDs against known geometry. A browser test on the executor's own server checks one real frame.
- `npm run surface` is run, and `api/surface.txt` is committed.

## Note (2026-11-23)

From the general-primitives review of a CAD or BIM host application's needs (2026-11-23): a host needs a region read (a rectangle of ID, depth, kind and planarity) and a held copy of the latest tick's products, readable synchronously.

## Note (2026-11-29, reworded to CS-1593)

The owner's CS-1593 answer, "Pair inside, stable outside", replaces the 2026-11-21 rule below: the GPU's ID pass writes the draw slot and feature pair (CS-1541); picks, queries, selection and styling use stable IDs at the API; a stable-ID image (64-bit, two u32 words per pixel) is a render product asked for when needed, built from per-draw tables only while something reads it.

Needs CS-1610 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: Its first done-when (the ID pass writes the slot and feature pair, and the stable-ID image is a render product) is what CS-1610 builds.

From the owner's overlap pass (2026-11-30: "Resolve, show me after"). The stable-ID image and the slot and feature pair are built by CS-1610 (picking step 4). This item hands them out as render products beside depth, normals and motion vectors; it doesn't build its own.
