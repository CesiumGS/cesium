# What 3D Tiles costs an application that uses none: the seam's baseline (2026-11-24)

**What this holds:** the bytes and the start-up work of an application with no tileset, taken before the content-source seam's work (CS-554, CS-555) moves anything, for CS-553. CS-554 reads it to show the seam moved the figure. The design that asks for it is [content-source-seam.md](content-source-seam.md), "Entry points and the bundle"; the older ask is in [modular-renderer.md](modular-renderer.md).

**Taken at:** `1462317fea` (the claim commit of CS-553, on main's `9dacab2432`), on the packages as they publish: `pnpm run build`, then `node scripts/checkBundle.mjs`.

## How the bytes are taken

`scripts/checkBundle.mjs` builds a page that only calls `Viewer.create` with the defaults (an application that shows the globe and loads no tileset), with Vite in production mode. It already prints the main chunk and what loads with it. It now also prints one line per module of the streaming code that those chunks hold, from `scripts/build/streamingCost.ts`. Run it again and read the lines that start `checkBundle: streaming`:

```text
node scripts/checkBundle.mjs | grep "checkBundle: streaming"
```

What counts as the streaming code, by the module's path inside core's `dist/`:

- `streaming/`: the tile-tree kit, the tileset, the request scheduler and the byte cache.
- `tiles/`: the tile helpers.
- Tile content parsers in `io/`: glTF and GLB, composite tiles, feature and batch tables, and the Draco and Basis decoders (`glb`, `gltfParse`, `gltfTypes`, `gltfLights`, `composite`, `features`, `decoders`).

A module's size is what Rollup rendered for it after tree shaking and before the minifier, which sizes only whole chunks. So the per-file figures are unminified bytes of this code in the page, and they add up to the group's total, not to a share of the minified chunk. Compare like with like: the same column at another commit.

The check only reports. It adds nothing to its list of problems, and what it enforced before (the precise providers, the Slang compiler, Cesium IR, the WebGL 2 tier, the side-effect modules) is as it was.

## The bytes today

The globe-only page loads 26 modules of the streaming code: 150.1 KB rendered, 6.2% of the 2407.7 KB the page loads (its main chunk, 1655.5 KB minified, 476.3 KB gzipped). Group by group:

| Group                | Files | KB (rendered) |
| -------------------- | ----: | ------------: |
| `streaming/`         |    25 |         149.6 |
| `tiles/`             |     0 |           0.0 |
| Tile content parsers |     1 |           0.5 |

File by file, largest first:

| File | KB (rendered) | Group |
| ---- | ------------: | ----- |
| `streaming/Budgeted.js` | 20.4 | streaming |
| `streaming/volumes.js` | 19.1 | streaming |
| `streaming/Tileset3D.js` | 18.4 | streaming |
| `streaming/Stepwise.js` | 11.9 | streaming |
| `streaming/tilesetUpdate.js` | 11.5 | streaming |
| `streaming/Tile.js` | 10.2 | streaming |
| `streaming/tileCurvilinearMap.js` | 9.3 | streaming |
| `streaming/tilesetUpload.js` | 9.0 | streaming |
| `streaming/tilesetLoad.js` | 4.8 | streaming |
| `streaming/debugViews.js` | 4.5 | streaming |
| `streaming/debugVolumes.js` | 3.9 | streaming |
| `streaming/tilesetEviction.js` | 3.7 | streaming |
| `streaming/RequestScheduler.js` | 3.6 | streaming |
| `streaming/tilesetDebug.js` | 3.1 | streaming |
| `streaming/tilesetBody.js` | 3.1 | streaming |
| `streaming/tilesetCasters.js` | 2.7 | streaming |
| `streaming/TouchOrder.js` | 2.2 | streaming |
| `streaming/pipeline.js` | 2.1 | streaming |
| `streaming/tilesetQueries.js` | 2.0 | streaming |
| `streaming/tileMorph.js` | 1.5 | streaming |
| `streaming/tilesetState.js` | 1.3 | streaming |
| `streaming/dualPosition.js` | 0.7 | streaming |
| `io/features.js` | 0.5 | tile content parsers |
| `streaming/occluders.js` | 0.2 | streaming |
| `streaming/acceleration.js` | 0.2 | streaming |
| `streaming/occlusion.js` | 0.1 | streaming |

What these say:

- An application with no tileset still loads the tile-tree kit, because the globe is built on it: `globe/Globe.ts` imports `Tileset3D`, and the globe's selection and terrain import `Budgeted`, `Stepwise`, `Tile`, `volumes`, `tileCurvilinearMap`, `tileMorph` and the request scheduler. So most of this figure is shared with the globe and is not "3D Tiles" alone. That is the seam's point: `tree` is a kit that sources share. CS-554 shows what the seam moves by the same lines at its commit; a file that leaves the list, or shrinks, is the part only a tileset used.
- The glTF and Draco parsers aren't in the page: only `features.js` is (0.5 KB). They run in the content workers, which load by URL (`io/WorkerPool.ts`). This check sizes the page, not the workers.

## The start-up work today

The page's first frame, in Dyno's cold-start suite (`dyno suite coldstart`): a cold browser with no cache, on Dyno's `/viewer` page. That page makes a Viewer and loads one sample glTF model, and no tileset. The run's phases (modules, device, engine setup, content, first frame) are in the results store.

**The run.** Run `2026-11-24T10-59-19-411Z-mac-apple`, dated 2026-11-24 (10:59 UTC), taken at `2701a50b72` (it adds only the bundle report, a test and this document, so the page's code is the same as at `1462317fea`). It is Dyno's cold-start suite on `/viewer`: five repetitions, each in a new browser with an empty profile, against a warm dev server, with the Work board's request and without it (ten repetitions in all). It measured the first frame and its phases: modules, device, engine setup, content, and the reference data's span. Its values stay in Dyno's results store (`dyno result show --values`); none are copied here.

Two things to read it with:

- **Dyno marks the run failed, for a reason that isn't this baseline's.** Its check is "over budget: dyno first frame … > 1400 ms": Dyno's own page against Dyno's own cold-start budget. That budget is not this item's question, and it doesn't change the numbers.
- **All ten repetitions carry a warning, none is invalid.** The console had 404s, among them one ion asset's endpoint request (it answered 404), so that asset didn't load. The machine was quiet when each load started (the run records the CPU it waited for), but the CPU was busy during at least some loads. Read the phases as a baseline of this page on this machine, to be compared with a run of the same command on the same machine.

To take it again, at the seam's commit or this one:

```text
npx @cesium/dyno suite coldstart --port <your port> --item CS-553 --reps 5 --note "CS-553: first frame of Dyno's /viewer, no tileset"
```

CS-554 runs the same command on the seam's commit and compares the two runs' phases with `dyno suite compare`.
