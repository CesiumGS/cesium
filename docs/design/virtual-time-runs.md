# Virtual-time runs (design, 2026-11-30)

**What this holds:** how a test or a Lab check runs the engine faster than real time and still gets usable results: a recorded network, a replay transport on the request path, and a stepped engine clock. It is CS-1629's design, made against the code on main at `4f1bb14187`, the replay of CS-1626 (the request path). It is design only: nothing here is built. It files three build items, named at the end.

**Why it exists.** Lab parity and Dyno's suites render camera paths in real time against live ion, so a rendering change's train waits on real time and on the network's variance. Streamed image checks repeat only within FLIP 0.002 to 0.006 mean run to run (`docs/design/image-regression-in-dyno.md`), because selection settles a little differently each time. Checks of correctness (images, the settled state, refinement order) don't need real time. Only performance measurements do.

**What it read.** `packages/core/src/io/requestPath.ts`, `fetchProvider.ts` (`FetchProviderOptions.transport`, `sendBounded`, `send`), `fetchBytes.ts` (`timed`), `workerFetch.ts`; `packages/core/src/scene/Engine.ts` (`start`, `schedule`, `loop`, `time`), `engineReady.ts`; `packages/core/src/io/Jobs.ts`; `packages/core/src/streaming/RequestScheduler.ts`, `OriginHealth.ts`, `tilesetLoad.ts`, `tilesetUpdate.ts`, `tilesetCasters.ts`; every `performance.now`, `Date.now`, `setTimeout`, `setInterval` and `requestAnimationFrame` in `packages/core/src`; `packages/time/src/Clock.ts`; `bench/suite/commands/lab.mjs` and `parity/*.ts`; `scripts/setup.mjs`, `skyStore.mjs`, `dataFormats.mjs`, `dataStatus.mjs`; the tests that stub the loop today (`test/casterLoop.test.ts` among 47 files) and the quarantine (`test/quarantine.ts`). CS-816's item (the host steps the engine), CS-512, CS-513 and CS-328's items, CS-230's spec (`docs/superpowers/specs/2026-11-07-frames-5-earth-to-moon-design.md`, section 14).

## Not decided here

- The request path itself: CS-1626. This note only adds a transport under it.
- Performance measurement methods: CS-1494 and CS-1152.
- The frames replay's time and camera directors: CS-230. Its injected clock is an input here.
- CS-816's host API (advance to a time, wait until settled, read back). This note gives that API a clock to step. It doesn't name or shape the API.

## The shape in one page

1. **A recording is a folder in the setup store.** It holds each response a scene needed, keyed by its request (method, URL and `Accept`), and no token: a capture replaces every value it sent as a credential, wherever that value appears.
2. **The replay is a `FetchTransport`.** `FetchProviderOptions.transport` is already the one place every request leaves the engine (`fetchProvider.ts`). A run installs a provider whose transport serves the recording through a modeled link: latency, bandwidth, connections per origin and failures, all on the run's clock. The request path, the scopes, the worker relay and every loader stay as they are.
3. **The engine reads one clock.** Every engine read of time and every engine timer goes through one page-wide clock (`EngineClock`, working name), like `FetchProvider.default`. The wall clock is the default. A stepped clock holds time still inside a tick, and a run steps it tick after tick, as fast as the work allows.
4. **A step delivers, waits, then ticks.** It fires every timer due by the tick's virtual time, network arrivals included. It waits in real time until the work the engine started has finished (jobs, worker groups, pipeline compiles, buffer maps, image decodes, module imports), counting work that waits on the clock as idle. Then it runs the tick at that virtual time.
5. **Determinism follows from three orders.** The link admits requests in (virtual time, key) order, timers fire in (due time, sequence) order, and jobs apply in (priority, submission) order, as `Jobs` already sorts them. With the same camera path, clock, step, recording, link profile and seed, a run makes the same requests and gets the same images on one machine.

```ts
// Working names: the build items name them. Engine-internal (`@cesium/core/internal`).

/** The time the engine reads, and its timers. One per page, set before an engine is made. */
interface EngineClock {
  /** ms. The wall clock: `performance.now()`. A stepped clock: virtual, still inside a tick. */
  now(): number;
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(handle: number): void;
  /** One tick of the loop: `requestAnimationFrame` on the wall clock. */
  requestTick(callback: (now: number) => void): number;
  cancelTick(handle: number): void;
  /** Work the engine started: a stepped clock waits for it before the next tick. A no-op on the wall clock. */
  track<T>(work: Promise<T>): Promise<T>;
}

/** A recording, from the store or from a test's fixtures. */
interface Recording {
  readonly id: string; // the SHA-256 of its index
  lookup(key: RequestKey): RecordedResponse | undefined;
}
```

