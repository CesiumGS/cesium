---
id: CS-1728
title: "Setup runs on a fresh clone: the design tiles' module runner resolves package dependencies, and every store follows BENCH_STORE"
kind: work
state: done
created: 2026-12-01
project: CS-609
claimed_by: orch-11-CS-1728
---

## Done when

- On a fresh clone (`pnpm install --frozen-lockfile`, then `npm run setup`), setup finishes. Today `scripts/designTiles/moduleRunner.mjs` loads `packages/measure/src` through a Vite module runner rooted at the repository root and fails with "Cannot find module 'geographiclib-geodesic'". pnpm installs that dependency only inside `packages/measure`. The executor chooses the fix: resolve from the importing package, add the dependency at the root, or use pnpm's `public-hoist-pattern`. It says which and why, and checks for other packages' dependencies loaded the same way.
- Every store setup writes follows `BENCH_STORE` (or its own variable): the CesiumJS releases, the Slang tools, SMLib, Open CASCADE and the STEP samples as well as the frames data and the sky pack. A check with an empty temporary store is then truly fresh.
- The done-when's proof is the same end-to-end check orch-11 ran on 2026-12-02: a fresh worktree, a real install, and `npm run setup` into an empty temporary store, sky step included, exiting 0. The log names what landed where.
- It works on Windows and macOS: no shell commands, and paths from the store helpers.

## Notes

Found by orch-11's end-to-end setup check (2026-12-02, main at 5b0c533b41). Install succeeded, and setup downloaded the frames data (29 files, 138 MB), then failed at the design tiles step. The sky step, which comes after it, never ran, so CS-1706's sky path is still unchecked end to end. The main checkout works only because its older node_modules has the package hoisted. The owner's goal: a fresh clone needs only install plus setup.

Not decided here: what setup downloads; the sky pack's rules (CS-1706).

The owner, 2026-12-02, chose "Yes, run it next, bundle waits (Recommended)": it runs at the next free slot, and the next bundle waits for it.

Review notes (2026-12-02): `BENCH_STORE` now means the root of every store setup fills; before, it meant only the benchmark datasets folder. The datasets path is unchanged (`<BENCH_STORE>/datasets`). Dyno's CesiumJS releases route (`vite.config.ts`, `bench/suite/commands/suite.mjs`) and the handbook's store figures (`scripts/handbookData.mjs`) now follow it. Left on `~/.cesium-bench` because setup does not write them: results, servers, measurements, devices, the handbook font. Not done here: the sky fetch has no retry and its 120 s timeout covers the whole body (`scripts/verifiedDownload.mjs`); a flaky server can leave a fresh clone without a pack. File it if it bites.

Fix (2026-12-02): orch-11's sky build failed on `milkyway_2020_8k.exr` (137 MB) with "TimeoutError: The operation was aborted due to timeout", because `verifiedDownload` capped the whole request, body included, at 120 s, so a link under about 1.1 MB/s could never finish it. The timeout now bounds a stall (60 s with no connect, headers or body bytes), a failed or stalled try is retried twice with a 2 s wait, and a wrong hash, a body past the length or an HTTP 4xx stays final. The change reaches every caller of `scripts/verifiedDownload.mjs`: the frames data and catalog, PROJ grids (and the dev server's grid cache), the sky pack, the STEP samples and the handbook font.
