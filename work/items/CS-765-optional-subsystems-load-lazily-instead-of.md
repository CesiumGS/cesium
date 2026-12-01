---
id: CS-765
title: Optional subsystems load lazily instead of through the @cesium/next barrel
kind: work
state: done
created: 2026-11-20
project: CS-389
claimed_by: orch-11-CS-765
touches: [packages/core/src/index.ts, packages/core/src/**, bench/suite/**, test, api/surface.txt, scripts/checkBundle.mjs]
---

The `@cesium/next` barrel (`src/index.ts`) pulls in every optional subsystem at load: b-rep, the transform graph, georeference, measure and engineering. CS-706 measured the dev server's module load growing from 123 ms to 475 ms, 35% of the cold start's growth. Loading those subsystems only when a page uses them should recover most of it.

Source: the owner's answer to CS-714 (A, file both items), 2026-11-20. Why now: the cold start is 1.26 s against a 500 ms goal. Rough size: medium. Decider: the executor for how each subsystem loads. Removing or renaming a public export, or changing an entry point's dependency rule (`test/importBoundary.test.ts`), comes back as a question. Filed: 2026-11-20.

## Done when

- A page that uses none of the optional subsystems loads none of their modules. A test lists the modules the core entry pulls in and fails when an optional subsystem joins them.
- The route compiler and the shader module load lazily: a default view loads neither (`docs/design/wgsl-input.md`, sections 4.3 and 8), and cesium-runtime's main module loads during `Engine.create` (CS-1433). (Reworded on 2026-11-29 by the WGSL restructure.) The earlier bullet: ~~Cesium IR loads lazily too. Since CS-53, `src/transform` imports Cesium IR's AD, builder and scalarize modules, which raised the viewer's startup modules from 492 to 501 (run 2026-11-21T16-10-32-739Z-mac-apple). Only content under a curvilinear map compiles routes, so a default view loads none of Cesium IR. (Added 2026-11-21, from orch-11's cold-start check after CS-53. The owner moved this ahead as CS-794, so it's done here once CS-794 lands.)~~ Struck on 2026-11-29: CS-1432 E builds the styling runtime in and loads it during `Engine.create` (CS-1433).
- The public API keeps its names: `npm run surface` shows no removal, and `api/surface.txt` is committed with any change.
- The coldstart Dyno run measures module load before and after, with run IDs cited, and the regression budget in `bench/suite/coldStart.mjs` tightens to what is measured, with headroom stated.
- `scripts/checkBundle.mjs` and the library build still pass.
- Run on a server of the executor's own, never the owner's 5190 or 5199.

Overlap noted on 2026-11-30 (the owner's overlap pass (2026-11-30: "Resolve, show me after")): CS-617 (scoped packages) and CS-977 (adapters leave core) may absorb this; check before dispatch.

## Executor's notes (orch-11-CS-765, 2026-12-01)

**What is already done.** Cesium IR and the route compiler load on demand since CS-794 (`transform/lazyIr.ts`, `test/lazyIr.test.ts`). The Slang compiler and the WebGL 2 backend load by dynamic import. The measure, engineering, time, frames, crs, ui and ion code sits in packages beside core since CS-617, and core's entry reaches none of it. The styling runtime's job types are reached only as asset URLs (`stylingRuntime.ts`): its WebAssembly module loads when the worker pool first asks for it, not at import. `Engine.create` doesn't load it yet; that is CS-1433's (it needs CS-764), so it isn't done here. No shader module exists in core's sources to load lazily.

**What was true before the split.** The core entry's static closure is 379 modules. Four optional subsystems are in it: b-rep (24 modules), georeference (11), the function maps in `transforms/` (16) and geometry queries (4). Dropping the entry's re-exports of their names takes the closure to 334 modules (45 fewer, about 12%): all of georeference and `transforms/` (27), 11 of b-rep's 24, and 2 of geometry's 4. The rest stay while the world draws b-reps (`scene/world/brep.ts`, called by `World.addBrep`) and the geometry backend reads meshes.

**The owner's answer (CS-1708, 2026-12-01): split the entries.** Round 2 gave b-rep, clip caps, georeference, the function maps and the geometry queries entries of their own: `@cesium/core/brep`, `/caps`, `/georeference`, `/transforms` and `/geometry`, and the umbrella's `cesium/brep` and so on, with the same names. The main entry re-exports none of them (148 names moved, none removed: `api/surface.txt` has the same 148 rows under the new entries). Clip caps got an entry of their own, `caps`, beside the four the item named, because `BrepCaps` and `MeshCaps` load the b-rep sectioning code. The clip names (`clipFilter`, `ClipShape`) stay on the main entry with `World.addClip`.

**Result.** The core entry's static closure is 336 modules, down from 379 (43 fewer, about 11%). All of georeference and `transforms/` (27 modules) and the caps, geometry-query and most b-rep modules left it. What remains of b-rep (14 modules) and geometry (2) is the world's own draw path (`scene/world/brep.ts`, `World.addBrep`), which CS-1709 puts behind a seam. `test/coreEntryModules.test.ts` pins this: the optional subsystems' public modules are absent, the draw path is listed, and a module joining or leaving fails.

**Built.** `test/coreEntryModules.test.ts` walks the core entry's static value imports and pins what it reaches: no Cesium IR, no route-compiler passes, no Slang, no WebGL 2 backend (each reached once dynamic imports count, so the checks aren't vacuous), no other package's code, and none of the optional subsystems but the world's draw path in `WORLD_DRAW_PATH`. Each new entry is checked to reach its own subsystem. A new optional module joining the entry fails it, naming the line; one leaving fails it too, so the list shrinks with CS-1709.

**Measurement.** See the report: the run IDs of the coldstart before and after are cited there. The budget in `coldStart.mjs` stays at 1,400 ms: restating it is the owner's, under CS-1218.
