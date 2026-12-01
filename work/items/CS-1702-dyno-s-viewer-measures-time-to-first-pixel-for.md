---
id: CS-1702
title: Dyno's viewer measures time to first pixel for an ion tileset, stage by stage, and shows the sky and its progress instead of black while content loads
kind: work
state: done
created: 2026-11-30
project: CS-199
claimed_by: orch-11-CS-1702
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

### Executor's notes (orch-11-CS-1702)

**Built.** `dyno suite coldstart --first-pixel` (`bench/suite/firstPixel.mjs`, `bench/suite/coldStart.mjs`) measures the time from navigation to the first presented frame with content, split by stage. The stages are module load, worker start, the three WebAssembly fetches, device creation, the engine and viewer made, each round of pipeline compiles (rounds are found by overlap of the browser's compile calls), each ion endpoint round trip with its status, the tileset's root file, the first tile's fetch, its decode and upload (the engine's own `Tileset3D.pipeline` figures at first content), and the frame. The routes are New York City buildings as the owner opens them, the same framed on Lower Manhattan (`at`), and the default sample. Each route is served by the dev server and by a production build, and each load is cold (new, empty profile) and warm (the same browser, loaded again). The viewer leaves `dyno:*` marks (`bench/suite/views/loadStages.ts`); the engine's own `createdAt` and `firstContentAt` place the root and the first content.

**The Mac's measurement** is run 2026-12-01T17-42-53-745Z-mac-apple (Edge, headless; 36 loads, all valid): three routes (New York City buildings as opened, the same framed on Lower Manhattan, the default sample), each in the dev server and in a production build of Dyno's own page, cold and warm, three repetitions. The production page gets an empty results index and an empty release index, so it carries none of the dev page's run-summary requests. Earlier diagnostic runs (2026-12-01T07-31-09-905Z-mac-apple, 2026-12-01T07-52-22-502Z-mac-apple, 2026-12-01T17-27-22-090Z-mac-apple, 2026-12-01T17-28-16-770Z-mac-apple, 2026-12-01T17-29-45-586Z-mac-apple, 2026-12-01T17-31-13-589Z-mac-apple, 2026-12-01T17-31-59-777Z-mac-apple) are invalid, or they failed while the production half was being fixed: they found why nothing showed, and why the production half failed with no message (it loaded a page the build doesn't have, and then a page that needs generated handbook data and indexes; both are fixed, and every failure now prints why and is kept in the run).

**The breakdown, in shares of the first frame with content** (cold, medians of three; none of the figures is in this repository):

- **The black screen is gone and the sky comes first.** The first drawn frame (the sky and the globe) comes at about half to two thirds of the time to the first frame with content. For New York City buildings the rest, a third to a half of the wait, is ion, the root file and the first tiles, now under a visible globe and a named stage.
- **Module load** is a quarter to a third of the first frame with content in the dev server, and about a seventh to a fifth in a production build. It is the largest stage on the dev server for the default sample. Cut by CS-765 and CS-1708 (core's optional subsystems in entries of their own, so a page that uses none loads none), and for the dev page's own modules by CS-1218.
- **The engine and viewer made** is about a fifth to a quarter in the dev server and a quarter to nearly a half in a build (the default sample's largest stage there). Almost all of it is one long round of pipeline compiles; the other rounds are short. CS-764 (merged: pipelines in one round) is what makes it one round; what remains is the cost of that round. A proposal (a new item): compile first what the first frame draws, and the rest after it.
- **Device creation** is a tenth of the wait in a cold start and almost nothing warm. No existing item cuts it. A proposal (a new item): ask for the adapter and the device while the modules load.
- **Ion** (two round trips on every New York City load: the account's token turned away with 404, then the evaluation token) with the root file is a quarter of the first frame with content in the dev server, nearly two fifths in a build, and more than half on a warm load, where the cached modules and pipelines leave only the network. The two trips run one after the other, and the first only finds out the token is turned away. A proposal for the owner (a new item): ask with the evaluation token first for the assets in Dyno's public list, or both at once. It touches token handling, so it is the owner's call.
- **The first tiles** (the framed New York City route) are about a sixth to a fifth: their fetch and their decode and upload are of similar size, and the decode is the larger part of the engine's own pipeline after the network. No item cuts these.
- **Opened as the owner opens it, New York City buildings asks for no tile at all** (framed from so far away that every tile is below the screen-space error), so the buildings don't draw until someone zooms in; that is not a loading cost, and may be part of what the owner sees. A decision for the owner: frame the tileset where its tiles start to draw, or open it with a place.
- **Dyno's own page** (CS-1218) asks for all its run summaries in its first second in the dev server; the production half doesn't carry them.
- **Warm loads** are about half the cold ones in a build and about half to two thirds in the dev server.

**The Windows command** (the owner runs it on the Windows laptop, Chrome on Direct3D 12). In a checkout there with `pnpm install` done, the ion account token in `VITE_ION_TOKEN` (the environment or `.env.local`, as the dev server reads it), and `npx --no-install @cesium/dyno data status` saying every dataset is current:

    npx --no-install @cesium/dyno suite coldstart --first-pixel --browser chrome --port 5251 --reps 3 --note "Windows laptop, Chrome, Direct3D 12"

It is the foreground command, so it takes Dyno's own run lock (a file) and no hitld lock. Add `--served dev` to skip the production build (the build also needs `git` and is slow the first time), `--no-warm` to skip warm loads. Set `BENCH_HEADED=1` if headless Chrome gives no WebGPU device. The owner brings back the run ID (`dyno result list`) and a verdict in words. The command was not run on Windows; the Mac is the only machine measured.

The loading state's own review (both themes, 380 px, keyboard, reduced motion, console) is the main session's.
