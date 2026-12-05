# Spike: 2.0's engine on a native WebGPU (CS-1782)

The owner chose, in CS-1778, that our native viewer is 2.0's TypeScript engine on a native WebGPU, after a spike, with a Rust viewer on wgpu as the fallback (`docs/design/cesium-runtime-and-cesium-native.md`, section 6.4). This spike is that decision tool: what ran, on which host, what stopped the rest, what a native host must supply that a browser gives for free, and the choice it asks for.

Spike code only: nothing here is part of a published package, and no engine file changed. The spike's own `package.json` and lockfile pin its native hosts (`webgpu` 0.6.2, `electron` 45.6.1 and `deno` 2.9.6, installed with `pnpm install --ignore-workspace` in this folder); nothing was added to the root's or any package's manifest, or to the root lockfile.

## The decision it asks

Which native host carries 2.0's windowed native viewer. The owner answered the rest (CS-1876, 2026-12-05): **Node on Dawn for tests first** (engine and Lab tests on a real GPU in Node and CI), **Electron for desktop apps**, and the windowed host chosen after the Deno run. CS-1877 builds the native-host engine seams, Node on Dawn first.

The Deno run is in. Deno renders 2.0 headless as Dawn does: the parity scene's images are the browser's bit for bit in both. Deno's window surface exists, but making one over an AppKit window made by hand through FFI panicked in `raw-window-metal`; the spike doesn't show whether Deno or that window is at fault. Recommended for the windowed host: **Dawn plus a window package**, with Deno kept as the alternative if its surface draws from a windowing library's window ("The options"). It isn't decided here; it goes to the owner with this report.

## What ran, and what stopped each host

| Host                                          | Engine headless (offscreen target, read back)                                  | Engine in a window                                                                                             | Lab parity                                                                                      | What stopped it                                                                                                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Electron 45.6.1 (Chromium 156), pinned here   | Yes                                                                            | Yes: the translucency gallery example                                                                          | The seven token-free suites, and the parity scene's 2.0 images: see "Parity"                    | Nothing. It needs no engine change.                                                                                                                           |
| Node 24 on Dawn (`webgpu` 0.6.2), pinned here | Yes: a box, and the parity scene's eight 2.0 images, bit for bit the browser's | No: the package has no window or surface                                                                       | The parity scene's 2.0 images (the suites themselves are DOM pages that also draw 1.x in WebGL) | No Web `Worker` (an idle stub stands in, so no content loads yet), and no window.                                                                             |
| Deno 2.9.6 on wgpu, pinned here               | Yes: a box, and the parity scene's eight 2.0 images, bit for bit the browser's | No: its window surface panicked (in `raw-window-metal`, over a window made through FFI) before the first clear | The parity scene's 2.0 images, as for Dawn                                                      | Nothing headless: module workers, `fetch` and `createImageBitmap` are Deno's own, so nothing is stubbed. The window: a panic over a hand-made window (below). |
| Node, no GPU (a control)                      | Stops at the device                                                            | No                                                                                                             | No                                                                                              | No `navigator.gpu`. The engine's module graph loads; `Engine.create()` stops only for want of a device.                                                       |

Settings: the project's Mac (Apple silicon, Metal 3). Electron ran with the Lab's browser flags (`--enable-unsafe-webgpu`, `--enable-webgpu-developer-features`, `--force_high_performance_gpu`), context isolation, the sandbox and no Node in the page, from a dev server in this worktree. Round 1 (2026-12-04) borrowed an Electron 45.0.0 already on the machine; round 2 (2026-12-05) used this folder's pinned 45.6.1. The browser is the Lab's, headless Edge 158. Dawn ran in Node 24 through Vite's module runner. Round 3 (2026-12-05) ran Deno 2.9.6 on a bundle of the engine's source (`denoBuild.mjs`), and the browser and Dawn again from the same commit. The machine was loaded throughout (load averages above 30 on 8 cores), which matters for one case below.

### Electron

`electronRun.mjs gallery` opened a window on Dyno's gallery page for "Translucency: moments and exact" (`#/examples/translucency`), in both rounds. Both of the example's views drew (moments above, exact lists below), its status read "settled", and the console had no errors. The page found an `apple` / `metal-3` adapter, the same as the Lab's browser. Electron needs nothing new from the engine: it is a Chromium page.