## Part 1: a recorded network

**What a recording holds.** One response per request a scene made, keyed by the request:

- **The key:** the method, the URL as sent (a credential-named query value compared by its name only), and the `Accept` header. A quantized-mesh tile's body depends on its `Accept` header (the extensions it asks for), so `Accept` is part of the key. No other request header is part of the key or kept.
- **The response:** its status; its headers, from an allowlist (`Content-Type`, `Cache-Control`, `ETag`, `Last-Modified`, `Retry-After` in its seconds form, `WWW-Authenticate`, `Location`); its body, as fetch decoded it; its decoded size and its size on the wire; and the time to its headers and to its last byte as captured.
- **Redirects, per hop.** A request the provider follows by hand (`redirect: "manual"`, `redirects.ts`) is recorded hop by hop: each 3xx with its `Location` under its own key. The replay answers it per hop the same way, so the provider's hop checks run on the replay as on the network. That is Node's case: in a browser a manual redirect is opaque and the provider refuses it, so the replay answers such a hop with an opaque redirect and the provider refuses it the same way. A request left to fetch's own `follow` is followed inside fetch, so the capture sees only the last response; it is recorded under the request's key with its final URL, and replayed as fetch would return it.
- **What it leaves out:** every request header, `Set-Cookie`, every other response header, and `Content-Encoding`. The replayed body is the decoded body, so `Content-Length` is its decoded size. So the length check in `fetchBytes.ts` (`lengthCheckable`) checks it as a same-origin, unencoded response.
- **One response per key.** When a capture sees a key twice, it keeps the last 2xx, else the last response, and counts the differences and the transient failures it saw in the manifest.

**The format.** A folder, readable with no tool:

```text
<store>/recordings/<name>/
  manifest.json   format, name, captured (date, commit, suite and its options),
                  each dataset's catalog license entry, counts and bytes,
                  the secret check's result, and the id
  index.json      one entry per key: the key, status, headers, body hash, sizes, times, capture order
  bodies/<sha256> each distinct body once
```

Bodies are stored by their SHA-256 (`io/sha256.ts`), so tiles that repeat are stored once. The id is the SHA-256 of `index.json`, and every run that replays a recording records its name and id. HAR was considered and not taken: it keeps request headers, credentials among them, and holds bodies in base64 inside one JSON file. A Playwright HAR also replays at the browser's router, below the clock, so it can't model a link in virtual time, and a Node test can't use it.

**Where it lives.** In the setup store, outside the repository, never committed (`AGENTS.md`): `RECORDINGS_DATA_DIR`, else `~/.cesium-bench/recordings`, beside the frames and sky stores. Its format joins `scripts/dataFormats.mjs` as a dataset with `format` in `manifest.json`, so a recording written in an older format reads as out of date, and `dyno data status` and the dev server's banner say so. Nothing made from a recording goes in a commit, a build, the handbook or a result: a result names the recording, and holds no body.

**No token in a recording.** The request path keeps keys out of loader-held addresses, but a request as sent still carries them: an inherited key in its query, a `Credential`'s header, ion's endpoint answer with its `accessToken`. The capture handles them by value, so no service needs a rule of its own:

