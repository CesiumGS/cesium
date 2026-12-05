# The builds and the package layout

Moved from the `cesium` package's README (CS-932), which now says what the package is for people who install it. The text is unchanged except for the links that the move broke. Paths such as `src/frames` are the ones the notes were first written with.

**The build** (`npm run build`, `scripts/build.mjs`) writes each package's
`dist/`: one ES module per source file (dependencies, siblings included, stay
imports; the shaders inlined; workers, WebAssembly and images under
`dist/assets/`, found through `import.meta.url`) and `dist/types/`
(declarations, `@internal` members stripped). It then packs every package
and checks the tarballs (`scripts/checkDeclarations.mjs`, publint and
`attw`). Development, the tests and Dyno don't need it: they run from source
through the `@cesium/source` export condition, which a release strips.

**The browser build** (part of `npm run build`, `scripts/build/browser.mjs`)
writes `packages/cesium/dist/browser/`: `cesium.mjs` (the core's ES
module, the shaders inlined), `cesium-time.mjs`, `cesium-frames.mjs`,
`cesium-crs.mjs`, `cesium-measure.mjs`, `cesium-ui.mjs`, `cesium-gpu.mjs`,
`cesium-brep.mjs`, `cesium-caps.mjs`, `cesium-georeference.mjs`,
`cesium-geometry.mjs`, `cesium-transforms.mjs` and
`cesium-ion.mjs` (the other entry points, `cesium/time` and so on, sharing
chunks under `assets/`: the request path, credentials and fetch provider are
one copy, so a host imports ion from `cesium-ion.mjs`, see
`docs/hosts/ion.md`) and `assets/` (the content worker and the
Draco and Basis wasm, each found relative to the module that loads it). A page
needs no bundler or TypeScript: a module script imports it, from its own
server or another origin (a CDN, with CORS headers, as npm CDNs send). The
files are ES modules only, loaded with `<script type="module">`, and 2.0 sets
no global, so 1.x's `Cesium` global can share the page with it. There is no
classic script. Browsers start workers only from the page's origin, so from another origin
the worker starts through a same-origin `blob:` module that imports the
real one (`WorkerPool`). Nothing generates code at runtime: under a
Content Security Policy only the workers need `'wasm-unsafe-eval'`, the
page nothing (`scripts/build/basisTranscoderEsm.ts`).

The package's `exports` also name these files, under a `browser` condition
on each entry point (`cesium` is `dist/browser/cesium.mjs`, `cesium/time` is
`cesium-time.mjs`, and so on), so a bundler that builds for browsers gets the
build with every package inside, and never resolves a bare `@cesium/core`
(CS-1444). There a host imports only `cesium` and `cesium/*`: an
`@cesium/*` package next to them is a second copy of the engine, which
warns once in the console. The packed checks (`browserExportProblems`,
`scripts/build/pack.mjs`) fail when an entry point lacks one. Where two
packages named `@cesium/core` meet, and what a host does about the types,
is in `docs/hosts/core-name-clash.md`. `standalone/index.html` loads two compressed
models (Draco, Basis) that way; serve the folder (e.g. `python -m
http.server` at the repository root; pages opened as `file://` load no modules
or workers) and open `/standalone/`, with `?lib=<url of
cesium.mjs>` and `?data=<models folder>` to load either from
elsewhere.

Layout: `src/math` (float64 geodesy), `src/gpu` (device, timers, allocators,
mips, IBL environment), `src/io` (worker pool, glTF parsing),
`src/render` (frame graph, byte layouts), `src/shaders` (WGSL),
`src/scene` (Engine, World, View, ViewLink, Camera), `demo/`, `test/`.
