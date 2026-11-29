# Three USD readers compared ([usd-readers.md](../../../../docs/design/usd-readers.md))

CS-900's instrument: one Lab harness that measures three USD readers over the same six SimReady samples. Nothing here is part of `@cesium/next`, and it adds no dependency. Its result feeds CS-901, the reader decision.

## What it measures

For each reader:

- **Size:** the files it ships, raw, gzip (level 9) and Brotli (quality 11).
- **Start time:** from `new Worker` on the page to a composed stage in that worker. The sample's layers are fetched before the clock starts and sent with the request; the reader's module is fetched with `no-store`, so every run fetches and compiles it as a first visit would.
- **Coverage** of CS-802 B's features (Robotics-Prop 5.0.0's FET001, FET006, FET009 and FET011, and UsdPhysics): each reader's composed stage becomes plain prim records, `facts.ts` counts the same facts from every reader's records, and each fact is checked against OpenUSD's.
- **What the page must allow:** read from the files themselves (`host.ts`): a shared memory means threads, so cross-origin isolation (COOP and COEP); any WebAssembly means `wasm-unsafe-eval`; `new Function(` or `eval(` in the JavaScript means `unsafe-eval`.

The readers:

| Reader                             | Module the worker loads                                                                      | Built from                                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| The subset reader (CS-833's spike) | `subsetEntry.ts`, bundled by `serve.mjs` with esbuild                                        | `../usd-subset/`                                                                     |
| LightUSD 1.0.0                     | its `next` module, `lightusd_next.{js,wasm}`; `lightusdRecords.ts` reads its flattened layer | LightUSD's tagged source, built as its `web/README.md` documents                     |
| OpenUSD 26.11.1 (wasm32, threads)  | `openusd/harness.cpp` linked against it, `openusd_reader.{js,wasm}`                          | OpenUSD's tagged source, `build_usd.py --build-target wasm`, then `openusd/build.sh` |

## Data and builds

Both live in the setup store, outside the repository. Never commit them, or anything made from them.

- **Samples:** `~/.cesium-bench/simready/foundation-1abf3ae2/`, with the source repository's `LICENSE.txt` (Apache 2.0) and a `SOURCE.md` beside them. One root layer per asset, as CS-833 measured (`serve.mjs` lists them).
- **Builds:** `~/.cesium-bench/usd-readers/`, with a `SOURCES.md` that records each source's URL, tag, commit and checksum, its license, and how it was built. The toolchain is emsdk 7.0.0 in `~/.cesium-bench/emsdk/7.0.0`.

## Run it

```sh
node spikes/usd-readers/serve.mjs --port 4102   # your own server: routes, builds, isolation
BENCH_URL=http://127.0.0.1:4102 npx @cesium/dyno measure start lab usdReaders --caller <you>
npx vitest run test/usdReaders.test.ts                        # the instrument's own logic, no data
```

`dyno lab usdReaders --url http://127.0.0.1:4102` runs it at once instead, for a check. The result is a Lab results file in `bench/results/`; its name is the run's id. The page alone, `/bench/usdReaders.html` on that server, has a Run button.

Rebuild the OpenUSD harness after changing `openusd/`: `spikes/usd-readers/openusd/build.sh`, or `build.sh openusd_oracle` for the oracle's build alone.

## The test oracle (CS-914)

`test/usdOpenUsdOracle.test.ts` composes each fixture with OpenUSD 26.11.1 and with the subset reader, and states every difference in stage facts (`facts.ts`), prim paths and errors, with which reader is right where that can be told (`oracle.ts`). Its fixtures are the six samples and CS-913's hostile files (`test/usdHostileFiles.ts`).

- **The build:** the same `openusd/harness.cpp`, linked for Node as `openusd_oracle.{js,wasm}` beside the browser's in the store's `harness/`. `openusd/oracle.mjs` runs it, one stage per child process, which `oracle.ts` kills at a deadline: a composition in WebAssembly can't be interrupted. The child also limits itself: a watchdog thread kills it at the deadline plus 2 seconds, or as soon as its parent goes away, and `oracle.ts` kills its live children when it exits or is signaled. Its memory stops at 2 GiB, and its stacks are 8 MiB (WebAssembly) and about 4 MB (V8), so deeply nested stages compose rather than overflow.
- **Asking for it:** the OpenUSD tests run only with `OPENUSD_ORACLE=1`, as `test:data` needs `FRAMES_DATA`, because each starts children of up to 2 GiB: `npm run test:oracle`. A plain `npm test` skips them. They also check the oracle's files against the sha256 sums in the store's `SOURCES.md` (update those lines after a rebuild), and the hostile test fails when OpenUSD finishes neither pinned case ("machine too loaded to compare").
- **Without the build** the oracle's tests skip, and the test file says why. The comparison's own tests run everywhere.
- **What it compares:** the stage facts, the prim paths, each shared prim's type and authored API schemas (the harness gives OpenUSD's authored list apart, without the schemas its registry adds), and the errors.
- **The verdicts,** per difference: `openusd` when both finished within their bounds (OpenUSD is the reference); `subset-limit` when the subset reader stopped at or applied one of its stated limits (its work limit, layer caps, the parsers' caps, the error list's cap, a message's cut) and `limitCanExplain` says the limit can explain the difference, which is only when something is missing from the subset reader's result; `cannot-tell` when OpenUSD ran past its deadline or crashed. Where the subset reader differs and OpenUSD is right, the test pins each case by name with why, and pins every finished fixture's count of each verdict, so a new case or a drift between verdicts fails.

```sh
spikes/usd-readers/openusd/build.sh openusd_oracle   # once, behind the heavy-job gate
OPENUSD_ORACLE=1 npx vitest run test/usdOpenUsdOracle.test.ts --silent=false   # prints the hostile files' table
```

## Settings and costs

- Five runs per reader and sample, interleaved, so drift on the machine falls on every reader alike; the first run is reported on its own as well as the median.
- Cross-origin isolation is set by `serve.mjs` on its own routes only: the harness page, its worker and the readers' files. The shared Vite config doesn't change.
- OpenUSD starts a pool of four threads (its TBB workers) when its module loads; that is part of its start time.
- The harness runs on the dev server, so the worker's own module is served unbundled. That cost falls on every reader alike.

## Files

| File                                                                  | What                                                                          |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `facts.ts`                                                            | Prim records, the facts counted from them, the features' checks, and coverage |
| `host.ts`                                                             | Sizes, and what a reader's files ask of the page (Node only)                  |
| `subsetRecords.ts`, `subsetEntry.ts`                                  | The subset reader's records, and its one-module entry                         |
| `lightusdRecords.ts`                                                  | LightUSD's flattened layer, from its JSON export, as records                  |
| `openusd/`                                                            | The OpenUSD harness (C++), its CMake file and build script                    |
| `openusd/oracle.mjs`, `oracle.ts`                                     | The test oracle: OpenUSD in a child process, and the comparison (CS-914)      |
| `samples.ts`                                                          | The six samples and the files each is read with                               |
| `serve.mjs`                                                           | The dev server: routes, builds, manifest, isolation                           |
| `../../bench/usdReaders.{html,ts}`, `../../bench/usdReadersWorker.ts` | The Lab harness and its worker                                                |
| `../../test/usdReaders.test.ts`                                       | The instrument's own logic, on fixtures                                       |
| `../../test/usdOpenUsdOracle.test.ts`                                 | The test oracle over the samples and CS-913's hostile files                   |
