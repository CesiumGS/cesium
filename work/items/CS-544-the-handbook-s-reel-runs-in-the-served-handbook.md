---
id: CS-544
title: The handbook's reel runs in the served handbook as well as the static file
kind: work
state: dropped
reason: "The owner ditched the reel concept (2026-11-30): Dyno shows a live viewer, and the export shows a screenshot and how to run Dyno; CS-1145 removes the reel."
created: 2026-11-15
project: CS-199
needs: [CS-1145]
touches: [handbook/vite.config.ts, handbook/src/reel.tsx, handbook/DESIGN.md]
---

Overview's "See it run" reel works only in the built single file (`npm run handbook`). The build's bundle step in `handbook/vite.config.ts` puts the reel's engine module and its data into the page as inert text (`live-engine`, `reel-index`, `reel-data`), and `src/reel.tsx` imports the module from a blob when a reader presses Start. The dev server (`npm run handbook:dev`, and `npm run handbook:serve` on 5199) never runs that step, so the served handbook has no reel. The owner asked for it to work in both (2026-11-15).

Keep what the static file guarantees: one file, no network, no token, the sky-pack and secret guards. The served version may get the same blocks from the dev server (for example, middleware serving the engine module and the reel data from the setup store), as long as `reel.tsx` takes one path to start the reel in both.

## Done when

- The reel starts and plays its five chapters in the built file opened from disk, and in the served handbook on its port.
- The built file is unchanged in what it holds: no network, no token, and the build's guards still refuse a sky pack or a secret.
- The served handbook says plainly when the setup store's reel data is missing (`node handbook/reel/fetchData.mjs`), as the build does.
- `handbook/DESIGN.md`'s "The reel" section describes both.
- The page passes the UI checks in `AGENTS.md` ("UI and examples") in both versions, checked on a server of the executor's own, never the owner's 5199.

Needs CS-1145 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: The reel in the served handbook is the 5199 server and static build CS-1145 retires; the reel should be moved once, into the Docs page and its export.

## Note (2026-11-30, dropped)

The owner, 2026-11-30, while answering CS-1145's export questions: "let's just ditch the reel concept. in dyno it can show a live viewer, and in the export, a screenshot and explanation of how to run dyno is fine". CS-1145 removes the reel; nothing is left for this item.
