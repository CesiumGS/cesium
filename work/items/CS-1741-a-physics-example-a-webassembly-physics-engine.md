---
id: CS-1741
title: "A physics example: a WebAssembly physics engine drives scene items through CS-672's physics seam"
kind: work
state: planned
created: 2026-12-02
project: CS-193
needs: [CS-672]
---

**Proposal** (CS-686). Source: the owner, 2026-12-02: "random simulation example idea for later: is there a nice wasm physics engine that we could plug into our engine and show interesting physics things happening in our renderer? maybe some of the simready stuff built into that too? do we need a physics seam for passing things like collider meshes from our content sources to a physics engine?" Why now: for later, after CS-672's physics seam. Rough size: medium, an example plus a short engine comparison. Decider: the owner. Filed: 2026-12-02.

## Done when

- **A short comparison** of WebAssembly physics engines, read from their own pages with the date read: candidates such as Rapier (Rust), Jolt Physics (C++), PhysX 5's WebAssembly builds and Bullet's ammo.js. For each: license, size, threads (SharedArrayBuffer), determinism, joints and drives, convex decomposition, and maintenance. A recommendation, with the license checked before anything is added. It's a dependency of the example only, never of the engine's packages, like Open CASCADE (CS-310).
- **The example** drives scene items from the engine through CS-672's physics seam: colliders and rigid bodies come from content (glTF `KHR_physics_rigid_bodies` and `KHR_implicit_shapes`, and UsdPhysics from SimReady assets as CS-802 B reads them), go to the physics engine, and transforms come back each tick on the engine's clock (CS-1679, for repeatable runs).
- It shows something worth watching, such as SimReady props falling and stacking with their own mass, colliders and physics materials, or a jointed SimReady asset with its drives, on the globe or a design site.
- **What only Cesium can show.** The owner, 2026-12-02: "would be good to also bring in something unique to cesium, like using terrain tiles in the collision stuff", and then "all 7" of the chief of staff's ideas. The example (or a small set of scenes in it) covers:
  1. **Rockfall on real terrain:** boulders roll down the Zermatt terrain (CS-166's scenes) on heightfield colliders built from the streamed terrain tiles. Collision needs full-detail tiles where the bodies are, not where the camera looks, so physics asks the tile selection for its own region of interest beside the view's, a seam question for CS-1662 and CS-672.
  2. **A vehicle or drone over the real world:** terrain as the ground, and OSM Buildings or Google 3D Tiles meshes as colliders built only near the vehicle, simplified (footprint boxes) where the full mesh costs too much.
  3. **Gravity that follows the Earth:** down along the ellipsoid normal at each body, and physics in a local east-north-up frame that rebases as the action moves, showing precision far from the origin.
  4. **Other worlds:** the same props on the Moon (ion 2684829) at 1.62 m/s² and on Mars (3644333) at 3.71 m/s², each body's frame and gravity from the frames package.
  5. **Long-range ballistics on a rotating Earth:** a projectile over tens of kilometers showing the Coriolis deflection, computed in the right frame (Earth-fixed against inertial), with the numbers shown for a subject-matter expert.
  6. **Time you can scrub:** physics stepped on the engine's virtual clock (CS-1679), so a run is deterministic and replays and rewinds with the time controls.
  7. **Click to drop:** pick a spot with the pick service and drop a SimReady prop there with its real mass and materials.
- It holds to the UI bar: DESIGN.md, both themes, 380 px, keyboard, reduced motion and a clean console. It runs in Dyno's gallery on the executor's own server.

## Notes

What the repository already has: CS-672 designs physics representations as a face of the geometry query seam (convex hulls, simplified meshes, SDFs, `KHR_implicit_shapes`), in milestone CS-676. CS-1048 (proposed) asks for that design before beta.1. CS-802 B decided that UsdPhysics from SimReady is read into CS-672's seam (`docs/design/simready-and-usd.md`).

Not decided here: the physics seam itself (CS-672); whether the engine ever ships a physics engine (it doesn't today).

Committed by the owner on 2026-12-02 ("we can commit to 1741").
