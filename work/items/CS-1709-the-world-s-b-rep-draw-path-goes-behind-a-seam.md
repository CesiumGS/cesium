---
id: CS-1709
title: The world's b-rep draw path goes behind a seam, so a page without b-reps loads none of it
kind: work
state: done
created: 2026-12-01
project: CS-191
needs: [CS-1708]
claimed_by: orch-11-CS-1709
---

**Proposal** (CS-686). Source: CS-765's executor, 2026-12-01: once core's optional subsystems move to entries of their own (CS-1708 A), the world's b-rep draw path (`packages/core/src/scene/world/brep.ts`) still loads with the core. Why now: the owner wants startup fixed as soon as possible. Rough size: medium. Decider: the owner. Filed: 2026-12-01. Contingent on CS-1708's answer.

## Done when

- The world reaches its b-rep drawing through a seam, so the core entry's module list (the test CS-765 adds) holds none of `scene/world/brep.ts` or what it imports, and a page that adds a b-rep loads them then.
- The b-rep examples and the parity suites match the previous commit, and Dyno's coldstart measures module load before and after, with run IDs.

Not decided here: the entries' names and shape (CS-1708).

CS-1708 was answered A (split entries) on 2026-12-01, so this proposal is ready for the owner to commit or drop.

Committed by the owner on 2026-12-02 ("Commit CS-1709").

## Executor's notes (orch-11-CS-1709, 2026-12-04)

**The seam.** `packages/core/src/scene/world/brepSeam.ts` holds the draw path the world calls (`addBrep`, `removeBrep`) and imports `world/brep.ts` only by a dynamic `import()`, as `transform/lazyIr.ts` does for Cesium IR (CS-794). `world/brep.ts` installs itself there when it is evaluated, so it joins core's `sideEffects`. What gives a page b-rep forms imports it for that effect: the b-rep entry (`brep.ts`, so `@cesium/core/brep` and `cesium/brep`) and `brep/index.ts`, the kernel client and the caps. The entry is in `sideEffects` too: it only re-exports, and an application's bundler otherwise goes past it and drops its import; `scripts/checkBundle.mjs`'s side-effect page (the b-rep entry and the world) now fails without the installer, for core's entry and the umbrella's alike. A page with no world drops the installer, rightly, since nothing reads it. The builder doesn't, because the kernel and section workers use it and draw nothing. `World.addBrep` and `removeBrep` stay synchronous and call through the seam; called before anything installed it, they throw, naming the entries that load it. The caps draw through `World.addBrep`. No public export changed (`World.addBrep` is internal), so `api/surface.txt` is unchanged.

**Result.** The core entry's static closure loses the draw path's 15 modules (13 of `brep/`, `geometry/brep.ts` and `world/brep.ts`) and gains the seam: 345 to 331 by the static walk. Two optional modules stay, each for a reason of its own: `brep/gltf.ts` (the glTF reader's `BENTLEY_brep` extension) and `geometry/mesh.ts` (the queries' geometry backend). `test/coreEntryModules.test.ts` pins that, checks the seam reaches the draw path only dynamically, that the b-rep and caps entries and the kernel client load it and the workers don't, and that every example and spike calling `World.addBrep` loads it. `test/brepSeam.test.ts` runs the seam in a fresh module graph.

**Measurement.** Coldstart run 2026-12-04T22-12-55-110Z-mac-apple served the base (86d649e339) and the tip interleaved, 5 repetitions, with and without the board: 14 fewer module requests on every load (about 3%); module-load time is bimodal in both arms, so no clear change in it or in the first frame. Both arms are over the 1.4 s budget, which stays CS-1218's.

**Rendering.** `dyno lab parity` gave identical results at the base (a snapshot of 86d649e339) and the tip (8 cases, no errors). The four b-rep examples (brep-first-look, csg, clipping, transform-graph's assembly) load with a clean console at both, and their canvases match pixel for pixel but for the live timing text (the HUD's CPU and GPU figures, and csg's kernel times). `dyno lab subdivision` didn't run here: it needs a local OpenSubdiv build (`OPENSUBDIV_WASM_DIR`), which this machine doesn't set.
