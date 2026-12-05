# Spike: 2.0's engine on a native WebGPU (CS-1782)

The owner chose, in CS-1778, that our native viewer is 2.0's TypeScript engine on a native WebGPU, after a spike, with a Rust viewer on wgpu as the fallback (`docs/design/cesium-runtime-and-cesium-native.md`, section 6.4). This spike is that decision tool: what ran, on which host, what stopped the rest, what a native host must supply that a browser gives for free, and the choice it asks for.

Spike code only: nothing here is part of a published package, and no engine file changed. Nothing was added to any manifest.

## The decision it asks

Which native host to build 2.0's native viewer on, from the options at the end. Recommended: **Deno on wgpu for the native viewer, behind three small engine seams, with Electron as the zero-change host for desktop apps today.** It isn't decided here; it goes to the owner with this report.

## What ran, and what stopped each host

| Host                               | Engine headless (offscreen target, read back) | Engine in a window                    | Lab parity suites                               | What stopped it                                                                                               |
| ---------------------------------- | --------------------------------------------- | ------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Electron 45.0.0 (Chromium 156)     | Yes, through the parity harnesses             | Yes: the translucency gallery example | Ran: see "Parity: Electron against the browser" | Nothing. It needs no engine change.                                                                           |
| Node 26 on Dawn (`webgpu` package) | Not run                                       | Not run                               | Not run                                         | The `webgpu` package isn't installed; installing it is a new dependency (questions in the report). See below. |
| Deno on wgpu                       | Not run                                       | Not run                               | Not run                                         | Deno isn't installed; installing it is a new runtime (questions in the report).                               |
| Node 26, no GPU (a control)        | Stops at the device                           | No                                    | No                                              | No `navigator.gpu`. The engine's module graph loads; `Engine.create()` stops only for want of a device.       |

Settings: the project's Mac (Apple silicon, Metal 3). Electron ran with the Lab's browser flags (`--enable-unsafe-webgpu`, `--enable-webgpu-developer-features`, `--force_high_performance_gpu`), context isolation, the sandbox and no Node in the page, from a dev server in this worktree. Electron was the one already on this machine, in another project's dependencies (`ELECTRON_PATH`); it is not a dependency of this repository.

### Electron

`electronRun.mjs gallery` opened a window on Dyno's gallery page for "Translucency: moments and exact" (`#/examples/translucency`). Both of the example's views drew (moments above, exact lists below), its status read "settled", and the console had no errors. The page found an `apple` / `metal-3` adapter, the same as the Lab's browser. Electron needs nothing new from the engine: it is a Chromium page.

One difference from the Lab's page: `SharedArrayBuffer` is absent in Electron's window, as in any page that isn't cross-origin isolated. The engine already checks for it (`io/stylingRuntime.ts`, `boundary/copyIn.ts`); an Electron app that wants it sets the COOP and COEP headers on its pages, as a website does.

### Node 26 with no GPU (the control)

`nodeEngineProbe.mjs` loads `packages/core/src/index.ts` through Vite's module runner, which resolves the engine's `?raw`, `?url` and `?worker&url` imports as a native host's build would. The whole module graph loads. `Engine.create()` then fails with `NoRendererError: WebGPU is unavailable (navigator.gpu is missing)`. Nothing in the graph touches the DOM at import time.

The test suite already runs `Engine.create()` and whole ticks in Node on a stand-in device (`test/fakeGpu.ts`). Besides `navigator.gpu` and WebGPU's constants, it supplies only a stub `Worker`, because the content workers start with the engine. So for an offscreen tick with no content, a native host needs WebGPU and workers; content adds image decoding (below).

`--fake` runs the same steps on that stand-in device: `Engine.create()` succeeds and the probe's draw, view, tick and read back run without an error (the stand-in draws nothing, so its pixels are zeros). With Dawn's package installed, `--dawn` puts Dawn's `navigator.gpu` and globals in place, with an idle stub `Worker`, and renders the box offscreen and reads it back. That is the first step to run once the package is approved.

### Node on Dawn: what it can and can't do, from its documentation

The `webgpu` package (0.6.2, Dawn for Node) gives `create()` for a `navigator.gpu` and `globals` for WebGPU's constants. It has no window: it "doesn't provide a way to render to an `HTMLCanvasElement`", and "What you can do is render to textures and then read them back" (node-webgpu's README, read 2026-12-04). So on Node, Dawn covers headless rendering only; a window needs a second native package (a windowing library with its own surface binding). Node also has no Web `Worker`, `createImageBitmap` or `OffscreenCanvas` (`hostProbe.mjs`, below).

### Deno on wgpu: what it can and can't do, from its documentation