One difference from the Lab's page: `SharedArrayBuffer` is absent in Electron's window, as in any page that isn't cross-origin isolated. The engine already checks for it (`io/stylingRuntime.ts`, `boundary/copyIn.ts`); an Electron app that wants it sets the COOP and COEP headers on its pages, as a website does.

### Node with no GPU (the control)

`nodeEngineProbe.mjs` loads `packages/core/src/index.ts` through Vite's module runner, which resolves the engine's `?raw`, `?url` and `?worker&url` imports as a native host's build would. The whole module graph loads. `Engine.create()` then fails with `NoRendererError: WebGPU is unavailable (navigator.gpu is missing)`. Nothing in the graph touches the DOM at import time.

The test suite already runs `Engine.create()` and whole ticks in Node on a stand-in device (`test/fakeGpu.ts`). Besides `navigator.gpu` and WebGPU's constants, it supplies only a stub `Worker`, because the content workers start with the engine. So for an offscreen tick with no content, a native host needs WebGPU and workers; content adds image decoding (below).

`--fake` runs the same steps on that stand-in device: `Engine.create()` succeeds and the probe's draw, view, tick and read back run without an error (the stand-in draws nothing, so its pixels are zeros). With Dawn's package installed, `--dawn` puts Dawn's `navigator.gpu` and globals in place, with an idle stub `Worker`, and renders the box offscreen and reads it back (next section).

### Node on Dawn

`nodeEngineProbe.mjs --dawn` puts Dawn's `navigator.gpu` and WebGPU constants in place (`create([])` and `globals` from `webgpu` 0.6.2), with an idle stub `Worker`, then runs `Engine.create()`, draws one box to an `OffscreenTarget` and reads it back: the box covers 256 of the 4,096 pixels, as it should. The adapter is Apple's Metal driver. `parity2Run.mjs dawn` then rendered the Lab parity scene's eight 2.0 images (four cameras, two color variants) with no console error, and they match the browser's bit for bit (see "Parity").

What Node on Dawn lacks, by its documentation and these runs:

