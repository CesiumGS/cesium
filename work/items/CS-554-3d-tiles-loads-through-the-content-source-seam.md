---
id: CS-554
title: 3D Tiles loads through the content-source seam, with a @cesium/next/tiles entry point
kind: work
state: planned
created: 2026-11-16
project: CS-191
needs: [CS-552, CS-847, CS-553, CS-1662]
touches: [packages/core/src/streaming/**, packages/cesium/package.json]
---

Proposed under the owner's call to load every kind of source through one module seam (CS-551, `docs/decisions/2026-11-16-content-sources-as-modules.md`). It stays proposed until the seam's design and plan (CS-552) set its scope; that plan turns it into a planned item with its "Done when".

3D Tiles, today's `src/streaming/` code, moves behind the content-source seam, and a `@cesium/next/tiles` entry point exports its API, so an application imports only what it uses. Related: CS-553 (the bundle baseline it should improve on), CS-272 (3D Tiles format gaps), and the styling language's split from `FeatureStyle` in `docs/design/modular-renderer.md`.

## Done when

- `Engine.loadTileset`, `addTileset` and `addTerrain` move out of `Engine` (`src/scene/Engine.ts:1054-1180`). 3D Tiles and terrain then become sources behind the seam, not the core's structure. Added 2026-11-21, from the owner's review of 2.0's seams.
- 3D Tiles is the `3d-tiles` kind, exported by the tiles entry point (named per D5). `loadTileset(engine, url)` stays as its shorthand, and `world.add(tileset)` works as today.
- Its content decodes on `Jobs.submit`, with the want's priority, not plain worker requests.
- Its requests and cache go through the budget arbiter. `cacheBytes` stays as a cap on the tileset's share of the engine's byte budget.
- `FeatureStyle` and the metadata-to-property mapping move into the tiles module. The styling language's compiler stays in core.
- Credits come in with content, and the engine keeps one credit list across sources.
- Core imports nothing from the tiles module, and the import-boundary test enforces it. `scripts/checkBundle.mjs` shows what an application with no tilesets saves, against CS-553's baseline, with both commits named.
- The tiles parity suites (`dyno lab`) give the same results as the previous commit. A Dyno measurement of tile loading shows no regression, with run IDs cited.
- `npm run surface` is run, and `api/surface.txt` is committed.

Committed by the owner's release plan on 2026-11-17 (`docs/decisions/2026-11-17-release-plan-and-parity.md`).

The owner, 2026-11-30, chose "Split it" for CS-554: cesium-runtime is Rust, so a TypeScript tile-tree kit built now would be rewritten when tile selection moves into the runtime (CS-1651). The tile-tree kit and `Globe` leaving `Tileset3D` moved to CS-1662, after CS-1649's design. `Tileset3D`'s selection stays as it is until then.

## The owner's answers (2026-11-30, to orch-11 in-session)

- Where the `3d-tiles` kind lives: "new package now, should be moved to rust/cesium-runtime afterwards". It goes in a new package, `@cesium/source-3d-tiles`, and moves into cesium-runtime later.
- Timing: "Wait for CS-1662". The rest of this item waits for CS-1662's tile-tree kit, so it needs CS-1662. Its branch so far moves only `addTerrain` off `Engine`, held unmerged.

## Note (2026-12-05, CS-1649's design)

Its remaining done-whens (`Jobs.submit` with the want's priority, the budget arbiter) are met through cesium-runtime's session (CS-1843), with the engine's arbiter as the one ledger (CS-1834, answered A) and the host's request path pacing requests per origin (CS-1835, answered A). Source: `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.3.