1. **It keeps no request header,** so no `Authorization` value and no origin rule's header is ever written.
2. **It collects every secret value the run sent:** each header value the provider sent from a `Credential`, a source's headers or an origin rule, with its auth scheme stripped (`Bearer`, `Basic` and the like), as `source/conformance.ts`'s `remember` strips the `Bearer` scheme. ion sends `Bearer <token>` (`ion.ts`'s endpoint request) while its endpoint's body holds the bare `accessToken`, so the bare value is what must be found. It adds each query value under a name in `CREDENTIAL_PARAMETERS` or its prefixes (`fetchProvider.ts`) and the run's own tokens (the Lab's `runIon` already holds them for `redact`).
3. **It replaces each such value in every form it can take,** in keys, URLs, headers and text bodies, with a numbered placeholder (`recorded-secret-1`). The forms are those `bench/suite/headlessToken.mjs`'s `redactor` hides through `tokenForms` (as is, URL-encoded, base64 with and without padding, base64url), plus JSON-escaped. An endpoint's answer whose token is later sent as a header gets its token replaced in its body. A placeholder holds no quote or backslash, so a JSON body stays valid.
4. **A shape backstop, as `redactor`'s.** Anything shaped like a secret is replaced too, whether or not the run sent it: a JWT, and the value of any credential-named query parameter in every URL the recording holds: each key's URL, each final URL of a redirect fetch followed itself, each `Location`, and each URL inside a body. That catches secrets the run never sent: a signed URL a server redirected to (an Azure `sig=`, say), a signed URL in a listing the run didn't follow, or an endpoint answer refreshed after the run collected its values. The manifest counts these.
5. **A binary body isn't rewritten.** A placeholder would change its length and its offsets. A secret found in a binary body (in any form of step 3) refuses the write instead.
6. **It checks the whole recording before writing it.** It scans the manifest (the suite's options among them), the index and every body for each collected value in each form, and for the shapes. A hit refuses the write and names the request through `displayUrl`.

**The replay needs no value.** A placeholder is a label, not a lookup: nothing maps it back to a value, and nothing stores one. The recorded bodies hand the engine the placeholders, and it sends them back. No request header is part of a key, and a key compares a credential-named query value by its name only, so a request carrying a placeholder, a real key from the scene's own settings or no key at all finds the same entry. A placeholder's number therefore never decides a match.

**Its limit** is the name list's, as the proxy strip's is. A key that a scene puts in a URL itself, under a name the list doesn't hold and in no shape step 4 knows, isn't seen as a secret in step 2. Step 6 then catches it only if the run named it, so a scene that does this names its parameter to the capture and the replay (`secretParameters`), which treat it as credential-named, and the Lab names the run's tokens itself.

**How a recording is made and refreshed.** A capture is a real-time run on the live network: `dyno lab <suite> --record` (it needs the token and the `gpu` lock, as a live run does today). It installs a capturing transport, which wraps the global `fetch` and records what passes. A capture runs with no proxy, so the URL a transport sees is the URL the engine composed; a provider with a proxy refuses to capture. It writes the new recording beside the old one and swaps it in after the secret check, keeping the previous one for one step back. A recording is refreshed:

- **On a miss.** A replay that asks for a key the recording lacks fails in strict mode, naming the request and the command. A replay can't fetch the miss itself: it holds no token, and the requests it makes carry placeholders. So `--extend` is a capture, not a replay: it needs the real token and the `gpu` lock, reruns the suite live, and adds to the recording the keys it lacked (through the same capture rules), keeping the recorded response for every key it already had. The run says how many it added. A rendering change that selects other tiles extends its suite's recording once, and the base commit and the change then replay the same recording.
- **When the content changes upstream,** if a check wants the new content.
- **When its format moves,** as every store dataset is.

`npm run setup` doesn't capture recordings, as it doesn't build the sky pack: it reports whether each named recording is present and current.

**How a test names its recording.**

- **A Lab suite** names one in its `labSuites` entry (default: the suite's own name). `dyno lab <suite>` replays it when it is present, and `--live` runs on the network as today. A replay run needs no token, so `labNeedsToken` is false for it.
- **A Node test** builds a `Recording` in memory from its own fixtures (`recordingFrom({ url: body })`), so it stays hermetic and needs no store. A test that replays a store recording reads the store, so it is a data test, under `test/data`.

## Part 2: the replay transport

**Where it sits.** A run sets `FetchProvider.default` to `new FetchProvider({ transport: replay(recording, link) })`. Every request reaches it: a scope's requests (a scope reads `FetchProvider.default` per request unless a resolver gave its own provider), scope-less requests, and every worker's request, which the page makes through `fetchResource` (`workerFetch.ts`, CS-1626). The request path's composition, credentials, hook and one retry run unchanged above it, so no loader needs a special case. Two things stay outside, by CS-1626's own list: module imports and Emscripten's own wasm loads (the engine's code, from the local server), and images the browser loads (a credit's logo). In the Lab, the router answers every request to a host other than the local server with an error during a replay, and the run counts them, so content that bypasses the transport can't reach the network unseen.

**The link model.** The transport computes when each response's headers and body arrive, in the clock's time, and delivers them with clock timers:

- **Admission.** A request joins the link at the clock's `now`. Requests that join at the same virtual time are admitted in key order, then in the order of their calls for one key, not in the order the calls came. Requests from several workers reach the page in real-time order, so call order alone would make arrivals differ from run to run.
- **Connections.** Each origin has a limit of requests in flight on the link (default 6, as HTTP/1.1 in Chromium). An HTTP/2 profile has none. A request over the limit waits for one to finish. The engine's own windows (`RequestScheduler`, CS-146) sit above it, as they do over a browser.
- **Latency.** The headers arrive a profile's latency after the request reaches the link. The `captured` profile uses each response's captured time to its headers instead.
- **Bandwidth.** One shared link carries bodies one after another, first come first served, as the Lab's `throttledLod` does today (`linkFreeAt`). A body arrives whole, as one chunk, when its wire size has crossed the link. A canceled request leaves the link at the cancel's time, and the bodies behind it move up.
- **Failures.** A profile names a rate for each kind of failure: a network error, a status (503 with `Retry-After`, 429), headers with a body that never comes (the stall timer fires), and no headers at all (the time to first byte fires). Which requests fail is drawn from a generator seeded by the run's seed and the request's key, so a request keeps its fate when other requests change. A test can also fail named keys outright. A recorded non-2xx status (a 404 child) replays as recorded.

**Profiles.** `instant` (no latency, no bandwidth limit: the fastest settle checks), `captured` (the times as captured), and CS-328's named profiles, of which the one built today is 20 Mbit/s with 80 ms of latency (`throttledLod`). A run records its profile and seed.

**The fetch layer's timers ride the same clock.** `timed()` (`fetchBytes.ts`) arms its three timers with `setTimeout` and measures with `performance.now()`. Both go through `EngineClock`, so the time to first byte, the stall and the hard cap run in virtual time against the modeled link, and `TimedResponse.timing`, which `OriginHealth` learns from, holds virtual times. A request's timeout is then a fact of the model, the same on every run.

**Real-time replay.** On the wall clock the same transport paces the same model with real timers. That is the replay "at a modeled rate" that performance measurements may use, to remove the live network's variance without changing what they measure.

## Part 3: a stepped engine clock

**The seam.** `EngineClock` is page-wide, like `FetchProvider.default`: set it before making an engine, and an engine keeps the one it was made with. Threading a clock through each constructor would touch the same files and every call site between them, and the page already has one provider per page for the same reason. Each read of time and each timer that decides what the engine does goes through it, in `packages/core/src` and in the packages that build on core (frames and ion among them). The lists below are what this note found; they are not exhaustive, and the build item's design check finds the rest:

- **The loop:** `Engine.schedule` asks `requestTick` instead of `requestAnimationFrame`, and `Engine.time` reads `now()`, as does its zero, `engineScene.ts`'s `startTime`.
- **The timers:** the fetch layer's three; `RequestScheduler`'s resume timers; `tilesetCasters.ts`'s stale wake; `occlusionPass.ts`'s `wakeAt`; `world/caps.ts`; `ShaderSwap.ts`; `TerrainSource.ts`'s refit window; `moonMapLoad.ts`; `engineReady.ts`'s `timeoutMs`; `core/bulk.ts`'s slices; and frames' shared loads' release a task later (`frames/src/sharedLoads.ts`).
- **The reads:** transitions and fades, the exposure's adaptation, a tile's arrival and fetch start, eviction's cold age, the selection's and upload's budgets (`tileSelection.ts`, `tilesetUpdate.ts`, `tilesetUpload.ts`), the jobs' apply budget, the curvilinear fits and route placement's deadline (`world/routes.ts`), the source runtime's budget, `GlobeBudgeted.ts`, the body occluder's deadline (`bodyOccluder.ts`), the b-rep section's step budget (`brep/section.ts`), `GlobeImagery.update`'s default `nowMs`, a tileset's load milestones (`Tileset3D.ts`'s `createdAt`), the engine errors' repeat window (`EngineErrors.ts`), ion's endpoint cache expiry (`ion/src/ion.ts`), and `OriginHealth` and `Jobs`, which already take a `now` in their constructors.

**What keeps the wall clock, by name.** A seam test, `test/clockSeam.test.ts`, scans `packages/core/src` and the engine-side packages that build on it (`frames`, `ion` and the others the build item's check finds) and fails, naming the line, on a direct `performance.now`, `Date.now`, `setTimeout`, `setInterval` or `requestAnimationFrame` outside the clock's module, except at sites it lists with their reasons, as `test/fetchSeam.test.ts` does:

- guards of real threads and hardware: the worker watchdog (`workerWatchdog.ts`);
- measurements of the GPU: `GpuTimer.ts` and `GpuWork.ts`;
- wall-clock facts: an HTTP date in `Retry-After` (`fetchFailure.ts`), the expiry of iTwin's signed link (`itwin.ts`), and the Slang cache's last use (`slangCache.ts`);
- the controllers' fallback when no engine drives them (`GlobeController.ts`, `touchGestures.ts`);
- code in the workers, which measures its own work and doesn't decide what an output holds.

The ui package's panels and recorder refresh on wall-clock intervals and stay outside the scan, since they show the engine and don't drive it.

**Time inside a tick stands still.** On a stepped clock, `now()` doesn't move while a tick runs. A budget that measures elapsed time (`now() - start`) never spends anything, so each stepped tick does all the work that is ready: every arrived result applied, every upload made. That is what makes budgets deterministic: on the wall clock how much fits in a budget depends on the machine and its load. It also means an image at a virtual time shows what the link delivered by then, with all its work done. How fast a machine does that work is a real-time measurement's question. A test that checks how a budget spreads work across ticks keeps its own fake clock, as it does today. Statistics that time the engine's own work (`renderTick.ts`, `Jobs`' apply time) read zero in a stepped run. So wall-clock timings are recorded only in real-time runs, as CS-816 and CS-512 ask.

**A step.** `SteppedClock.step(ms)` takes the clock from `T` to `T + ms`:

1. **Deliver.** It fires every timer due by `T + ms`, in (due time, sequence) order, each with `now()` at its own due time. Network arrivals are timers, so a response is delivered at its modeled time.
2. **Wait.** With `now()` at `T + ms`, it waits in real time until no tracked work is pending, and fires any timer that work set for that time or earlier, until neither is left. Tracked work is what the engine started and the browser or a worker finishes: jobs (`Jobs`' running and queued counts), pipeline compiles (`createRenderPipelineAsync`, `createComputePipelineAsync`) and buffer maps (`mapAsync`). A stepped clock tracks the GPU's two by wrapping those methods once when it is installed, as `GpuWork.ts` already wraps the WebGPU prototypes to count them, so no subsystem changes for them. "Determinism" lists the other async work a step tracks. **Work that waits on the clock is idle.** A worker job fetches through the page (`gltfParse.ts`'s `get(url)`, relayed by `workerFetch.ts`), so a job can be waiting on a relayed request whose response the link delivers at a later virtual time. That job counts as idle, not pending: `WorkerFetchServer` tells the clock while the transport holds such a request, and the job counts again when its response is delivered. Otherwise the wait never ends: the job waits for the clock, and the clock waits for the job. The same holds for any tracked work that waits on a clock timer. A wait that passes a hang guard in real time fails the run, naming what is pending.
3. **Tick.** If the loop asked for a tick, it runs it with `now` at `T + ms`. A tick that asks for no next one leaves the loop asleep, as on demand; the next step still delivers.

So content that has arrived by a tick's time is decoded before that tick and applied in it, and a pipeline asked for in one tick is ready by the next. A run steps a fixed size, by default 1000/60 ms, which is one of its inputs.

**Where it meets the other clocks.**

- **CS-816** (the host steps the engine) may step this clock; its design is its own.
- **CS-230's directors** read the tick's `now` (`onTick`), so on a stepped clock they follow virtual time with no change.
- **The scene clock** (`packages/time/src/Clock.ts`) advances by the tick's `now`, so playing and paused follow virtual time. Its live mode and its default start time read `Date.now()`, so a virtual-time run sets its scene clock's time and doesn't use live mode. The time package doesn't change.

## Determinism

**A run's inputs.** The engine build; the machine, its GPU, driver and browser; the recording (its id), the link profile and the seed; the camera path and the scene clock's settings as functions of virtual time (not live mode); the source runtime's seeded `random` (`SourceRuntimeOptions.random`); the step size and count; the canvas size and pixel ratio; and the engine's settings.

**What it promises.** The same inputs give the same requests in the same order, the same arrivals in each tick, and the same images, bit for bit, on one machine. It doesn't promise equality across machines: Metal's compiler can reorder a float sum, as CS-816 states for its own steps.

**What makes it hold.**

- **No wall time on the path.** The clock seam and its test.
- **No live network.** The recording, and the Lab's router refusing other hosts during a replay.
- **One order for every race.** The link admits by (virtual time, key); timers fire by (due time, sequence); jobs apply by (priority, submission id), as `Jobs`' `sortByPriority` already breaks ties; and a step waits for started work before it ticks, so a worker's real speed never decides which tick a result lands in. That holds only for work the step tracks. The engine's async work outside `Jobs`, compiles and maps, as this note found it, and how each is brought under the step:
  - **Images decoded on the page's thread:** `createImageBitmap` in `scene/ShaderBindings.ts` (a texture), `globe/cityLight.ts` (city light tiles) and `io/moonMap.ts` (the Moon map's rasters). The browser decodes off the page's thread and resolves when done. A stepped clock wraps `createImageBitmap` once when it is installed, as it wraps the GPU's two methods, so a step waits for decodes.
  - **Dedicated worker groups:** the b-rep section and kernel workers (`brep/sectionClient.ts`, `brep/kernelClient.ts`), the Moon map worker (`io/moonMapLoad.ts`) and Slang's (`scene/slang.ts`). A section runs as a job of the engine's `Jobs` when the client is given it, else of a `Jobs` of its own, and the others own their ports. All of them go through `WorkerGroupPort`, so the port reports its jobs in flight to the clock, and a step waits for every group, not only the engine's `Jobs`.
  - **Module imports:** a source module's `import()` (`source/registry.ts`'s `importModule`, the one loader). It loads from the local server, outside the transport. The loader passes its promise to `track`, so a step waits for it; its time is real, but which tick it lands in isn't.

  What stays real-time, and why it doesn't reach an image: how long each tracked piece of work takes (a step waits for it, so only the run's length moves); the workers' own clocks (outputs depend on inputs, below); the GPU's queue beyond tracked compiles and maps (a tick's submissions finish in order before a read-back); images the browser loads itself (a credit's logo, outside the canvas's render); Emscripten's wasm loads at start (before the first step); and the ui package's intervals. Async work the design check finds and can't track is named as excluded in the seam test's list with its reason, or it breaks this promise and the item says so.
- **No budget measured in wall time.** Time stands still inside a tick.
- **Worker outputs depend only on their inputs.** The build item's design check confirms it for each job type, since a worker keeps the wall clock.

**How it is checked.** A run twice on one machine gives equal per-tick request logs and equal image hashes, on `test/fakeGpu.ts` in Node and in one browser run of a Lab suite.

## Which suites move and which stay

**Move to virtual time:**

- **Lab parity that runs 2.0 alone:** `lod` (its FLIP at 250 ms and 1 s and settled becomes FLIP at those virtual times on the link profile, with requests and bytes), `customShader`, `translucency`, `tracks`, `strokes` and `rayIds`.
- **Lab checks with no network that wait on real time:** `sky` (it renders 60 times 30 ms apart for the globe to settle) and `observer` (its groups tick through seconds of real time for adaptation and transitions). They need the stepped clock and no recording.
- **Image and settle checks:** Dyno's image checks (`cli.mjs images`) and the parity pages as checks, which become exact instead of within FLIP 0.006.
- **Refinement-order tests:** a tileset's order of requests and arrivals per tick, on an in-memory recording and a link profile.
- **Unit tests that wait on real time.** Test files stub the loop and the network by hand today: 23 stub `requestAnimationFrame`, 28 `performance.now` and 35 `fetch`, 47 files in all (`test/casterLoop.test.ts`'s `tick()` does all three). A shared stepped run replaces those stubs. Two quarantined files are fixed by it:
  - `test/curvilinearRoutes.test.ts` (CS-1203): its `settle()` waits three fixed 5 ms ticks for route pipelines that compile on real promises; a step waits for the tracked compiles instead.
  - `test/bulk.test.ts` (CS-1570): it busy-waits on the wall clock so that `core/bulk.ts`'s slices end; on the clock it advances the clock instead.

  The rest of the quarantine fails under load for reasons this doesn't touch (a wall-clock cost ceiling, a heap bound, Dyno's own locks and caches), so it stays.

**Waiting on the owner:** Lab parity that runs 1.x beside 2.0 on streamed or loaded content: `globe`, `imagery`, `heights`, `selection`, `tileset` and `models`. 1.x can't take this clock or this transport, so where they go is the second question in "For the owner".

**Stay in real time:**

- **Wall-clock performance measurements.** `dyno measure`, the scene suite's timings and cold starts (CS-1494 and CS-1152 own how they measure), the Lab's cost suites (`tracksBench`, `shaderCost`, `translucencyCost`, `observerCost`, `alloc`, `hitch`, `usdReaders`, `stylingRuntime`, and `baseline`, `instances`, `indirect` and `subdivision`, which time CPU, GPU or wall time), `surfaceProjection` (raw WebGPU, outside the engine, timing its mechanisms), `lod`'s wall time to settle, and the stress lane, whose point is load. Each may replay a recording at a modeled rate on the wall clock, to remove the live network's variance.
- **`strictMode`.** It counts the browser's own requests to the frames store through resource timing, which a replay transport wouldn't make.
- **Unaffected, with no network and no waits:** `precision`, `irWgsl`, `irGlsl`, `slang-probes`, `slang-kernels`, `atmosphere`, `ibl`, and `parity` (1.x and 2.0 on unlit, generated geometry).

## Settled here

Each is cheap to change, and the owner can overrule it from the digest:

- The replay is a `FetchTransport` under the request path, not a second provider kind or a loader option.
- A recording's key is the method, the URL as sent (credential-named query values by name only) and `Accept`; no other header is kept.
- Secrets are found by value (what the run sent as a credential, its auth scheme stripped, and its own tokens), in every form `redactor` covers plus JSON-escaped, and by shape (JWTs, credential-named query values in a body's URLs); they are replaced by numbered placeholders that nothing maps back; a binary body with a secret refuses the write; and the whole recording, its manifest and every URL it holds included, is scanned before it is written.
- One response per key: the last 2xx, else the last response.
- The format is a folder of JSON and bodies stored by SHA-256, not HAR.
- The store is `RECORDINGS_DATA_DIR`, else `~/.cesium-bench/recordings`, a dataset in `scripts/dataFormats.mjs`.
- A miss fails in strict mode; `--extend` is a live capture with the real token that adds the missing keys; `--record` captures anew.
- The link admits same-time requests in key order; bodies share one first-come link; failures are seeded per key.
- `EngineClock` is page-wide, like `FetchProvider.default`.
- Time stands still inside a stepped tick, so elapsed-time budgets don't bind there.
- A step waits for jobs, worker groups, pipeline compiles, buffer maps, image decodes and module imports, tracking the browser's by wrapping its methods once; a job parked on a relayed request counts as idle.
- The scene clock doesn't change; a virtual-time run sets its time and doesn't use live mode.
- The shared stepped run moves the two quarantined files; the other files that stub the loop or the network move when they are next changed.

## For the owner

Both are filed through the main session as decision items (`hitld rights who` gives each to the owner: a one-way door and conflicting evidence for the first, blast radius for the second; no precedent matches).

- **Which streamed content may a local recording hold?** The handbook (Dyno's tab, "Recorded tiles, replayed") and the benchmark plan (`docs/design/benchmark-suite.md`: "Mirror only what the license allows") say stream-only content can't be mirrored without clearing, and `docs/design/image-regression-in-dyno.md` says most ion assets' licenses forbid redistributing renders. The suites that would gain most stream ion's content (World Terrain, OSM Buildings, Bing imagery). The design is the same whatever the answer; only which recordings exist changes.
  - **A. (Recommended) Only content whose catalog license allows a copy,** plus generated and fixture content, until clearing. A capture refuses a dataset whose catalog entry doesn't allow one. The streamed suites keep running live, and the rest move now.
  - **B. Any content the run's own token can read, kept on this machine only,** treated like a browser's cache: never shared, never in a result, an image or the handbook, as the sky data is kept for research. It needs clearing too, of one narrower question: whether a private copy kept for the run's own use is allowed. Once cleared, the streamed suites move with no per-dataset check.
  - **C. Ask for clearing of ion's own assets first,** then record those; Bing's and Google's stay live.
- **Lab parity against 1.x in virtual time.** `globe`, `imagery`, `heights`, `selection`, `tileset` and `models` run the pinned 1.x in the same page. 1.x can render on demand (`useDefaultRenderLoop: false`), but it makes its requests through its own `Resource`, and its schedulers and budgets read its own `getTimestamp`. So it can't take this clock or this transport without patching its internals, and the pinned 1.x is the independent oracle (`docs/design/repository-build-and-release.md`). Until the answer, the six wait (above, "Waiting on the owner") and run as today.
  - **A. (Recommended) Cache 1.x's settled answers.** 1.x runs in real time, served the same recording by the Lab's router at a modeled rate, and its settled images, selections and heights are cached per recording id, pinned 1.x version, camera and size. A train replays only 2.0 in virtual time and compares against the cache, which changes only when the recording or the pinned 1.x does.
  - **B. These six stay in real time,** on the recording through the router, so they lose the network's variance but not real time.
  - **C. Both sides in real time on every run,** as today.

## The build items

All three under CS-195. The clock and the recording can be built side by side; the replay needs both.

- **"The engine clock: the loop, its timers and the request path's timers read one injected clock, and a stepped run ticks back to back"** (needs: none; CS-1626 is merged).
  - Done when: a design check against the code at its base commit lists every time read, every timer and every source of async work (promises the engine awaits that the browser or a worker settles) in `packages/core/src` and the engine-side packages on it, and agrees each with "The seam" and "Determinism" or names the difference; `EngineClock` and `SteppedClock` are built; `test/clockSeam.test.ts` fails, naming the line, on a planted `performance.now()` in `streaming/`; a step delivers, waits for jobs, dedicated worker groups, pipeline compiles, buffer maps, image decodes and module imports, counts a job parked on a relayed request as idle, then ticks; budgets don't bind inside a stepped tick, and each budget loop is shown to end; `test/curvilinearRoutes.test.ts` and `test/bulk.test.ts` pass on it and leave the quarantine; one stubbed file (`test/casterLoop.test.ts`) moves to the shared stepped run; a run on `test/fakeGpu.ts` twice gives equal per-tick logs and images; `test/unitSetup.ts` puts the default clock back after each file.
  - Touches: `packages/core/src` and the frames and ion sites (those in "The seam" and "Determinism", and what the design check adds), `test/clockSeam.test.ts`, a shared stepped-run helper in `test/`, the two quarantined files and `test/quarantine.ts`, and the architecture tab.
  - CS-816 (the host steps the engine): a pointer, not a need.
- **"Recorded networks: capture, store and name a recording of the responses a scene needs, with no token in it"** (needs: CS-1626; which datasets get recorded waits on the first owner question).
  - Done when: a design check against the code at its base commit (the transport seam, the store's conventions, the credential names) agrees with Part 1 or names the difference; the capturing transport, the store folder, its format in `scripts/dataFormats.mjs` and `dyno data status` are built; `dyno lab <suite> --record` and `--extend` work; planted canaries (a `Bearer` token in a header, an inherited query key, a token in an endpoint's body, URL-encoded, base64 and JSON-escaped forms, a JWT and a signed URL the run never sent, and a redirect to a signed URL, in its final URL and its `Location`) are absent from the written recording, and a token in a binary body or a planted miss of the scan refuses the write; `recordingFrom` builds an in-memory recording for Node tests.
  - Touches: `packages/core/src/io/` (a new recording module beside `fetchProvider.ts`), `bench/suite/commands/lab.mjs`, `scripts/dataFormats.mjs`, `scripts/dataStatus.mjs`, `scripts/setup.mjs`'s report, and the Dyno tab.
- **"Replayed networks in virtual time: a transport behind `fetchResource` that serves a recording over a modeled link, and the Lab suites that move to it"** (needs: the two above).
  - Done when: a design check against the code at its base commit agrees with Part 2 or names the difference; the replay transport and its link model (admission order, connections, latency, bandwidth, seeded failures, cancels) are built; the fetch layer's timers fire in virtual time against it; the same run twice gives the same arrival order and images; `lod`, `customShader`, `translucency`, `tracks`, `strokes` and `rayIds` run in virtual time with no token, and the Lab's router counts requests that bypass the transport; the real-time replay paces the same model on the wall clock; results record the recording, the profile, the seed and that the run was virtual.
  - Touches: `packages/core/src/io/`, `bench/suite/commands/lab.mjs`, the six parity pages, and the Dyno tab.
  - It overlaps CS-513 (the simulated network on the virtual clock), which the owner's release plan committed. Recommended: CS-513 takes this text and keeps its ID, and drops its need on CS-328, since the link model here needs CS-328's profiles' numbers, not its server. The 1.x suites follow as their own item after the second owner question.