- **A window.** The package "doesn't provide a way to render to an `HTMLCanvasElement`", and "What you can do is render to textures and then read them back" (node-webgpu's README, read 2026-12-04). A window needs a second native package with its own surface binding.
- **Web Workers.** Node has only `worker_threads`. The idle stub lets the engine start, but no content can load: glTF, tiles and imagery decode on the content workers. An adapter from `worker_threads` to the Worker shape is the step before any content scene runs here.
- **`createImageBitmap` and `OffscreenCanvas`** (`hostProbe.mjs`), for image decoding.

#### A destroy race the Dawn run found

The first `--dawn` run printed its steps, then Node exited on an unhandled `OperationError` from `GpuTimer` (`packages/core/src/gpu/GpuTimer.ts`). The timer maps a readback buffer, then waits for its tick's work before reading it (`.then(() => done).then(handler.mapped, …)`). `engine.destroy()` came in between and destroyed the buffer, so `getMappedRange` threw inside a promise nobody awaits. A page only logs an unhandled rejection; Node ends the process on one. The probes now let submitted work finish before `destroy()` (`queue.onSubmittedWorkDone()` and one macrotask), and record any unhandled rejection as a failed step; `--race` keeps the old order. It came in one of the two runs that destroyed at once. It is an engine bug for any host: `onMapped` doesn't check that the timer is still alive (a follow-up, in the report).

### Deno on wgpu

Deno 2.9.6 comes from npm (the owner's answer to CS-1875; npm has no 2.9.8). Deno can't resolve Vite's query imports, so `denoBuild.mjs` bundles the engine's source and `parity2.ts` with the library build's plugins and worker settings (`scripts/build/library.mjs`): the WGSL inlined, the workers and WebAssembly emitted beside the bundle and found through `import.meta.url`. The bundle goes outside the repository.

- `hostProbe.mjs` in Deno: `navigator.gpu`, WebGPU's globals, module workers, `fetch`, `createImageBitmap`, `OffscreenCanvas`, `SharedArrayBuffer` and `crypto.subtle` are all there. Missing: the 2D context of `OffscreenCanvas`, `requestAnimationFrame`, `ResizeObserver`, `devicePixelRatio`, the DOM and IndexedDB. The adapter is the Apple M2; wgpu reports no vendor or architecture name.
- `denoRun.mjs box`: `Engine.create()` runs with Deno's own module workers, nothing stubbed, and the box covers 256 of the 4,096 pixels, as on Dawn.
- `denoRun.mjs parity2`: the parity scene's eight 2.0 images, with no error, are the browser's bit for bit ("Parity"). wgpu compiles WGSL with its own compiler (Naga), not Chrome's (Tint), so this match is worth more than Dawn's; the scene is unlit, though, and the lit suites are where Tint builds already differ.

#### Deno's window surface

`denoWindow.mjs` opens one AppKit window through Deno's FFI (the system's own `libobjc` and AppKit; no windowing library is installed or approved), makes a `Deno.UnsafeWindowSurface` over it, and would clear it once, read the clear back and present it. `Deno.UnsafeWindowSurface` exists under `--unstable-webgpu`. On macOS it takes the `NSWindow` as `windowHandle` and its content view as `displayHandle` (the other way round fails with "ns_view is null").

Making the surface then **panicked Deno**: the panic came in `raw-window-metal` 1.1.0, over a window made by hand through FFI, the crate wgpu uses to put a Metal layer in the view: "requested change dictionary did not contain `NSKeyValueChangeNewKey`". It came the same way with the view as AppKit made it and with the view layer-backed. That crate watches the view's root layer for `contentsScale` and `bounds`, asks for the new value in every notice, and panics when one lacks it (its source, read 2026-12-05). It is not a lost device, and no tick was drawn. The spike doesn't show whether Deno or that hand-made window is at fault.

What this leaves open: whether a window from a windowing library (SDL, GLFW or winit) avoids the panic. Its view has a root layer too, so this can't tell. That probe needs a windowing library, which is a new native dependency: a question for the owner.

From Deno's documentation (read 2026-12-04): module workers only, which is what the engine uses; `createImageBitmap` from a `Blob` of PNG, JPEG, BMP, GIF or WebP; `OffscreenCanvas` with the `bitmaprenderer` and `webgpu` contexts only.

## Parity

### The parity scene's 2.0 images on every host

`parity2.ts` is the Lab `parity` scene's 2.0 half with no DOM and no 1.x: the same worlds, cameras and color variants as `parity/main.ts`, rendered to an `OffscreenTarget` and read back. `parity2Run.mjs` ran it in the browser (Edge 158), in Electron 45.6.1 and in Node on Dawn, and `denoRun.mjs` in Deno, and each host's eight images were compared with the browser's from the same commit: exact pixel counts and FLIP.

| Against the browser          | Images | Pixels that differ | Largest channel difference | FLIP mean |
| ---------------------------- | ------ | ------------------ | -------------------------- | --------- |
| Electron 45.6.1 (round 2)    | 8      | 0 in every image   | 0                          | 0         |
| Node on Dawn (rounds 2, 3)   | 8      | 0 in every image   | 0                          | 0         |
| Deno 2.9.6 on wgpu (round 3) | 8      | 0 in every image   | 0                          | 0         |

The images are real: every pixel lit at the oblique and top-down cameras, sky at grazing, and the scene small in the far shot, each image different (150 to 424 distinct colors each). So on this scene the four hosts give the same bytes: two Dawn builds (Edge's and the `webgpu` package's), Electron's Chromium 156, and wgpu with Naga. The browser's one console error in each run is its request for `/favicon.ico`, which the dev server doesn't have. The suites below show where Tint builds differ.

### The seven Lab suites, Electron against the browser

The seven Lab harnesses that need no ion token ran in the Lab's browser (`dyno lab`) and in Electron (`electronRun.mjs lab`), from the same dev server and commit: `parity`, `models`, `translucency`, `customShader`, `strokes`, `rayIds` and `tracks`. `electronRun.mjs compare` set every number the two runs share side by side. They can't run as they are on Dawn or Deno: they are DOM pages, and `parity`, `models` and the other 1.x comparisons draw 1.x in WebGL.

Round 1 (Electron 45.0.0, Chromium 156.0.8078.48):

- Every case passed in both, and no pass or fail flag differs. 410 of 414 numbers match exactly; `parity`, `models` (240 numbers), `strokes`, `rayIds` and `tracks` match in every number and string.
- Four FLIP means between two 2.0 images differ: `customShader`'s "translucent: tint green" and `translucency`'s "dense" and "thin" in the seventh significant digit, and `customShader`'s "tileset: height bands (WGSL)" by about 1 percent. That shader takes `length(positionWC) - 6369000.0` in 32-bit floats, where one step is half a meter at 6.4 million meters, and its hue repeats every 8 m, so a last-bit change moves whole bands.
- A second browser run matched the first in all 104 numbers of those two suites, so the differences come with the host: Edge 158 and Chromium 156 carry different Dawn and Tint builds, and Metal's compiler can reorder a float sum when the generated code changes (`AGENTS.md`).

Round 2 (Electron 45.6.1, Chromium 156.0.8078.129, after main's changes merged):

- 405 of 414 numbers match exactly. `parity`, `models`, `strokes`, `rayIds` and `tracks` match in every number, as in round 1, and `translucency`'s "dense" and "thin" and `customShader`'s "tint green" differ in the seventh significant digit again.
- `customShader`'s "height bands", "shear (MAT2) and heat" and "feature table: per face" differ by 1 to 1.4 percent. Electron 45.6.1 gives exactly Electron 45.0.0's values for all three; the browser's moved for the last two between the rounds while Edge stayed at 158.0.4370.45. So the engine's newer WGSL meets the two Tint builds differently: which cases differ depends on the code, as the rounding explanation predicts.
- **One case failed once:** `customShader`'s "absent attribute and property read zero", which must match the engine's own shader exactly (FLIP mean 0), came out with a FLIP mean of about 0.0017 in the first 45.6.1 run, and two metadata cases moved with it. A second 45.6.1 run passed it with FLIP 0 and gave the browser's values for the other two. So it varies from run to run in one host, not between hosts. The case captures after a fixed four ticks while the custom pipelines compile asynchronously, with shadows and ambient occlusion on, on a loaded machine; most likely the capture sometimes lands before everything is in place. That isn't proven here (a follow-up, in the report).
- Console errors: the same one in every run, the `customShader` harness's deliberately broken shader ("struct member nope not found"), which the case expects.

So Electron renders 2.0 as the browser does, from the same engine with no change: on the parity scene, the same bytes; on the suites, no pass or fail flag that holds from run to run differs, and the FLIP means that differ (image-difference scores, not accuracy) trace to float rounding between two Tint builds.

One round-1 Electron run lost its page partway through, during `models` after `parity`, with no crash report. It hasn't come back in any later Electron run, in either round; the crash listeners stay in `electron/main.cjs` so a repeat names its reason.

## What a native host needs that a browser gives for free

From a scan of `packages/*/src` (tests left out), `hostProbe.mjs` in each host, and the Dawn and Deno runs.

| Service                                                              | Where the engine uses it                                                                                                                                                                                                                                    | Browser, Electron  | Node                                      | Deno                                       | What 2.0 would change                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ----------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WebGPU (`navigator.gpu`, its constants)                              | `gpu/GpuDevice.ts` asks `navigator.gpu` for the adapter; `scene/deviceChoice.ts` probes it.                                                                                                                                                                 | Yes                | With Dawn's `webgpu` (ran)                | Yes                                        | Nothing for Deno. For Dawn, the host assigns `navigator.gpu` and the globals before `Engine.create()`. An `Engine.create({ gpu })` option would let a host hand in its GPU without touching globals: small.                                                                                                   |
| A window to present to                                               | `scene/renderTarget.ts`'s `CanvasTarget` takes a canvas element or an `OffscreenCanvas` and calls `getContext("webgpu")`; size from `ResizeObserver` and `devicePixelRatio`.                                                                                | Yes                | No                                        | Unstable (`UnsafeWindowSurface`); panicked | A target over any `GPUCanvasContext`-like surface, sized by the host, beside `CanvasTarget`. Deno's surface has `getContext("webgpu")`, so a thin target fits it. Offscreen rendering (`OffscreenTarget`) needs nothing.                                                                                      |
| The tick loop                                                        | `scene/Engine.ts` runs its loop on `requestAnimationFrame`; `GlobeController` and `touchGestures` use it too.                                                                                                                                               | Yes                | No                                        | No                                         | A scheduler the host supplies (its vsync, or a timer), defaulting to `requestAnimationFrame`. `touchGestures` already takes one (`schedule`).                                                                                                                                                                 |
| Workers                                                              | The content pool (`io/WorkerPool.ts`), the Moon map, the b-rep kernel and sections, and Slang compiles: `new Worker(url, { type: "module" })`, from `?worker&url` or `new URL(…, import.meta.url)`.                                                         | Yes                | No (only `worker_threads`)                | Yes, module workers                        | Nothing for Deno beyond serving the built worker files. Node needs an adapter from `worker_threads` to the Worker shape. `Engine.create`'s `workerUrl` (`WorkerPool.useScript`) already names the content pool's script; the other four would take the same.                                                  |
| Image decoding                                                       | `io/worker.ts` (imagery and star maps), `io/gltfParse.ts`, `globe/cityLight.ts`, `io/moonMap*.ts`, `scene/ShaderBindings.ts`: `createImageBitmap`, then often an `OffscreenCanvas` 2D context to read pixels; uploads through `copyExternalImageToTexture`. | Yes                | No                                        | `createImageBitmap` yes; 2D context no     | The largest change. Every place that reads pixels through a 2D canvas (`atmosphere/Sky.ts`'s mean albedo, the worker's star-map faces, the Moon map, city lights) needs another path where there is none: decode to RGBA8 behind one image-decoding seam, with a WebAssembly decoder where the host has none. |
| fetch                                                                | Every network read goes through the `FetchProvider` (`io/fetchProvider.ts`), which defaults to `globalThis.fetch`.                                                                                                                                          | Yes                | Yes                                       | Yes                                        | Nothing: the seam exists (CS-809). A host with no page origin gives absolute URLs.                                                                                                                                                                                                                            |
| The engine's own files                                               | Shaders are bundled (`?raw`). The decoders' WebAssembly, the styling runtime and the worker scripts are files beside the build, found by `import.meta.url`.                                                                                                 | Yes                | Yes, from `file:` URLs through a provider | Yes (`fetch` reads `file:` URLs)           | Mostly done: the data-resource seam (`io/dataResources.ts`, CS-808) reads the decoders' WebAssembly by name, and has a `FileDataProvider` for Node. The styling runtime and worker scripts would go through it too.                                                                                           |
| The WebAssembly loader                                               | Draco and Basis are instantiated from bytes (`wasmBinary`), not streamed; the styling runtime loads its own.                                                                                                                                                | Yes                | Yes                                       | Yes                                        | Nothing for the decoders. The styling runtime's loader would read through the data-resource seam.                                                                                                                                                                                                             |
| Fonts and text                                                       | The engine draws no text with a font: no `fillText`, no `FontFace`. Text is the UI package's, in the DOM, with CSS fonts.                                                                                                                                   | Yes                | No DOM                                    | No DOM                                     | Nothing in the engine. `@cesium/ui` is DOM-only and doesn't carry over; a native viewer brings its own UI. When glyphs come (the vector path's `glyph` kind), they are outlines on the GPU, not a font from the host.                                                                                         |
| The DOM                                                              | In the engine, only the WebGL 2 probe's fallback and the vendored Basis loader. The UI package throughout.                                                                                                                                                  | Yes                | No                                        | No                                         | Nothing in the engine.                                                                                                                                                                                                                                                                                        |
| Storage                                                              | `scene/slangCache.ts` caches Slang output in IndexedDB when there is one; the UI's inspector uses `localStorage`.                                                                                                                                           | Yes                | No IndexedDB                              | No IndexedDB                               | Nothing: the cache already skips itself without IndexedDB.                                                                                                                                                                                                                                                    |
| `SharedArrayBuffer`                                                  | `io/stylingRuntime.ts` and `boundary/copyIn.ts` check for it.                                                                                                                                                                                               | With COOP and COEP | Yes                                       | Yes                                        | Nothing.                                                                                                                                                                                                                                                                                                      |
| `crypto.subtle`, `TextDecoder`, `performance.now`, `structuredClone` | Throughout.                                                                                                                                                                                                                                                 | Yes                | Yes                                       | Yes                                        | Nothing.                                                                                                                                                                                                                                                                                                      |
| The build                                                            | The engine's source uses Vite's query imports (`?raw`, `?url`, `?worker&url`, `?basis-esm`).                                                                                                                                                                | Built by Vite      | Through a bundler or the library build    | The library build                          | A native host runs the library build, as any app does. In Deno they do: the bundle's workers and WebAssembly load from `file:` URLs (`denoBuild.mjs`).                                                                                                                                                        |

So three engine seams carry a native host: a GPU handed in, a presentation target and loop the host drives, and image decoding without a 2D canvas. Workers, fetch, the engine's files and the WebAssembly loader already have seams or work as they are in Deno.

## The options

The owner's answer (CS-1876) settles headless and desktop: Node on Dawn for tests, Electron for desktop apps. What's left is the windowed native viewer's host.

1. **Deno on wgpu.** Ran headless with nothing stubbed: Deno has module workers, `fetch` and `createImageBitmap` of its own, and its parity images are the browser's. Its window surface is unstable, and creating one over an AppKit window made through FFI panicked in `raw-window-metal`; the spike doesn't show whether Deno or that window is at fault. It also brings a second WebGPU implementation (wgpu and Naga) beside Chrome's, with its own validation, limits and shader compiler, so every Lab result would need checking twice. Deno can compile to a single executable.
2. **Dawn plus a window package.** The GPU the browser, Electron and the Node tests (CS-1876) already use, so the Lab's parity carries over to the native viewer as it is. `webgpu` 0.6.2 has no surface: a window needs a native binding that gives Dawn a surface over a window (Dawn's C API has one), and this spike found none ready to use and surveyed none. Costs: that binding (a new native dependency or one of our own), and the `worker_threads` adapter CS-1877 already plans.
3. **Electron.** Works today with no change, in a window, as all three rounds show; the owner's answer for desktop apps. It ships a whole Chromium, so it isn't a "native binary using the 2.0 renderer".
4. **Our own host on wgpu-native or Dawn's C API** with an embedded JavaScript engine. Full control, and the most work: we would write the Web APIs Deno and Node already have.
5. **The fallback: a Rust viewer on wgpu** over the runtime's crates (CS-1778 part 3, A). Shares the runtime and the WGSL, not the TypeScript engine.

Recommended: **2, Dawn plus a window package**, because it keeps one WebGPU implementation from the browser to the tests to the native viewer, builds on CS-1877's Node-on-Dawn seams, and the spike probed no such binding, so this rests on the one-implementation reasoning, not on a probe. The next step is a probe that finds or writes that binding and draws one cleared tick, as `denoWindow.mjs` tried for Deno. **1 stays the alternative** if a probe with a windowing library's window draws where ours panicked: it would save writing the binding. Both probes need a new native dependency, so both are the owner's call. 3 stays the desktop answer meanwhile; 4 and 5 only if neither 1 nor 2 can carry a window.

## What's left

- **The windowed host's probe** (the owner's call on a native dependency): a Dawn surface over a window from a window package, or Deno's surface over a windowing library's window, each drawing one cleared tick and then the engine's tick.
- **Dawn with content:** a `worker_threads` adapter (CS-1877), so `models` and the other content scenes run in Node and compare with the browser.
- **The two follow-ups** in round 2's report: the GPU timer's destroy race, and `customShader`'s fixed four-tick capture.

## Files

| File                             | What                                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`, `pnpm-lock.yaml` | This folder's own dependencies: `webgpu` 0.6.2, `electron` 45.6.1 and `deno` 2.9.6. Not part of the workspace.                        |
| `hostProbe.mjs`                  | Which host services exist and the adapter, in Node, Deno or a page.                                                                   |
| `probe.html`                     | The page the Electron run probes from.                                                                                                |
| `nodeEngineProbe.mjs`            | The engine in Node through Vite's module runner: the module graph, `Engine.create()`, and with `--dawn` a box read back.              |
| `parity2.ts`                     | The Lab parity scene's 2.0 half for any host, and the comparison of two hosts' images.                                                |
| `parity2.html`, `parity2Page.ts` | The page that runs `parity2.ts` in a browser or Electron.                                                                             |
| `parity2Run.mjs`                 | Runs `parity2.ts` in the browser, Electron or Node on Dawn, and compares two runs.                                                    |
| `denoEntry.ts`, `denoBuild.mjs`  | The engine's source and `parity2.ts`, bundled for Deno outside the repository.                                                        |
| `denoRun.mjs`                    | The engine in Deno from that bundle: `box` (a box read back) and `parity2` (the parity scene's images, for `parity2Run.mjs compare`). |
| `denoWindow.mjs`                 | Deno's window surface over an AppKit window made through FFI: one cleared tick, read back and presented (Deno panicked).              |
| `electron/main.cjs`              | The smallest Electron host: one window, no Node in the page, the Lab's flags, and crash listeners.                                    |
| `electronRun.mjs`                | Drives Electron through Playwright: `gallery` (a window and a screenshot), `lab` (token-free Lab harnesses), `compare`.               |

## Run it

Installing Electron fetches more than the npm tarball. Its `install.js` uses `@electron/get` to download the binary zip for Electron 45.6.1 from Electron's GitHub releases (github.com/electron/electron/releases), checksum-verified. pnpm 11 skips install scripts, so it was run by hand: `node spikes/native-webgpu/node_modules/electron/install.js`. The owner confirmed this download (CS-1832, 2026-12-05).

Installing Deno downloads nothing outside npm. The `deno` package takes its binary from an optional dependency on the npm registry, `@deno/darwin-arm64` 2.9.6 on this Mac. Its install script (`install.cjs`) only points the `deno` command at that binary; pnpm skipped it, and `node_modules/.bin/deno` runs the binary through `bin.cjs` without it.

The spike's `package.json` makes `affectedTests` run the full suite. That is a known cost, not changed here.

```sh
(cd spikes/native-webgpu && pnpm install --ignore-workspace)   # webgpu, electron and deno, here only
node spikes/native-webgpu/node_modules/electron/install.js        # Electron's binary (pnpm skips its install script)
npx @cesium/dyno serve start dyno                                 # your own dev server; note its port
node spikes/native-webgpu/hostProbe.mjs
node spikes/native-webgpu/nodeEngineProbe.mjs --dawn
# Each GPU step with the gpu lock (AGENTS.md); results go to --out, outside the repository
node spikes/native-webgpu/parity2Run.mjs browser --url http://127.0.0.1:<port> --out <dir>
node spikes/native-webgpu/parity2Run.mjs electron --url http://127.0.0.1:<port> --out <dir>
node spikes/native-webgpu/parity2Run.mjs dawn --out <dir>
node spikes/native-webgpu/denoBuild.mjs --out <bundle dir>
spikes/native-webgpu/node_modules/.bin/deno run -A spikes/native-webgpu/hostProbe.mjs
spikes/native-webgpu/node_modules/.bin/deno run -A spikes/native-webgpu/denoRun.mjs box --bundle <bundle dir>
spikes/native-webgpu/node_modules/.bin/deno run -A spikes/native-webgpu/denoRun.mjs parity2 --bundle <bundle dir> --out <dir>
spikes/native-webgpu/node_modules/.bin/deno run -A --unstable-webgpu spikes/native-webgpu/denoWindow.mjs
node spikes/native-webgpu/parity2Run.mjs compare <browser file> <other host's file>
node spikes/native-webgpu/electronRun.mjs gallery --url http://127.0.0.1:<port> --out <dir>
node spikes/native-webgpu/electronRun.mjs lab --url http://127.0.0.1:<port> --out <dir> parity models translucency
npx @cesium/dyno lab parity models translucency --url http://127.0.0.1:<port>
node spikes/native-webgpu/electronRun.mjs compare <dyno lab's results file> <the Electron run's file>
```

## Not decided here

- Native's and the plugins' paths (a parallel project, CS-1778).
- Which host carries the windowed native viewer.
- The native-host engine seams (CS-1877's).