Deno 2.9.8 was the current release when read (2026-12-05, from Deno's release page). Its WebGPU is built on wgpu (S38 in the design note). From Deno's documentation (read 2026-12-04):

- Module Web Workers: yes, and only module workers, which is what the engine uses.
- `createImageBitmap`: yes, from a `Blob` of PNG, JPEG, BMP, GIF or WebP (GIF and WebP since 2.7).
- `OffscreenCanvas`: since 2.8, with the `bitmaprenderer` and `webgpu` contexts only; `getContext("2d")` returns `null`.
- A window: `Deno.UnsafeWindowSurface`, marked unstable, makes a presentable WebGPU surface from a native window's handles (`NSView*` on macOS, `HWND` on Windows, X11 or Wayland on Linux), with `getContext("webgpu")` and `present()`. The window itself comes from a windowing library over FFI (SDL2, GLFW, winit), run with `--unstable-webgpu --unstable-ffi --allow-ffi`.

## Parity: Electron against the browser

The seven Lab harnesses that need no ion token ran in the Lab's browser (`dyno lab`, headless Edge 158) and in Electron 45 (Chromium 156, `electronRun.mjs lab`), on the same machine, from the same dev server and commit: `parity`, `models`, `translucency`, `customShader`, `strokes`, `rayIds` and `tracks`. `electronRun.mjs compare` set every number the two runs share side by side.

- **Every case passed in both**, and no pass or fail flag differs.
- **Five suites match exactly**, every number and every measured string: `parity` (1.x against 2.0 on the canonical cameras), `models` (240 numbers), `strokes`, `rayIds` and `tracks`.
- **Four of 414 numbers differ**, all in FLIP means between two 2.0 images:
  - `customShader`'s "translucent: tint green" and `translucency`'s "dense" and "thin": apart in the seventh significant digit.
  - `customShader`'s "tileset: height bands (WGSL)": about 1 percent apart. Its shader takes `length(positionWC) - 6369000.0` in 32-bit floats, where one step is half a meter at 6.4 million meters, and its hue repeats every 8 m. A last-bit change in that length moves whole bands across many pixels: the same rounding difference as the three above, made visible.
  - Not run to run: a second browser run of `translucency` and `customShader` matched the first in all 104 of their numbers. So the differences come with the host: Edge 158 and Electron's Chromium 156 carry different Dawn and Tint builds, and Metal's compiler can reorder a float sum when the generated code changes (`AGENTS.md`). A browser on Electron's Chromium version would confirm it; this run didn't have one.
- **Console errors**: the same one in both, the `customShader` harness's deliberately broken shader ("struct member nope not found"), which the case expects.

So Electron renders 2.0 as the browser does, from the same engine with no change: no pass or fail flag differs, and four FLIP means (image-difference scores, not accuracy) differ, three in the seventh digit and one by about 1 percent on "tileset: height bands", most likely from float rounding in the shader.

One Electron run lost its page partway through, during `models` after `parity`, with no crash report in macOS's logs. It hasn't come back: `models` alone, and then all seven suites again with crash listeners on (`render-process-gone`, `child-process-gone`, the page's `crash` event), passed with no error. What closed that first page can't be told from what it left; the listeners stay in `electron/main.cjs` so a repeat names its reason.

The parity harnesses can't run as they are on Deno or Dawn. They are DOM pages, and `parity`, `models` and the other 1.x comparisons draw 1.x in WebGL, which no native host has. On a native host, the comparison is 2.0's images there against 2.0's in the browser, through the harnesses' 2.0 halves with `OffscreenTarget` and a read back (see "What's left").

## What a native host needs that a browser gives for free

From a scan of `packages/*/src` (tests left out) and `hostProbe.mjs` in each host. "Deno" is from its documentation, not a run.

| Service                                                              | Where the engine uses it                                                                                                                                                                                                                                    | Browser, Electron  | Node 26                                   | Deno (docs)                            | What 2.0 would change                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ----------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WebGPU (`navigator.gpu`, its constants)                              | `gpu/GpuDevice.ts` asks `navigator.gpu` for the adapter; `scene/deviceChoice.ts` probes it.                                                                                                                                                                 | Yes                | No                                        | Yes                                    | Nothing for Deno. For Dawn, the host assigns `navigator.gpu` and the globals before `Engine.create()`. An `Engine.create({ gpu })` option would let a host hand in its GPU without touching globals: small.                                                                                                   |
| A window to present to                                               | `scene/renderTarget.ts`'s `CanvasTarget` takes a canvas element or an `OffscreenCanvas` and calls `getContext("webgpu")`; size from `ResizeObserver` and `devicePixelRatio`.                                                                                | Yes                | No                                        | Unstable (`UnsafeWindowSurface`)       | A target over any `GPUCanvasContext`-like surface, sized by the host, beside `CanvasTarget`. Deno's surface has `getContext("webgpu")`, so a thin target fits it. Offscreen rendering (`OffscreenTarget`) needs nothing.                                                                                      |
| The tick loop                                                        | `scene/Engine.ts` runs its loop on `requestAnimationFrame`; `GlobeController` and `touchGestures` use it too.                                                                                                                                               | Yes                | No                                        | No                                     | A scheduler the host supplies (its vsync, or a timer), defaulting to `requestAnimationFrame`. `touchGestures` already takes one (`schedule`).                                                                                                                                                                 |
| Workers                                                              | The content pool (`io/WorkerPool.ts`), the Moon map, the b-rep kernel and sections, and Slang compiles: `new Worker(url, { type: "module" })`, from `?worker&url` or `new URL(…, import.meta.url)`.                                                         | Yes                | No (only `worker_threads`)                | Yes, module workers                    | Nothing for Deno beyond serving the built worker files. Node needs an adapter from `worker_threads` to the Worker shape. `Engine.create`'s `workerUrl` (`WorkerPool.useScript`) already names the content pool's script; the other four would take the same.                                                  |
| Image decoding                                                       | `io/worker.ts` (imagery and star maps), `io/gltfParse.ts`, `globe/cityLight.ts`, `io/moonMap*.ts`, `scene/ShaderBindings.ts`: `createImageBitmap`, then often an `OffscreenCanvas` 2D context to read pixels; uploads through `copyExternalImageToTexture`. | Yes                | No                                        | `createImageBitmap` yes; 2D context no | The largest change. Every place that reads pixels through a 2D canvas (`atmosphere/Sky.ts`'s mean albedo, the worker's star-map faces, the Moon map, city lights) needs another path where there is none: decode to RGBA8 behind one image-decoding seam, with a WebAssembly decoder where the host has none. |
| fetch                                                                | Every network read goes through the `FetchProvider` (`io/fetchProvider.ts`), which defaults to `globalThis.fetch`.                                                                                                                                          | Yes                | Yes                                       | Yes                                    | Nothing: the seam exists (CS-809). A host with no page origin gives absolute URLs.                                                                                                                                                                                                                            |
| The engine's own files                                               | Shaders are bundled (`?raw`). The decoders' WebAssembly, the styling runtime and the worker scripts are files beside the build, found by `import.meta.url`.                                                                                                 | Yes                | Yes, from `file:` URLs through a provider | Yes (`fetch` reads `file:` URLs)       | Mostly done: the data-resource seam (`io/dataResources.ts`, CS-808) reads the decoders' WebAssembly by name, and has a `FileDataProvider` for Node. The styling runtime and worker scripts would go through it too.                                                                                           |
| The WebAssembly loader                                               | Draco and Basis are instantiated from bytes (`wasmBinary`), not streamed; the styling runtime loads its own.                                                                                                                                                | Yes                | Yes                                       | Yes                                    | Nothing for the decoders. The styling runtime's loader would read through the data-resource seam.                                                                                                                                                                                                             |
| Fonts and text                                                       | The engine draws no text with a font: no `fillText`, no `FontFace`. Text is the UI package's, in the DOM, with CSS fonts.                                                                                                                                   | Yes                | No DOM                                    | No DOM                                 | Nothing in the engine. `@cesium/ui` is DOM-only and doesn't carry over; a native viewer brings its own UI. When glyphs come (the vector path's `glyph` kind), they are outlines on the GPU, not a font from the host.                                                                                         |
| The DOM                                                              | In the engine, only the WebGL 2 probe's fallback and the vendored Basis loader. The UI package throughout.                                                                                                                                                  | Yes                | No                                        | No                                     | Nothing in the engine.                                                                                                                                                                                                                                                                                        |
| Storage                                                              | `scene/slangCache.ts` caches Slang output in IndexedDB when there is one; the UI's inspector uses `localStorage`.                                                                                                                                           | Yes                | No IndexedDB                              | No IndexedDB                           | Nothing: the cache already skips itself without IndexedDB.                                                                                                                                                                                                                                                    |
| `SharedArrayBuffer`                                                  | `io/stylingRuntime.ts` and `boundary/copyIn.ts` check for it.                                                                                                                                                                                               | With COOP and COEP | Yes                                       | Yes                                    | Nothing.                                                                                                                                                                                                                                                                                                      |
| `crypto.subtle`, `TextDecoder`, `performance.now`, `structuredClone` | Throughout.                                                                                                                                                                                                                                                 | Yes                | Yes                                       | Yes                                    | Nothing.                                                                                                                                                                                                                                                                                                      |
| The build                                                            | The engine's source uses Vite's query imports (`?raw`, `?url`, `?worker&url`, `?basis-esm`).                                                                                                                                                                | Built by Vite      | Through a bundler or the library build    | The library build                      | A native host runs the library build, as any app does. Whether its emitted worker and WebAssembly URLs resolve under `file:` in Deno is the first thing the Deno run checks.                                                                                                                                  |

So three engine seams carry a native host: a GPU handed in, a presentation target and loop the host drives, and image decoding without a 2D canvas. Workers, fetch, the engine's files and the WebAssembly loader already have seams or work as they are in Deno.

## The options

1. **Deno on wgpu** (recommended for the native viewer). One runtime with WebGPU, module workers, `fetch` and `createImageBitmap` built in; wgpu gives Metal, Direct3D 12 and Vulkan. Costs: the image-decoding seam (Deno has no 2D context), a presentation target over `UnsafeWindowSurface` (unstable) and a windowing library over FFI, and the tick loop's scheduler. Risk: the window surface and FFI are unstable flags, and wgpu's validation and limits differ from Dawn's, so the Lab's parity suites must run there before we lean on it. Deno can compile to a single executable, which suits "native OS binaries".
2. **Node on Dawn.** The same WebGPU implementation as Chrome (Dawn), so the closest images to the browser. Costs: everything in option 1, plus a `worker_threads` adapter, plus a second native package for the window, since `webgpu` is offscreen only. Strong for headless rendering (servers, tests, image checks in CI); weak for a window.
3. **Electron.** Works today with no change, as the run above shows. It is the answer for desktop apps that want 2.0, but it ships a whole Chromium, so it isn't a "native binary using the 2.0 renderer" in the owner's sense.
4. **Our own host on wgpu-native** (`webgpu.h`) with an embedded JavaScript engine. Full control, and the most work: we would write the Web APIs Deno already has.
5. **The fallback: a Rust viewer on wgpu** over the runtime's crates (CS-1778 part 3, A). Shares the runtime and the WGSL, not the TypeScript engine.

Recommended: **1 for the native viewer, 3 as the supported desktop path now, 2 for headless use** (they share the three seams), and 5 only if the Deno run shows the engine can't run well on wgpu. Not decided until the Deno and Dawn runs below are done.

## What's left, once approved

- Deno: `deno run -A spikes/native-webgpu/hostProbe.mjs`, then the engine offscreen in Deno (a Deno twin of `nodeEngineProbe.mjs` over the library build), then the window.
- Dawn: `node spikes/native-webgpu/nodeEngineProbe.mjs --dawn`, with the package in this folder only.
- The Lab's parity suites on each: the harness pages are DOM pages and the parity suites compare against 1.x in WebGL, which no native host has. On a native host, the comparison is 2.0's own images there against 2.0's in the browser, through the harnesses' 2.0 halves with `OffscreenTarget` and a read back.

## Files

| File                  | What                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `hostProbe.mjs`       | Which host services exist and the adapter, in Node, Deno or a page.                                                      |
| `probe.html`          | The page the Electron run probes from.                                                                                   |
| `nodeEngineProbe.mjs` | The engine in Node through Vite's module runner: the module graph, `Engine.create()`, and with `--dawn` a box read back. |
| `electron/main.cjs`   | The smallest Electron host: one window, no Node in the page, the Lab's flags.                                            |
| `electronRun.mjs`     | Drives Electron through Playwright: `gallery` (a window and a screenshot), `lab` (token-free Lab harnesses), `compare`.  |

## Run it

```sh
npx @cesium/dyno serve start dyno          # your own dev server; note its port
node spikes/native-webgpu/hostProbe.mjs
node spikes/native-webgpu/nodeEngineProbe.mjs
# Electron, with the gpu lock (AGENTS.md); results go to --out, outside the repository
ELECTRON_PATH=<an Electron binary> node spikes/native-webgpu/electronRun.mjs gallery --url http://127.0.0.1:<port> --out <dir>
ELECTRON_PATH=<an Electron binary> node spikes/native-webgpu/electronRun.mjs lab --url http://127.0.0.1:<port> --out <dir> parity models translucency
npx @cesium/dyno lab parity models translucency --url http://127.0.0.1:<port>
node spikes/native-webgpu/electronRun.mjs compare <dyno lab's results file> <the Electron run's file>
```

## Not decided here

- Native's and the plugins' paths (a parallel project, CS-1778).
- Which native host ships.
