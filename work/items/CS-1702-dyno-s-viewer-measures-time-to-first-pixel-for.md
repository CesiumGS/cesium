---
id: CS-1702
title: Dyno's viewer measures time to first pixel for an ion tileset, stage by stage, and shows the sky and its progress instead of black while content loads
kind: work
state: planned
created: 2026-11-30
project: CS-199
---

## Done when

- **A Dyno measurement** of time to first pixel for `#/viewer?asset=75343` (New York City buildings) and the default sample, from navigation to the first frame with content, split by stage. The stages: module load, worker start, WebAssembly loads (cesium-runtime, Draco, Basis), device creation, pipeline compiles (each round, as CS-764 names them), the ion endpoint (both round trips when the account's token gets a 404 and the evaluation token retries, CS-1701), the tileset's root JSON, the first tile's fetch, decode and upload, and the first presented frame. Cold and warm runs, in the dev server and in a production build, with run IDs cited. It's a Dyno run, never an ad hoc script.
- **The Windows machine.** The same measurement can run there with one `dyno` command, so the owner can take it on the Windows laptop (Chrome on Direct3D 12). The item states that command and the numbers it got on the Mac. The Windows run itself is the owner's, and its results come back to the item's notes.
- **The breakdown names the largest costs,** with the existing items that cut each (CS-764, pipelines in one round; CS-765, lazy subsystems; CS-1218, Dyno's own first frame) and any new one, as proposals with the numbers. No fix goes in here beyond the loading state.
- **No black screen while content loads.** Dyno's viewer stops holding presentation for the whole load (`suspendPresentation` in `bench/suite/views/viewerHost.ts`). It shows the sky and the globe as soon as the engine draws, with a progress state naming the stage: starting the engine, asking ion, loading the tileset, first tiles. Then it frames the content when it's ready, so there's still no frame of the whole Earth jumping to the content. Checked in both themes, at 380 px, by keyboard, with reduced motion and a clean console, on the executor's own server, never 5190.
- The ion token goes nowhere visible (AGENTS.md).

## Notes

The owner, 2026-11-30: "why does the dyno viewer take so long to load?" and "when i load the nyc city buildings dataset on the windows machine it's several seconds of black screen before anything renders". The chief of staff's probe on the Mac (5190, dev server, warm module cache, the default sample): every module was loaded by about 0.2 s, the engine loop ran by about 1.6 s, and the first tiles arrived at about 8 s. The main thread's long frames totaled about 0.5 s, so the rest is off the main thread and not yet split. Dyno holds presentation from the viewer's creation until content is framed, so all of that shows as black. For New York City buildings, both endpoint round trips (404, then the evaluation token) fall inside it.

The owner chose "Run it now" during the pause: the measurement and the loading state now, and fixes wait for its numbers.

Not decided here: the fixes themselves (CS-764, CS-765, CS-1218 and any new one); the engine's own startup design.
