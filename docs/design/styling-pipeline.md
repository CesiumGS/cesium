# The styling pipeline: front ends to one program, stages fed each tick, shapes out, and the runtime's own GPU executor on a shared device (design note, 2026-12-05)

**What this holds:** The design CS-1853 asks for. The owner reframed CS-1793's decisions into one styling pipeline (CS-1850 to CS-1852), chose "Runtime drives GPU" in CS-1853's note, and answered CS-1857 "Only via wgpu". This note covers the pipeline end to end. Front ends compile each styling language to one program form (section 3). Stages are fed by viewer inputs each tick (sections 3.3 and 4.5). Out come attribute columns and per-tick shapes, decals and billboards, for every content type (section 4.6). Then it covers the interface between the runtime's pipeline and a viewer (section 4), hosts that don't share a device (section 5), the GPU interpreter and the fixed stage kernels (section 6), consistency (section 7), scale to a billion points (section 8) and the security boundary (section 9). Where the owner's direction leaves a choice, it gives options with a recommendation (section 10). It lists decisions for the owner (section 11) and build items with the rescopes of CS-1325, CS-1327, CS-1328, CS-1854 and CS-1793's items 2 to 6 (section 12). **It settles none of the owner's decisions, and nothing here is built.**

**Read first:** "At a glance" (section 1), "The interface to a viewer" (section 4), "The interpreter" (section 6), the decisions (section 11) and "Not decided here" (section 15).

**What it read.** Main at `2e33b65607`, 2026-12-05, for the repository's code, design notes and items, and again at `eab7744e87` for the review's fixes (device ownership, the geometry slabs, panics in WebAssembly, the native test host). wgpu 31.0.1 was read in its source at tag v31.0.1 as well as on docs.rs, because docs.rs builds wgpu for a native target and leaves out the WebGPU backend's own calls. That includes CS-1781's C interface (`cesium-runtime/crates/c`) and CS-1825's math crate (`cesium-runtime/crates/math`), both on main. A claim about this repository is marked _checked_ (read on that commit, in the file named) or _unverified_. An owner's answer is cited by its item. Outside facts cite a source in section 14 by its number (S1, S2…), with its URL and the date it was read. "Can't tell" means neither a run nor a source settles it. Type sketches fix ideas; they aren't an API.

**Marks on each part.** _Decided_: the owner answered, and the item says which. _Design_: this note's proposal, cheap to change before anything is built on it. cesium-runtime is pre-release, so its job types, payloads, C exports and contracts are design calls, not one-way doors (the owner on CS-1648, 2026-12-05). _Open_: a decision for the owner, in section 11. _Can't tell_: no measurement or source settles it yet.

## 1. At a glance

```text
 cesium-runtime: the session (a worker in browsers)       cesium-runtime: the GPU executor               the viewer
 -------------------------------------------------         (on the thread that holds the device)          ----------
 styling languages -> front ends -> the tree (one IR)      ---------------------------------------        draws attribute columns
   -> program writer -> validator (1) ---program bytes---> validator (2) -> fixed kernels via wgpu         and shapes from the
 CPU forms of every stage (the reference; WebGL 2,             interpreter, compact, generate,             executor's buffers,
   and any host that won't share a device)                     aggregate, collide, emit                    through its own seams
        |                                                        ^ tick inputs        | outputs (buffers)
        +--- columns and shapes, one tick behind --------------> | (views, time,      v
                                                                 |  terrain, state)   on the shared device's one queue,
                                                                 +-- the viewer -----  before the viewer's own passes
```

| Choice | Recommendation | Status | Where |
| --- | --- | --- | --- |
| Front ends to one IR | The private tree (CS-1435, CS-1643) is the one IR; every front end writes it | Decided (CS-1850); the tree's role is CS-1458 A | 3.1 |
| Who runs the GPU side | The runtime, through wgpu, on a device it shares with the host; no shader source to any host | Decided (CS-1853's note, CS-1857) | 2 |
| Hosts that don't share a device | The runtime's CPU path, which is also the reference | Decided (CS-1857) | 5 |
| Where the executor runs in browsers | On the thread that holds the device (the engine's thread), as a second runtime module that parses no content | Open (decision 1) | 4.1, 11 |
| Who creates the browser's device | The host creates it, as 2.0 does today, and hands it in, through a small wgpu addition that wraps a host's `GPUDevice` and `GPUBuffer` (a patched pin until upstream takes it). wgpu 31.0.1 can't wrap them (S5) | Open (decision 2) | 4.1, 10.1 |
| Who owns the buffers the executor reads and writes | The executor allocates its outputs and scratch inside a byte grant from the host's budget, and the host draws from the outputs with no copy. The element columns a stage reads are a second GPU copy, made on the GPU from the viewer's own geometry slabs | Design (a call) | 4.4, 10.2 |
| Submission | One submission per tick on the device's one queue, before the viewer's own passes; collision reads the previous tick's depth pyramid | Design (a call) | 4.3, 10.3 |
| The GPU interpreter | Fixed WGSL kernels in the runtime, in three size classes, that run the compiled program as data | Design | 6 |
| The program format | Private to the runtime: both ends are the runtime's own code at one release | Design (a call; the status quo) | 3.2, 13 |
| Generated kernels | Only as CS-1854's comparison arm; the runtime runs none. Running them would reopen "No shader is ever made from a style" | Open, only if a measurement shows a gap (decision 3) | 6.6, 11 |
| A panic in the browser's executor | It traps the executor's instance: every GPU-styled output moves to the CPU path, the trap is reported, and a new instance recovers | Design (a call) | 4.8 |
| The native test host (Node on Dawn, CS-1876) | The CPU path, unless the WebAssembly executor runs over Dawn's `navigator.gpu` in Node: a spike (build item 8) | Can't tell | 4.2, 7 |
| A billion points | A billion-point dataset streamed by selection; per-tick work bounded by what is drawn; load-rate work amortized over arrival | Design (a call) | 8 |
| Fragment-rate styling | One stage function in each viewer, a ramp over an interpolated scalar; isolines become generated shapes | Design (a call) | 4.6, 10.4 |

## 2. What the owner set, and what it changes

_Decided._ Everything below works inside these answers.

- **The styling pipeline** (CS-1850, recorded as "A, reframed"). In the owner's words: "a styling language (3d tiles styling language 1.1, mapbox expressions, maplibre, .lyrx, our own extended 3d tiles styling language, etc.) go into a frontend in the runtime, those are compiled to an AST or IR, and then that's fed into stages of a runtime pipeline that takes input from the viewer for things like camera distances, terrain gradients, scene time, etc. what comes out of that pipeline is then per-frame shapes for the engine to draw, either as decals on terrain, or as billboards (with configurable orientations)". Styles attached to content are untrusted and declarative only. Custom shaders "must come from trusted sources decided by the host itself". The answer also says that A and D's amendment of CS-1458 A and CS-1539 A "stands as stated".
- **Collision is a stage** (CS-1851), defined once by the runtime with its meaning, data layouts, CPU form and reference vectors. No viewer writes per-stage code. Every executor reproduces the runtime's vectors within a stated tolerance.
- **Where 2.0's GPU side lives** (CS-1852) was folded into this design, starting from TypeScript in `@cesium/core`.
- **Runtime drives GPU** (CS-1853's note, 2026-12-05): "The runtime owns the GPU side as fixed, trusted code: a GPU interpreter that runs the compiled style program as data, and fixed kernels for stages such as collision and aggregation. No shader is ever made from a style." The runtime drives the GPU itself, through wgpu, over a device the host shares. The viewer draws from the output buffers, with no copies.
- **Only via wgpu** (CS-1857): the runtime's fixed kernels run only when the runtime runs them itself, on a device the host shares. It never hands shader source to a host. A host that won't share its device uses the CPU path.
- **The CPU path** is the reference and the fallback, for WebGL 2 and small loads. "At a billion points, the GPU path is the real one" (CS-1853's note).
- **The tile pipeline's session** (CS-1649's design; its decision 10.1 answered A in CS-1833, and 10.2, the engine's byte-budget arbiter, answered A in CS-1834): a stateful session in a dedicated worker in browsers, called in place by native hosts. Decoded tiles are glTF-shaped buffers with a float64 origin per tile (CS-1787). Every time-bound value is evaluated at the scene time in the runtime's side channel (CS-1788). Readers use reviewed crates and run sandboxed (CS-1792).

**What this changes in earlier designs:**

- **CS-1852 is answered by CS-1857, not by this note.** No viewer runs the runtime's kernels, so 2.0 has no executor of its own. What lives in `@cesium/core` is a TypeScript binding: it hands over the device, relays programs, passes tick inputs, uploads into the executor's buffers and draws from them (section 4.9). The done-when's "one generic GPU executor per viewer" becomes one executor, the runtime's, shared by every viewer that shares a device.
- **CS-1793's hooks** (its section 5) are dropped: no viewer registers a kernel generator or interpreter. Its option D's interpreter moves into the runtime. Its collision design (a fixed kernel per viewer, section 6 there) becomes one fixed kernel in the runtime.
- **styling-runtime.md, section 3:** "The runtime has no GPU context. It never reads a GPU buffer back to the CPU." That no longer holds. The executor holds the shared device's objects. It reads back counters only, asynchronously, and never waits on them (section 4.8).
- **wgsl-input.md, section 3.2:** the runtime no longer hands 2.0 a style stage's WGSL. CS-1643's WGSL writer stays only as CS-1854's comparison arm (section 6.6), then is retired.

## 3. The pipeline, end to end

### 3.1 Front ends and the one IR

- **The front ends** are cesium-runtime crates: `front-3d-tiles-style` (3D Tiles styling 1.1), `front-maplibre` (Mapbox and MapLibre expressions), `front-mvt` (MVT styles), `front-shapefile` (shapefile layers), and later `.lyrx` and our extended language (CS-1672). The four crates exist and are empty (_checked_, `cesium-runtime/README.md`). Each one parses untrusted text in the session's worker, bounds it by construction (CS-55's limits, units refused by name, CS-1139), and writes the tree.
- **The one IR is the private tree** (`crates/style-tree`, _checked_): 65 op variants in `src/ops.rs`, a column evaluator in binary64 (`src/eval.rs`), and a WGSL writer (`src/wgsl.rs` and `src/write.rs`). The tree stays private (CS-1458 A, CS-1539 A). Nothing outside the runtime reads it.
- **One compile per style and content schema,** in the session, as CS-1793's section 5.2 has it: the style's text and language, the content's `FeatureSchema`, and the viewer inputs it may read (CS-1206's declarations) go in. A compiled style comes out with its stage graph, and one program per GPU-rate output group (section 3.2).

### 3.2 Programs: what the executor runs

A program is the tree lowered to the interpreter's fixed-width instructions (section 6.2): straight-line code, single assignment, in dependency order, with literal slots, input bindings and output slots. The session writes it and validates it (check 1). The executor validates it again on receipt (check 2) and runs it.

- **Both ends are the runtime's own code at one release.** In a browser, a program crosses from the session's worker to the executor's module through the engine, which relays the bytes and doesn't read them. Natively, it never leaves the library. So the program format stays private, pinned per runtime release, with no published op vocabulary and nothing for an outside party to re-certify. _Design (a call, section 13)._ Private is the status quo: the tree "has no serialized form, no version, no published schema" (_checked_, `cesium-runtime/README.md`), and under the pre-release rule (CS-1648) a runtime contract is ours to set. The owner's answer on CS-1850 says the amendment of CS-1458 A "stands", which allows a public vocabulary; this design doesn't need one. Publishing a vocabulary would be a public commitment, and would go to the owner if it is ever wanted.
- **What a program can't hold:** strings, aggregation across features, generators, and loops whose count depends on data. These are stages, not ops (section 3.3). Constant-bounded loops from the tree (CS-1325) are unrolled by the program writer (build item 2, which needs CS-1325) up to the size class's op limit, or the output goes to the CPU path.

### 3.3 The stages

Each stage is defined once in the runtime: its meaning, its data layouts, its CPU form (the reference, in binary64 where it computes), its reference vectors, and one fixed GPU kernel. The set is closed: content names stages and sets their parameters as data, and can't add a stage. _Design._

| Stage | What it does | Reads | Writes | GPU kernel's bounds |
| --- | --- | --- | --- | --- |
| `evaluate` | Runs a program over a set's elements (features, points, vertices, items) | Element columns, per-feature state, tick inputs | Attribute columns (section 4.6) | `MAX_OPS` per element per size class; elements per dispatch ≤ `MAX_DISPATCH_WORK` / ops |
| `generate` | Makes items from elements: symbols at points, items along a line, cluster and label anchors | Elements, a generator's parameters | Billboard and decal records, a count, `dropped` | Items per element ≤ a constant; output capacity declared |
| `aggregate` | Bins elements into screen or ground cells per view, then emits one shape per occupied cell (clusters, density) | Elements, views | Cell counts, then shapes | Cells per view ≤ a constant; atomics into fixed grids |
| `collide` | Label and billboard collision with priority, padding, overlap modes and fading (CS-1328 specifies it) | Candidates (CS-1326), views, the depth pyramid, last tick's fade state | Per label: shown, opacity, chosen candidate; fade state | Candidates per label, labels per cell and cells per label ≤ constants |
| `emit` | Writes the drawable shape records: orientation, size in its unit, color, opacity | Program outputs, generated items, collision results, terrain samples | Billboard and decal records | One record per input item |

Text shaping and candidate positions stay CPU jobs (CS-1326, CS-1137): they change with the text and the geometry, not with the camera.

### 3.4 Rates and cadences

Two axes, as styling-runtime.md (section 4.3) keeps them: an output's **rate** (where it varies: uniform, feature, vertex, item) and an input's **cadence** (when it changes: load, a write, a camera move, a tick). A stage re-runs only when an input it reads changes:

- **Load cadence:** a program that reads only the content's properties runs once per set, on arrival. This is most styles (_unverified_: no survey of real styles was made).
- **Write cadence:** it re-runs over the features a state write names (CS-1108).
- **Camera-move and tick cadence:** it runs per tick over the elements of sets drawn this tick. This is where the GPU path earns its place (section 8).

Uniform-rate values are computed once on the CPU, in binary64, and passed as uniforms.

## 4. The interface to a viewer

### 4.1 Device sharing in the browser

**The executor must run on the thread that holds the device.** WebGPU objects can't be moved to a worker: "No WebGPU object can be transferred at the moment" (S1b). The explainer says "WebGPU does not yet allow multithreaded use of a single GPUDevice" (S1a). The proposal for multi-worker use has been open since 2019 (S1c). The session lives in a worker (CS-1649, 10.1 A), so the GPU executor can't live there.

**So the executor is a second runtime module on the engine's thread** (the page's main thread, or the engine's own worker in worker mode). It is built from the same workspace as the session's module, as a separate WebAssembly build that links wgpu, so the session's module doesn't carry wgpu. _Design._ What it holds: the fixed kernels, the program validator (check 2), the buffers and the per-tick scheduling. What it never does: parse content. Programs arrive already validated by the session and are validated again. Decoded tiles arrive as fixed-layout buffers from decode jobs. Parsing untrusted input stays in the session's worker, with CS-1792's reviewed readers and bounds. A dedicated worker isolates execution (its own thread and heap, no DOM), not origin: it runs with the page's origin, so it isn't a security sandbox by itself. Running runtime code on the engine's thread is still a change to the trust boundary, so it is decision 1.

**Who creates the device: what 2.0 needs.** Today 2.0 creates its own device, and it needs the `GPUAdapter` as well as the device (_checked_, `packages/core/src/gpu/GpuDevice.ts`, `requestDevice` and `adapterInfo`):

- `adapter.features`, intersected with the device persona's features, to choose `requiredFeatures`;
- `adapter.limits`, for `requiredLimitsFor(tier, adapter.limits)` ("capacities at the adapter's values");
- `adapter.info`'s `vendor`, `architecture` and `isFallbackAdapter`, which glare's tiers and the profile's facts go by;
- a fresh `navigator.gpu.requestAdapter` on recovery from a lost device (`recoverFromLoss`), since an adapter makes one device (S4).

**What wgpu 31.0.1 can do** (released 2026-12-04, S5), read in its source at tag v31.0.1:

- On its WebGPU backend, wgpu can't wrap a `GPUDevice` or a `GPUBuffer` the host made. The backend's device wrapper keeps the JavaScript device in a crate-private field, and `Device`'s only constructors are `from_core` and `from_custom` (S5). `Device::as_webgpu()` goes the other way, from a wgpu device to the JavaScript one, with matching accessors on `Queue`, `Buffer` and `Texture`. `Device::create_texture_from_webgpu_handle` wraps a host's texture, and there is nothing like it for a device or a buffer. `from_custom` means implementing wgpu's whole device interface.
- wgpu's `Adapter` has no `as_webgpu` (S5; docs.rs lists its 16 items, read 2026-12-05). A host that lets wgpu create the device never sees the `GPUAdapter`. wgpu's own `Adapter::get_info` on the WebGPU backend fills the name from the adapter's description, the fallback flag and the subgroup sizes, and sets the vendor to 0 with no architecture (S5). So glare's vendor and architecture tiers can't be read through wgpu.
- wgpu requests only the features and limits it models: `request_device` on the WebGPU backend refuses features outside its web allowlist (`Features::ALLOWED_ON_WEB_BACKEND`), and limits pass through wgpu's own `Limits` (S5). A feature 2.0 wants and wgpu doesn't map can't be requested.
- wgpu finds the GPU itself, through `navigator.gpu` on a page (`globalThis.Window`) or in a worker (`globalThis.WorkerGlobalScope`), and nowhere else (S5).

**Startup.** If the executor creates the device, every 2.0 page loads and instantiates the executor's module, with wgpu linked, before it has any device, even a page with no styles. The module's size is _can't tell_ (section 13).

**So who creates the device is decision 2** (section 11), with the options in section 10.1. It moves the ownership of 2.0's GPU device, its startup and its recovery, and the owner's "Runtime drives GPU" note says "a device the host hands it". Recommended there: the host keeps creating the device and hands it in, through a small wgpu addition, proposed upstream and carried as a patched pin until upstream takes it.

**What the executor needs from any device:** its own minimum limits (section 6.3). It refuses, by name, a device that can't meet them, and the host then takes the CPU path.

### 4.2 Device sharing natively

- **A host on wgpu** (the fallback Rust viewer of CS-1778, part 3) shares a `wgpu::Device` and `wgpu::Queue` through a Rust API. One wgpu instance tracks both sides' resources, so wgpu places every barrier.
- **A host on raw Vulkan, Metal or D3D12** hands in its handles, and the executor wraps them through wgpu-hal. All of these calls exist in wgpu 31.0.1, and all are `unsafe` (S6): Vulkan's `Adapter::device_from_raw` (an `ash::Device`, a queue family and an index), Metal's `Device::device_from_raw` and `Queue::queue_from_raw`, D3D12's `Adapter::device_from_raw` (an `ID3D12Device` and an `ID3D12CommandQueue`, which wgpu-hal takes ownership of), then `Adapter::create_device_from_hal`. The host owns the device's lifetime. wgpu can't see the host's own use of the queue, so the C interface states the barrier contract (section 4.3).
- **2.0's native host is decided:** "Node on Dawn for tests first" (CS-1876, answered 2026-12-05), so engine tests and the Lab's parity suites run on a real GPU in Node, with Electron for desktop apps. CS-1877 builds the engine's seams for it, with the GPU handed in by the host. A native Rust executor shares no object with Dawn at the WebGPU level: Dawn and wgpu-native are separate implementations of `webgpu.h`, and wgpu-native "does not yet implement the stable version of this header" (S9). So, as designed, **2.0's tests in Node get only the CPU path, and neither the engine's tests nor Lab in Node exercise the GPU executor.**
- **One path is unexamined:** the browser's executor, the WebAssembly module with wgpu on its WebGPU backend, running in Node over the JavaScript objects Dawn's package exposes (the `navigator.gpu` CS-1782 handed to 2.0). wgpu looks for the GPU only through `globalThis.Window` or `globalThis.WorkerGlobalScope` (S5), so Node would need shims for those globals. wgpu also tells WebGPU's error kinds apart by their JavaScript classes, and panics on one it doesn't recognize (S5), so Dawn's error objects would have to match. Whether this works: _can't tell_ without a run. Build item 8 is the spike. Under decision 2's option A, the same wgpu addition would wrap Dawn's device, handed in as CS-1877 hands the engine its GPU.
- **Electron** is Chromium, so the browser's executor runs there as on a page.

### 4.3 Queues, submission order and synchronization

- **One queue.** A WebGPU device has one queue (`device.queue`), with no call to create another (S3). Work on it follows one device timeline, and `submit()` "schedules the execution of the command buffers by the GPU on this queue" (S3). Inside a dispatch, shader invocations run in no guaranteed order (S3), so no kernel depends on order between invocations.
- **When the executor submits.** The host calls the executor once per tick, after the apply phase (uploads and registrations) and before its own cull. The executor writes its uniforms, encodes its passes and submits one command buffer. The host's later submissions see the executor's writes because they come after it on the queue. 2.0's per-tick hook runs at the same point today: `World.addFrameCompute` runs "after table uploads and before culling" (_checked_, `scene/World.ts`). So GPU-path outputs reflect the current tick's camera, with no lag. _Design._
- **Collision's depth pyramid is the previous tick's.** The current tick's pyramid exists only after the viewer's opaque pass, and a second submission point would split the viewer's tick. Fading hides most of a tick of occlusion lag, and the first test that shows a label wrongly hidden or shown moves this to option 10.3 (b). _Design._
- **Native hosts on raw APIs** must order and fence their own access: the executor's `tick` submits on the host's queue from the host's calling thread, and the host makes no other submission from another thread during that call (Vulkan queues need external synchronization). After it returns, the outputs are ready for reads in shaders behind the host's own barrier, which the C header states per backend. _Design._
- **Readbacks.** The executor copies its counters (`dropped`, work done) into a readback buffer and maps it asynchronously. A buffer being mapped can't be used in a submission (S4), so the readbacks are a ring of buffers: each tick copies into the next free one, and a tick that finds none free skips its copy and counts the skip. It reports the counters on the host's error channel (`Engine.errors` in 2.0) a tick or more later, and never waits on a map.

### 4.4 Buffers: ownership and lifetimes

**The executor allocates every buffer its kernels write: outputs and scratch.** The host draws from the outputs through the handles it gets back (`Buffer::as_webgpu()` in browsers, `Buffer::as_hal` natively, S5 and S6), with no copy. _Design._ The reason: wgpu can't wrap a buffer a browser host made (section 4.1), under either answer to decision 2, unless the wgpu addition also wraps buffers.

**What the kernels read is the hard part.** 2.0 doesn't keep a buffer per tile. It sub-allocates geometry in shared slabs, replaced when they grow, with one draw bind group per slab (_checked_: `render/world/worldMirror.ts`, `slabs` and `slabReplaced`; `render/world/tables.ts`, `createDrawBindGroup`). The first version of this note said the host draws from the executor's element buffer, "one GPU copy". That holds only if the executor allocates 2.0's slabs. The options, with their real copy counts:

| Option | Who owns 2.0's slabs | GPU copies of the columns a stage reads | Uploads from the CPU |
| --- | --- | --- | --- |
| (i) The executor allocates the slabs; 2.0 asks it for each slab and draws from it | The executor, inside the grant. 2.0's slab growth and replacement become calls to the executor | One | One |
| (ii) 2.0 keeps its slabs, and copies the columns a stage reads into the executor's set on the GPU (`copyBufferToBuffer`, on the shared queue, before the executor's tick) | 2.0, as today | Two, for the read columns only | One |
| (iii) As (ii), but 2.0 uploads the read columns twice from the CPU | 2.0 | Two, for the read columns only | Two |
| (iv) The wgpu addition also wraps a host `GPUBuffer` (decision 2's option A extended), and the executor reads 2.0's slabs in place | 2.0 | One | One |

Recommended: **(ii) now, (iv) if decision 2 takes option A and the addition covers buffers.** _Design (a call)._ (ii) keeps 2.0's geometry allocation where it is, and the second copy is only the columns a stage reads, not whole tiles: feature rows and property columns for most styles, positions (6 to 12 bytes a point) only for a style that reads camera distance per point. For a point cloud styled per point, that is up to 16 more bytes a point, against the 14 to 20 bytes in section 8. Natively, a host on wgpu shares buffers directly, and a host on a raw API can wrap its buffers with `create_buffer_from_hal` (S6), so (iv) holds there already.

- **Grants.** Every executor buffer counts against a byte grant from the host's budget. In 2.0 that is the engine's budget arbiter, the one ledger (CS-1649's design, 10.2). The executor reports bytes by class (element data, outputs, scratch) and refuses an allocation past its grant. A refused set falls back to the CPU path's results, and the fallback is reported once.
- **Element data** (the columns of a resident tile that a stage reads): under (ii), the host asks the executor for a set with its layout (the decoded tile's accessors, CS-1795) and copies those columns into it from its own slab on the GPU. A slab replaced by growth means the set's source moved, not its contents, so nothing is copied again. The set is released when the host evicts the tile. The executor destroys it after its last submission that reads it.
- **Outputs** (attribute columns, shape buffers, counts): the executor owns them. The host borrows them read-only from the end of one `tick` call to the start of the next. On one in-order queue a single buffer per output is enough, with no double buffering.
- **Textures the host owns** (the depth pyramid, terrain heights) come in through `create_texture_from_webgpu_handle` in browsers and `create_texture_from_hal` natively, borrowed per tick (S5, S6).
- **Small things stay inside the executor:** pipelines, bind groups, uniforms and scratch.

### 4.5 Per-tick inputs

CS-1206 (done) declares the viewer inputs in `packages/core/src/styling/viewerInputs.ts` (_checked_): the camera's position, direction, up, field of view, near plane and viewport size, the view's meters per pixel and scale denominator, scene time, and terrain height and gradient. Terrain on the GPU side is declared but `NOT_YET_SUPPLIED` ("Terrain on the GPU waits for a texture"). The executor needs three more, which this design adds as new entries there (build item 6): the view-projection relative to the view's render origin, the depth pyramid (`DepthPyramid`, _checked_ in `render/view/occlusionPass.ts`), and each set's origin relative to each view's render origin. Each input has a cadence:

| Input | In CS-1206's declarations | Cadence | On the GPU |
| --- | --- | --- | --- |
| Camera and view: viewport in pixels, meters per pixel, scale denominator | Yes | Camera move | Uniforms |
| View-projection relative to the view's render origin | New | Camera move | A uniform |
| The depth pyramid (last tick's) | New | Tick | A borrowed texture |
| Each set's origin relative to each view's render origin | New | Camera move | A float32 offset per set per view, subtracted on the CPU in binary64 (section 6.5) |
| Scene time (CS-1788) | Yes (`time.seconds`) | Tick | Seconds since the program's epoch, reduced in binary64 on the CPU to a float32 pair (high and low) |
| Terrain heights and gradients | Yes, CPU side only today | Terrain load | Sampled per anchor when terrain tiles change, as columns, either by a CPU job or by a sampling kernel over the host's borrowed height textures; the per-tick form is the stage catalog's section 4 (CS-1907) |
| Per-feature state (CS-1108) | Not a viewer input | Write | A column in the set, written by the host |
| The content's properties | Not a viewer input | Load | Columns in the set |

A style that reads an input the viewer doesn't supply is refused, naming the input and the content (styling-runtime.md, section 4.3).

### 4.6 Outputs, their layouts and versions

Two kinds, each a versioned payload format with additive minor versions and refusal by name (CS-1779's versioning). Build item 1 (CS-1907) fixed the layouts in the stage catalog, `cesium-runtime/crates/styling/README.md`, which is now their text; the sketch below is as the design proposed it.

- **Attribute columns,** one value per element, in a fixed format per output: `show` (one bit), `color` (`rgba8unorm`, linear-light with straight alpha, CS-1141), `opacity` (`unorm8`), `size` (`float16` with a unit tag: pixels, paper millimeters or ground meters, CS-1139), `offset` (three `float16`, meters), and a `ramp` scalar (`float32`, section 10.4). Meshes, point clouds, splats, vectors and B-rep faces read them by element index in their own draws. The viewer's cull turns `show` into its compacted lists, so the executor never writes draw arguments; in 2.0 those stay behind the draw-arguments seam (`render/drawArguments.ts`, `test/seams.test.ts`, _checked_).
- **Shapes,** records in a buffer with a count and a `dropped` counter:
  - A **billboard**: an anchor relative to its set's origin (three `float32`), its set and feature row, a size and unit, an orientation mode with its angles, a pivot, a color, an opacity, an image or glyph-run index, and collision's result. The orientation modes are `screen` (faces the camera, up is the screen's up), `upright` (faces the camera around the local vertical), `ground` (lies on the surface, oriented by a heading, with the normal from the terrain gradient) and `fixed` (heading, pitch and roll in the local reference frame).
  - A **decal**: a center relative to its set's origin, its set and feature row, half extents in meters, a heading, a fill color or pattern index, an opacity and an order. The viewer drapes it with its own surface projection (`docs/design/surface-projection.md`).
- **Every content type** gets the same two kinds. Lines and fills stay the vector path's records (`docs/design/vector-drawing.md`), styled through attribute columns.
- **Versions:** the attribute formats and each shape record carry a version kind in the C interface (`cr_version_of`, `cr_require`, _checked_ in `cesium-runtime/c/cesium_runtime.h`). A viewer built for 1.x of the billboard layout reads every 1.y. A new orientation mode or field is a minor version.

### 4.7 A lost device

- **Who sees it:** the device's creator watches `device.lost`. When a device is lost, "it and all objects created on it … become implicitly unusable", and after loss most calls "appear to succeed" (S4). Recovery means a new device, and may need a new adapter, since an adapter makes only one device (S4).
- **In browsers, it depends on decision 2.** 2.0's `GpuDevice` already recovers its own device (`recoverFromLoss`, with `lost` and `restored` events, _checked_, `gpu/GpuDevice.ts`). Under option A the host keeps that: on `restored` it hands the executor the new device, as at first. Under option B the executor made the device, so it reports the loss and creates a replacement on request, and 2.0's recovery asks the executor rather than `navigator.gpu`, without seeing the new adapter (section 4.1).
- **Natively, the host owns the device's lifetime.** The executor learns of a loss from wgpu (`Device::set_device_lost_callback`, S5) or from a backend error on its own submission, and returns a device-lost status from `cr_executor_tick`, after which it refuses every call but `cr_executor_release`. The host recovers its device as it always does, then releases the executor and attaches a new one with the new handles. If the host learns of the loss first, it does the same, and must not call `cr_executor_tick` on the lost device.
- **After a new device:** the executor rebuilds its pipelines (a fixed set, so the cost doesn't grow with styles), reallocates sets as the host re-uploads tiles, and re-runs every load-cadence program. The session in the worker still holds every compiled program, so nothing is compiled again.
- **Repeated loss:** a loss within a short window after the executor's own submission, twice, moves this host to the CPU path for the session's life, and the move is reported. A loss can't be pinned on one dispatch, so the rule is conservative. _Design._

### 4.8 Errors

- The executor brackets its submissions in its own error scopes, so a validation error in its work reaches the host's error channel as the executor's, not as an uncaptured error on the host's device. It pops them in order: wgpu panics on a mismatched `pop_error_scope` (S5).
- Every refusal is by name: a device below the minimum limits, a grant exhausted, a program refused by check 2, a layout version not supported.

**Panics.** "No panic crosses either interface" (CS-1781's rule) holds natively only. The C library is built with the `native` profile, which unwinds, so each export catches a panic and returns it as a status (_checked_, `crates/c/src/lib.rs` and `cesium-runtime/Cargo.toml`). The WebAssembly build uses the release profile, which is `panic = "abort"`: there a panic traps the instance. The profile's comment calls that "right in a browser's worker", and the executor would run on the engine's thread instead. So the browser's executor follows these rules. _Design (a call)._

- **No panicking error handler on a shared device.** wgpu-core's default handler for an uncaptured error panics (`wgpu error: …`, S5), so natively the executor installs its own handler (`Device::on_uncaptured_error`) that reports and never panics. On the WebGPU backend, wgpu installs no listener unless asked (_checked_ in its source, S5), so the browser's default applies. There the executor installs none either: `on_uncaptured_error` adds a listener to the shared `GPUDevice` (S5), which would receive the host's own errors too, and wgpu's conversion of a JavaScript error panics on a kind it doesn't recognize (S5). The executor's own errors come back through its error scopes.
- **wgpu's misuse panics stay out of reach.** wgpu panics on calls a device's features don't allow, on a mismatched error scope and on unsupported formats (S5). The executor only makes calls its own minimum limits and fixed kernels need, and its tests run every call path on the WebGPU backend in Lab.
- **A trap means the executor is lost.** The engine catches the trap where it calls the executor. Every GPU-styled output moves to the CPU path's columns and shapes (one tick behind) until recovery, and the trap is reported once on `Engine.errors`, with the panic's message when there is one. The host stops drawing from the executor's output buffers, and destroys the executor's buffers it holds handles to, since the dead instance can't.
- **Recovery is a new instance:** the engine instantiates the module again, attaches the same device, and re-creates sets as after a lost device (section 4.7). The session still holds every compiled program. A second trap in one session keeps that host on the CPU path for the session's life, reported. Whether WebAssembly could unwind instead (its exception handling, on the runtime's toolchain): _unverified_, and the design doesn't rely on it.

### 4.9 Sketches

```ts
// 2.0's side, in @cesium/core, to fix ideas: not an API.
// Written for decision 2's option A (the host hands its device in).
interface StylingExecutor {
  /** Takes the host's device (section 4.1). Refuses, by name, one below the executor's minimum limits. */
  attach(device: GPUDevice): Refusal | undefined;
  /** A set for a resident tile's read columns: the engine copies them in from its slab on the GPU (section 4.4). */
  createSet(layout: SetLayout, grantClass: "elements"): { id: SetId; buffer: GPUBuffer } | Refusal;
  releaseSet(id: SetId): void;
  /** Programs as the session wrote them: bytes the engine relays and never reads. */
  loadPrograms(bytes: ArrayBuffer): ProgramIds | Refusal;
  /** Once per tick, after uploads, before the engine's cull: one submission on the shared queue. */
  tick(inputs: TickInputs): TickOutputs; // borrowed GPUBuffers with their layouts and versions
}
// Under option B, `attach` instead takes { powerPreference, limits, features } and returns
// the device it made with the adapter facts wgpu exposes, and a `lost()` promise replaces
// the host's own `device.lost`. A trap (section 4.8) surfaces as a thrown WebAssembly.RuntimeError
// from any call; the engine then drops this object and makes a new one.
```

```c
// The C interface's side, to fix ideas: not an API. It follows CS-1781's
// conventions: a cr_version first in a struct that grows, a cr_message* error
// on every call, versions by kind.
typedef struct cr_gpu_device_desc {
  cr_version version;
  uint32_t backend;            // CR_GPU_VULKAN, CR_GPU_METAL, CR_GPU_D3D12
  void* raw_device;            // VkDevice, id<MTLDevice>, ID3D12Device*
  void* raw_queue;             // VkQueue, id<MTLCommandQueue>, ID3D12CommandQueue*
  uint32_t queue_family;       // Vulkan only
  cr_limits limits;            // what the host enabled
} cr_gpu_device_desc;

cr_status cr_executor_attach(const cr_gpu_device_desc* desc, cr_executor** out, cr_message* error);
// Returns a device-lost status once the device is lost (section 4.7), and a panic
// status if a panic was caught; after either, only cr_executor_release is accepted,
// and the host attaches a new executor.
cr_status cr_executor_tick(cr_executor* executor, const cr_tick_inputs* inputs, cr_tick_outputs* out, cr_message* error);
void cr_executor_release(cr_executor* executor);
```

## 5. Hosts that don't share a device: the CPU path

- **Who takes it:** WebGL 2 (it has no compute shaders: the WebGL 2.0 Compute draft "should be considered obsolete", S8), CesiumJS 1.x (CS-1791, CS-1439), 2.0 in Node on Dawn unless build item 8's spike shows the browser's executor running there (section 4.2), any host that declines to share, any host whose executor trapped twice (section 4.8), and any set refused a grant.
- **Where it runs:** in the session's worker, as each stage's CPU form, on the tick inputs the engine posts. Its outputs are the same attribute columns and shape records, byte for byte in the same layouts, transferred to the engine's thread. The viewer uploads them (as data textures under WebGL 2) and draws them through the same path. They trail the camera by one tick (CS-1137 A, CS-1135 A).
- **It is the reference.** Each CPU form computes in binary64 where it computes, and the reference vectors come from it (section 7).
- **Its budget per tick.** Load-cadence work runs as jobs on the worker pool as sets arrive, in parallel. Per-tick work runs in the session's worker under a time budget per tick. What doesn't fit keeps its last values and runs next tick, nearest sets first, and the lag is reported. _Design._ At a billion points the CPU path amortizes load-cadence work over arrival and can't restyle the selected set every tick. How far it gets is _can't tell_ until CS-1854 measures it (section 8).

## 6. The GPU interpreter and the fixed stage kernels

### 6.1 Why a fixed interpreter

- **No shader is made from a style** (CS-1853's note; CS-1778). The kernels' text is fixed when the runtime is built. A new style, or an edit, is a buffer upload, with no new pipeline and no shader compile. Pipelines are built once per device.
- **No shader source goes to a host** (CS-1857). The executor passes its kernels to wgpu, which compiles them on the shared device. In a browser the WGSL text does reach the page's WebGPU implementation through `createShaderModule`, and any script on the page could observe that. The rule is about the interface: no host receives kernel source to run or adapt.
- **One kernel serves every style,** so a hostile style reaches no shader compiler (the case CS-1793's section 8 makes for its D).

### 6.2 The instruction set, as data

- **An instruction is two 32-bit words:** an opcode, a destination register, operand tags and a lane count in the first, and three 10-bit operands in the second, each a register or a literal slot. _Design._
- **The opcodes** are the tree's GPU-runnable ops (`ops.rs`: scalar and vector math, comparisons, logic, `select`, the missing value, conversions), plus `load` (a column of the set, by binding and element), `input` (a tick input by slot) and `store` (an output slot). There are no jumps, so every program is straight-line and ends after at most its op count.
- **Registers:** a fixed array of `vec4<f32>` per invocation, plus one 32-bit mask with a bit per register for the missing value (CS-1142).
- **Size classes:** three builds of the same kernel with different constants: S (32 ops, 8 registers), M (128 ops, 16 registers) and L (512 ops, 32 registers). A program runs in the smallest class that holds it. Larger programs go to the CPU path, refused by name. Fewer registers use less memory per invocation, which may let more invocations run at once (_can't tell_ until measured). The numbers are starting points for build item 2.
- **Columns:** each set's columns sit in one storage buffer with a column table (offset, stride, format, length). That keeps every stage within the storage-buffer budget per stage (section 6.3) and needs no arrays of bindings. Formats: `float32`, `uint32`, `sint32`, `float16` pairs, `unorm8x4`, and quantized `uint16` positions with a scale and an offset.

### 6.3 Bounds

These are AGENTS.md's GPU safety rules, applied to every kernel the runtime ships:

- **Constant loop bounds:** `for (var pc = 0u; pc < MAX_OPS; pc++) { if (pc >= n) { break; } … }`, with `n = min(program.ops, MAX_OPS)`. Every other kernel loop is bounded the same way: items per element, candidates per label, cells per label, the prefix sum's passes.
- **Clamped indices:** every register operand is `min(r, MAX_REGS - 1u)`, every literal `min(l, literalCount - 1u)`, every column read `min(i, length - 1u)`, and every output write is checked against its capacity, with what doesn't fit counted in `dropped` (CS-1138). The kernel is safe whatever the program says. Validation protects the meaning, not the device (section 6.4).
- **Work per dispatch:** elements per dispatch × ops ≤ `MAX_DISPATCH_WORK`. A large set takes several dispatches, and load-cadence work spreads across ticks. Build item 2 sets a provisional constant, chosen low and stated as provisional, since the kernel doesn't exist yet. The measured one comes from build item 9 (CS-1854's executor arm), on the slowest device it runs, with a target of a few milliseconds per dispatch, far below the watchdog: Windows' Timeout Detection and Recovery fires after 2 seconds by default (S7). A dispatch that trips it resets the GPU for every app on the machine.
- **Uniform control flow:** one program per dispatch, so every invocation takes the same `switch` branch.
- **Device limits:** the executor needs no optional feature. Its layouts fit the WebGPU defaults: 8 storage buffers per stage, 128 MiB per storage binding, 256 MiB per buffer, 256 invocations per workgroup and 65,535 workgroups per dimension (S2). The storage-buffer count is what broke the point cull on Apple's adapter before (`docs/design/gpu-limits-and-capacities.md`, _checked_).
- **Checked like engine shaders:** naga validates every kernel in the runtime's tests (the `shader` crate already links naga, _checked_). A scan, ported from `test/boundedLoops.test.ts`, fails on any loop without a constant bound. Each kernel's Metal output is read with `scripts/dumpMsl.mjs` before its first browser run.

### 6.4 Validating a program before it runs

1. **The session (check 1), at compile:** the version, counts within the size class, every operand naming a register already written or a literal below the count, opcodes in the set, lane counts consistent, bindings below the set's column count, outputs matching the declared ones, and the estimated work.
2. **The executor (check 2), on receipt,** before upload: the same rules. Both checks are the same crate, so they aren't independent (CS-1793 noted the same about its hooks). Here that matters less, because GPU safety doesn't rest on validation: the kernel's clamps and bounds hold for any bytes. A program that passes both checks wrongly gives wrong colors, not a hung device or an out-of-bounds read.
3. **Fuzzing:** CS-1452's fuzzing grows to random and hostile programs. In Lab (under the `gpu` lock), the same programs run through the GPU kernel and the CPU interpreter. Pass means no device loss, and results that agree within tolerance or are refused by both.

### 6.5 Precision

- **The GPU computes in float32; the CPU path's binary64 is the reference** (core-ir.md's decision 3, via styling-runtime.md, section 8). The tolerance is per op family, carried from the tree's readback tolerances (`crates/style-tree/readback`, written by `src/readback.rs`, _checked_).
- **Large values are reduced on the CPU in binary64** before they reach the GPU: each set's origin relative to each view's render origin, and scene time relative to the program's epoch as a high and low float32 pair. A program that needs more than float32 for a difference gets a double-float32 op where the tree's forms allow it (`style-tree/src/forms.rs`).
- **Precision and accuracy stay apart.** The GPU agreeing with the CPU within tolerance is neither precision nor accuracy of the style's result. The reference vectors check agreement only.

### 6.6 Against generated kernels

The owner asked for the interpreter to be "measured against generated kernels in CS-1854". So CS-1854 keeps a generated-kernel arm: CS-1643's writer, run in Lab as a measurement only. CS-1854 is running now with its CPU and generated-kernel arms; its interpreter, executor and GPU collision arms will be reported not built, and move to build item 9, which needs the interpreter (item 5) and CS-1327 (section 12). An interpreter costs more per op than compiled code: a fetch, a decode and a branch, and registers in memory. How much at scale: _can't tell_ until item 9 runs. If the gap matters, the steps go in this order:

1. Tune the interpreter: size classes, fusing common op pairs into one opcode, and packing columns. These are all fixed kernels built with the runtime.
2. Only then would generated kernels come back, run by the runtime itself through wgpu and never handed to a host. That is decision 3, asked only with a run in hand. It reopens two of the owner's answers: "No shader is ever made from a style" (CS-1853's note, "Runtime drives GPU") and the reason behind CS-1778, "bringing content sourced shaders into automatically is too much of a security risk to the engines". It doesn't conflict with CS-1857, which is about who runs kernels: the runtime would run them itself and hand none to a host.

## 7. Consistency

- **Every stage's CPU form writes reference vectors:** inputs (elements, tick inputs, parameters) and expected outputs. They are exact for CPU forms and come with a stated tolerance for the GPU kernel.
- **The GPU executor's conformance test** runs every vector through the kernels on a device in Lab, under the `gpu` lock. The runtime's own Rust tests run the same checks through wgpu on a native backend where the machine has a GPU: the Mac and the NVIDIA laptop. **CI has none.** Its runners are `ubuntu-24.04` with no GPU adapter named (_checked_, `.github/workflows/ci.yml`), so in CI the executor's tests can run only the CPU path, the reference vectors against it, naga validation and the bounded-loop scan, and skip the GPU checks, saying so. A software adapter there would be a later choice, not made here. 2.0's tests in Node on Dawn (CS-1876) cover the GPU executor only if build item 8's spike works.
- **Ties are stated:** collision's float32 boxes can differ from binary64 at an edge, so the vectors keep cases away from exact ties, and each tie case says which label wins (CS-1793, section 6).
- **One executor means one implementation to keep in agreement,** not one per viewer (CS-1851's aim). A viewer on the CPU path and one on the GPU path differ only by the stated tolerance and the CPU path's one tick of lag.

## 8. Scale: a billion points

**What the bar means here** (a call; the decision-rights check makes it the system's, section 13): **a billion-point dataset, streamed.** Selection keeps resident what the byte budget allows. Load-cadence styling runs once per point on arrival. Per-tick styling runs over what is drawn this tick. The arithmetic below is why. If the owner meant a billion resident and restyled every tick, that bar needs a device with tens of gigabytes of GPU memory, and this note can't say which devices that is.

- **Memory:** a point needs at least a position (12 bytes as three `float32`, or 6 as quantized `uint16`) and a feature row or attribute (4 bytes). A styled color adds 4 bytes. That is 14 to 20 bytes a point, so 14 to 20 GB for a billion resident. A device's GPU memory is per device: _can't tell_ for the Mac and the NVIDIA laptop until measured. The engine's budget keeps the resident set inside it.
- **The screen bounds per-tick work.** A 3840 × 2160 view has about 8.3 million pixels. Screen-space-error selection keeps the drawn points to a small multiple of that. Per-tick restyling of 30 million points that read 16 bytes and write 4 is 600 MB of traffic a tick. The time that takes: _can't tell_ until measured.
- **Limits shape the paging:** a 256 MiB buffer holds about 16.7 million 16-byte points, a 128 MiB binding about 8.4 million, and a dispatch reaches 65,535 × 256 ≈ 16.7 million invocations per dimension (S2). So the executor works per set (tile) and per page within a set, never over one giant buffer.
- **Streaming:** the session's selection and request order decide what arrives (CS-1649). The executor runs load-cadence programs on arrival, by the session's priority, within `MAX_DISPATCH_WORK` per dispatch and a dispatch budget per tick.
- **Culling:** the viewer's cull (frustum, distance, screen size) runs over selected sets and reads `show`. Sets that aren't drawn this tick run no per-tick programs.

**What is measured to show it.** Build item 9 (CS-1854's later arms, section 12), on a synthetic point cloud generated in Lab at run time (no data in the repository):

- The executor's GPU time per tick, from timestamp queries.
- The longest single dispatch, against the per-dispatch target.
- Load-cadence throughput in points styled per second on arrival.
- Resident bytes by class.
- Tick time and frame pacing.
- The CPU path's time per tick and its lag.
- The interpreter against the generated-kernel arm.

It runs on the Mac (Apple M-series) and the NVIDIA laptop the handbook's measurements use, at 1 million features (CS-1854's scene) and then scaled toward a billion points. **No run exists yet,** so every cost here is _can't tell_ (section 13).

## 9. The security boundary

| What | Trust | How it is bounded |
| --- | --- | --- |
| Style text attached to content | Untrusted, declarative only (CS-1850, CS-1671 A) | Parsed in the session's worker by front ends bounded by construction. Compiled to a program checked twice. Run by kernels that are safe for any program |
| Content data (columns, counts, indices) | Untrusted | Decoded in the worker (CS-1792). Every index clamped in every kernel. Outputs bounded by declared capacities, with `dropped` counted |
| Programs crossing to the executor | Derived from untrusted text | Check 2 on receipt. Safety rests on the kernels' clamps and bounds, not on validation |
| The runtime's kernels | Trusted: the runtime's own code | A closed set, in the runtime's repository. naga-validated, scanned for bounded loops, conformance-tested, fuzzed on a GPU in Lab, Metal output read before the first browser run. Shipped inside the pinned runtime release (exact pins until 1.0, CS-1779) |
| wgpu and its crates | Third-party | Reviewed for security before they're taken (CS-1792; build item 3), then pinned to one exact version, as naga was `=30.0.2` until CS-1909. Reviewed since in `cesium-runtime/reviews/wgpu-31.md` (CS-1909): wgpu `=31.0.1`, with naga aligned at `=31.0.1` |
| The host's own custom shaders | Trusted by the host's decision (CS-1850) | The host's code in its own draws, after the style stage (CS-1132). The runtime never takes, runs or forwards custom shader code |
| Sharing the device | The host's choice | A host may decline, or pin itself to the CPU path |

The executor's place on the engine's thread is the one new crossing. It holds no parser, and its inputs are fixed layouts and twice-checked programs. A panic there traps only the executor's instance, and the engine falls back to the CPU path (section 4.8). Decision 1 asks the owner to accept it. Under decision 2's option A, a patched wgpu is a further third-party change, reviewed with build item 10.

## 10. Options where the direction leaves a choice

### 10.1 Who creates the browser's device

This is decision 2 (section 11). Every option keeps CS-1857's rule: the runtime runs its own kernels, through wgpu, on a device the host shares, and hands no shader source to a host.

- **(A) The host creates the device, as 2.0 does today, and hands it in** (recommended). wgpu 31.0.1 can't wrap a host's `GPUDevice` (section 4.1, S5), so this needs a wgpu addition: a constructor of a wgpu `Device` and `Queue` from a host's `GPUDevice`, and of a `Buffer` from a host's `GPUBuffer`, as `create_texture_from_webgpu_handle` already does for textures. The backend's device wrapper is a handful of fields (the JavaScript device and queue, an identifier, an error-scope count, a listener slot and cached properties, _checked_ in wgpu's `backend/webgpu.rs` at v31.0.1), so the addition looks small: _can't tell_ until written. It goes upstream as a proposal (the interop issue, 4067, is open, S5), and until upstream takes it, the runtime carries a patched pin, which needs its own security review (build item 10).
  - **Keeps:** 2.0's adapter facts (features, limits, vendor and architecture for glare's tiers, the persona's emulation), its `checkLayouts` and its recovery, unchanged. The owner's words, "a device the host hands it".
  - **Startup:** the executor's module loads only when a style first needs the GPU path, so a page with no styles never loads wgpu.
  - **Slabs:** with buffers wrapped too, the executor reads 2.0's slabs in place (section 4.4, (iv)): one GPU copy.
  - **Costs:** a patched dependency until upstream decides, and the risk that upstream refuses it and the patch is carried for good. The same addition would let Dawn's device in Node be handed in (section 4.2).
- **(B) The executor creates the device through wgpu, and the host takes it with `Device::as_webgpu()`.** It works on wgpu 31.0.1 as released, with no patch. Its costs, from section 4.1:
  - 2.0 never sees the `GPUAdapter`: wgpu's `Adapter` has no `as_webgpu`. wgpu's adapter facts on the WebGPU backend carry no vendor or architecture, so glare's tiers lose their input, and the profile's facts lose the adapter.
  - 2.0 can request only the features wgpu allows on the web and the limits wgpu models. Personas still work as a filter over those.
  - 2.0's recovery from a lost device moves behind the executor (section 4.7).
  - Every page loads the executor's module, with wgpu, before it has a device.
  - A two-step attach (the executor returns wgpu's adapter facts, then 2.0 asks for the device) narrows the features and limits gap but not the vendor and architecture one. 2.0 could ask `navigator.gpu` for a second adapter for its facts alone; whether that names the same physical adapter as wgpu's: _can't tell_.
- **(C) A split.** 2.0 creates its own device at start, with no wgpu loaded. When the first GPU-rate style arrives, 2.0 moves to a device the executor makes (B), through its existing recovery path: every GPU resource is rebuilt from CPU-side sources, as after a lost device. Pages without styles pay nothing; styled pages pay one rebuild and then all of B's gaps.
- **(D) A custom wgpu backend** (`Device::from_custom`) forwarding to the host's device. This is a whole implementation of wgpu's device interface. Not recommended.

Natively the question doesn't arise: the host creates its device and hands in the handles (section 4.2).

### 10.2 Who owns the executor's buffers

- **Outputs and scratch: the executor allocates them, inside the host's grant** (recommended; section 4.4). The host draws from the outputs with no copy. The grant keeps the engine's budget the one ledger (CS-1834), which is what "GPU memory is the engine's, always" (CS-1649's design, section 6.4) protects.
- **The element columns a stage reads:** section 4.4's table. Recommended: (ii), a GPU-side copy of the read columns from 2.0's own slabs, now; (iv), reading the slabs in place, if decision 2 takes A with buffers wrapped. (i), the executor allocating 2.0's slabs, would move 2.0's geometry allocation into the runtime, and isn't recommended.

### 10.3 Where the executor submits in a tick

- **(a) Once, before the viewer's cull, with collision on last tick's depth pyramid** (recommended).
- **(b) Twice:** the evaluate, generate and aggregate stages before the cull, and collision after the opaque pass on this tick's pyramid. The viewer splits its tick's command buffers to allow it.

### 10.4 Fragment-rate styling

The executor can't run inside a viewer's draw, and a per-vertex color interpolated across a large triangle isn't the same as a ramp over the interpolated value.

- **(a) One stage function in each viewer: a ramp** (recommended). The executor writes a per-vertex scalar, the runtime supplies a ramp table, and the viewer samples it per fragment. Nearest filtering gives bands. Isolines become a generator's shapes. Dashes stay the vector path's own (vector-drawing.md, section 4.2). This narrows CS-1793's fixed menu (its item 6) to one function.
- **(b) No stage function:** interpolate per-vertex results only. Bands on large terrain triangles then blur.
- **(c) CS-1793's whole menu:** a ramp, bands, an isoline and a dash pattern, written in each viewer. That is more per-viewer code to keep in agreement, against CS-1851's aim.

## 11. Decisions for the owner

Each was checked on 2026-12-05 with `hitld rights who` (decider: owner) and `hitld precedent match` (no candidates). **The note settles none of them.** The first version of this note also asked whether the compiled program stays private; that is now a call (section 13), since private is the status quo and a pre-release runtime contract (CS-1648).

1. **In browsers, does the runtime's GPU executor run on the engine's thread, outside the session's worker?** WebGPU devices can't move to a worker (S1), so the executor must run where the device is. A dedicated worker isolates execution, not origin, so the worker isn't a security sandbox by itself (section 4.1); what moves is runtime code onto the thread that holds the engine's state. Options:
   - **A.** A second runtime module on the engine's thread that holds no parser and reads only twice-checked programs and fixed-layout buffers, falling back to the CPU path if it traps (recommended).
   - **B.** The whole session on the engine's thread (CS-1649's 10.1 C). This undoes CS-1833's answer (10.1 A).
   - **C.** No GPU executor in browsers: the CPU path only. This is against "at a billion points, the GPU path is the real one".

   Basis: security, a trust boundary.
2. **In browsers, who creates the GPU device the executor shares: the host, handing it in, or the executor, handing it to the host?** It moves the ownership of 2.0's device, its startup and its recovery (section 4.1). Options, with their costs in section 10.1:
   - **A.** The host creates it and hands it in, through a small wgpu addition proposed upstream and carried as a patched pin until then (recommended).
   - **B.** The executor creates it through wgpu, on wgpu as released, and 2.0 gives up its adapter facts and its own recovery, and loads wgpu on every page.
   - **C.** A split: 2.0's own device until the first GPU-rate style, then B's device through 2.0's recovery path.

   Basis: blast radius (architecture direction across 2.0 and the runtime), with a security part in A's patched dependency. `hitld rights who`: owner; `hitld precedent match`: no candidates.
3. **Contingent, to be asked only if build item 9 measures a gap the interpreter's tuning can't close: may the runtime generate a kernel from a style and run it itself, through wgpu, never handing it to a host?** This reopens "No shader is ever made from a style" (the owner's "Runtime drives GPU" note) and the security reason behind CS-1778 ("bringing content sourced shaders into automatically is too much of a security risk to the engines"). It doesn't conflict with CS-1857, which is about who runs kernels. Options:
   - **No:** interpreter only (recommended until a run says otherwise).
   - **Yes,** for programs over a size the run names, generated by the runtime's own writer from twice-checked programs, never from content's text.

   Basis: rule change.

## 12. Build items

For the main session to file. Contingent ones stay `proposed` until their decision is answered. All are kind `work`, in project CS-1648.

| # | Title | Needs | Rescopes |
| --- | --- | --- | --- |
| 1 | The stage catalog: each stage's meaning, data layouts, CPU form and reference vectors (`evaluate`, `generate`, `aggregate`, `emit`; `collide` is CS-1328's), the attribute formats and the billboard and decal records with their version kinds, the per-tick terrain input's form, and the ramp table | CS-1853 | CS-1793's item 6, narrowed to the ramp (10.4) |
| 2 | The program format and its validator: the tree lowered to fixed-width instructions in three size classes, private to the runtime, with limits (ops, registers, literals, bindings, and a provisional `MAX_DISPATCH_WORK`, set low and marked provisional until item 9 measures it), constant-bounded loops unrolled, checks 1 and 2, and fuzzing in CS-1452 | CS-1853, CS-1325 | CS-1793's item 2; takes CS-1325's plan-format clause |
| 3 | A security review of wgpu 31 and its crates before they're taken (CS-1792): licenses, maintenance, advisories, the `unsafe` interop used, and the WebGPU and native backends. It pins one exact version, and aligns naga with it (the shader crate pins `=30.0.2`) | CS-1853 | none |
| 4 | The GPU executor: a WebAssembly module for the engine's thread and a C and Rust interface natively. It attaches the device as decision 2 says, allocates outputs, scratch and read-column sets inside a grant, takes tick inputs, makes one submission per tick, handles a lost device natively and in browsers, installs no panicking error handler, reports a trap and recovers with a new instance, and reads counters back through a ring of buffers | items 2 and 3, decisions 1 and 2, CS-1781; item 10 if decision 2 is A | CS-1793's item 3 (viewer capabilities and hooks become device attachment and refusals by name) |
| 5 | The GPU interpreter kernel in WGSL, in three size classes, with constant loop bounds, clamped indices and naga validation, its Metal output read before the first browser run, and conformance against item 2's CPU evaluator within stated tolerances, run with item 2's provisional `MAX_DISPATCH_WORK` | items 2 and 4 | CS-1793's item 5 (no longer a spike: this is the executor) |
| 6 | 2.0's binding in `@cesium/core`: attaches the shared device as decision 2 says, copies read columns from its slabs into executor sets (section 4.4), adds the view-projection, the depth pyramid and the per-set origin offsets to CS-1206's declarations, posts tick inputs, draws attribute columns through each kind's style stage and the ramp, follows lost and restored devices and executor traps, and falls back to the CPU path's columns and shapes on WebGL 2 | item 4, CS-1206, decision 2 | CS-1852's question, answered by CS-1857 |
| 7 | Billboards and decals from the styling pipeline in 2.0, drawn from the executor's shape buffers and from the CPU path's, through the draw-arguments seam. Billboards extend 2.0's existing billboard path (`createBillboard` in `scene/meshes.ts`, the billboard instance flag in `render/layout.ts`: screen-facing, sized in pixels) with the `upright`, `ground` and `fixed` orientation modes and size units, rather than adding a second one. Decals are drawn through CS-261's draped decal path, not a second decal renderer. Image decals and projected images stay CS-1391's. The WebGL 2 forms stay CS-1634's, which takes the CPU path's records | items 1 and 6, CS-261 | none |
| 8 | Spike: the browser's executor in Node over Dawn's `navigator.gpu` (CS-1876, CS-1877). A minimal WebAssembly module with wgpu on its WebGPU backend, in Node with Dawn's package, with shims for `globalThis.Window` or `WorkerGlobalScope` and `navigator.gpu`: does it request a device (or take one handed in, if item 10 exists), run one fixed compute kernel, read back its result, and turn Dawn's errors into wgpu's kinds without a panic? It reports what works and what each shim costs, under the `gpu` lock | item 3 | none |
| 9 | CS-1854's later arms: the interpreter on the executor, the executor on a shared device, and collision by the GPU kernel, at CS-1854's scene and then on a synthetic point cloud generated in Lab toward a billion points. It reports section 8's measures, sets the measured `MAX_DISPATCH_WORK`, and is what decision 3's trigger reads | items 4 and 5, CS-1327, CS-1854 | CS-1854's arms that it reports not built |
| 10 | Contingent on decision 2's A (`proposed` until then): the wgpu addition that wraps a host's `GPUDevice`, its queue and its `GPUBuffer`s on the WebGPU backend, proposed upstream (issue 4067), carried as a patched pin with its own security review until upstream takes it or refuses it | item 3, decision 2 | none |

Dropped: **CS-1793's item 4** (2.0's WGSL generator moved out of the runtime). Under CS-1857 no viewer generates kernels, and the runtime's writer stays only as CS-1854's comparison arm.

**Rescopes of existing items:**

- **CS-1854** (running now, with no needs): its brief already ships its CPU and generated-kernel arms, and reports its interpreter, executor and GPU collision arms as not built. Those arms can't be built before items 4 and 5 and CS-1327, and a throwaway interpreter would duplicate item 5. So the main session amends its done-when to the CPU and generated-kernel arms, and the rest moves to item 9, which needs CS-1854. Its needs stay none. Proposed under calls, for the main session.
- **CS-1325:** keeps constant-bounded loops, the item rate and the strings collision needs in the tree and its CPU evaluator. Its "GPU-kernel stage written as WGSL" clause is dropped, since no kernel is written from a style. Its plan-format clause moves to item 2. Its needs drop CS-1793 and keep CS-1853. Its kept clauses have consumers: item 2 needs it for the loops and the item rate, and CS-1328 needs it for the strings.
- **CS-1327:** label collision and fading as the runtime's fixed `collide` kernel, run by the executor through wgpu on the shared device. It reads CS-1326's candidates, the views and last tick's depth pyramid (a new viewer input, added by item 6). It must pass CS-1328's reference vectors within a stated tolerance. Its clauses on overflow (CS-1138), a label across a tile edge, and GPU safety stay. Its needs become CS-1328, CS-1326, CS-1206 and items 1 and 4, and it drops CS-1325 and CS-1793.
- **CS-1328:** the collision stage's specification, data layouts, CPU form as runtime jobs (the CPU path's, one tick behind) and reference vectors. Its needs become CS-1853, CS-1326, CS-1325 and item 1. It stays in milestone CS-1650's chain.

**Cycle check:** items 1 and 3 need only CS-1853. Item 2 needs CS-1853 and CS-1325, whose needs (CS-1324, CS-1435, CS-1643, CS-1853) are done or this item. Item 4 needs items 2 and 3, decisions 1 and 2, CS-1781 (done) and, under A, item 10, which needs item 3 and decision 2. Items 5 to 7 need earlier items, CS-1206 (done) and CS-261, whose need (CS-258) is outside this chain. Item 8 needs item 3. Item 9 needs items 4 and 5, CS-1327 and CS-1854, and nothing needs item 9. CS-1327 needs CS-1328, which needs CS-1326 (its needs, CS-1324 and CS-1435, are done) and CS-1325. Nothing here needs CS-1327 but item 9, so none of this makes a cycle. Milestone placement of the new items is the main session's.

**Documents to update once built,** not now: styling-runtime.md, section 3 ("The runtime has no GPU context"); wgsl-input.md, section 3.2; renderer-agnostic-output.md, a banner pointing here; `cesium-runtime/README.md` (wgpu as a third-party crate); and the handbook's shading and architecture tabs, once the executor is built. This note describes a design, not what the engine does, so no handbook tab changes with it.

## 13. Costs, and the calls this note made

**Costs.** No instrument has measured the styling pipeline on any scene yet: CS-1854 is running and has no runs cited, and build item 9 isn't filed. So:

| Cost | Value |
| --- | --- |
| Per-tick interpreter time at 1 million features and toward a billion points | _Can't tell_ (build item 9) |
| Interpreter against generated kernels | _Can't tell_ (build item 9; CS-1854 measures the generated-kernel arm) |
| Collision on the GPU and in the CPU form, at 20,000 candidates | _Can't tell_ (build item 9, CS-1327, CS-1328) |
| The executor module's size with wgpu linked | _Can't tell_. Today's runtime module is 15,716 bytes (CS-1649's design, section 12) |
| Pipeline creation per device attach | _Can't tell_. It is a fixed set, so it doesn't grow with styles |
| An extra submission per tick | _Can't tell_ |
| The second GPU copy of the read columns (section 4.4, (ii)) | Up to 16 bytes a point for a point cloud styled per point; _can't tell_ across real styles |
| The CPU path's lag and its time per tick at scale | _Can't tell_ |

**Calls** (reversible; decided by the rights check as the system's, or within the pre-release runtime's contracts, CS-1648):

- A billion points means a billion-point dataset streamed, with per-tick work over what is drawn (section 8; `hitld rights who`: system).
- The compiled program stays private to the runtime, pinned per release, with no published vocabulary (section 3.2). This is the status quo, so the call changes nothing; publishing would come to the owner.
- The executor allocates its outputs and scratch inside a grant, and the element columns a stage reads are copied on the GPU from 2.0's own slabs (10.2; section 4.4, (ii)).
- In the browser's executor, no panicking uncaptured-error handler on the shared device, and a trap means the executor is lost: the CPU path, reported, and a new instance; a second trap keeps the CPU path for the session (section 4.8).
- Readbacks go through a ring of buffers (section 4.3).
- `MAX_DISPATCH_WORK` is provisional in item 2 and measured in item 9 (section 6.3).
- CS-1325's kept clauses are consumed by item 2 (loops, the item rate) and CS-1328 (strings).
- CI has no GPU adapter, so CI runs the executor's CPU path only, and the GPU checks run on the Mac and the NVIDIA laptop under the `gpu` lock (section 7).
- One submission per tick, and collision on the previous tick's depth pyramid (10.3 (a)).
- One viewer stage function, the ramp (10.4 (a)).
- The runtime's kernels are written in WGSL in the runtime, not Slang, so its build needs no `slangc` once it moves to its own repository. They are checked by naga and a bounded-loop scan.
- The executor is a separate WebAssembly build from the session's module.
- For the main session: amend CS-1854 to its CPU and generated-kernel arms, and file item 9 for the rest (section 12).

The first version of this note listed "the executor creates the device" as a call. It is decision 2 now.

## 14. Sources

Outside facts, each read on 2026-12-05:

- **S1a.** WebGPU Explainer, section 3.6, "Multithreading": "WebGPU does not yet allow multithreaded use of a single GPUDevice, but the API has been designed from the ground up with this in mind." https://gpuweb.github.io/gpuweb/explainer/
- **S1b.** gpuweb issue 4244, a maintainer's comment: "No WebGPU object can be transferred at the moment." https://github.com/gpuweb/gpuweb/issues/4244. And the WebGPU specification (W3C Candidate Recommendation Draft, 16 November 2026): only `GPUCompilationMessage`, `GPUCompilationInfo` and `GPUPipelineError` are marked `Serializable`. `GPUDevice` and `GPUBuffer` are not, and nothing is `Transferable`. https://www.w3.org/TR/webgpu/
- **S1c.** gpuweb issue 354, "Create a proposal for multi-worker", open since 2019-07-02. https://github.com/gpuweb/gpuweb/issues/354
- **S2.** WebGPU specification, section 3.6.2, the limits' defaults: `maxComputeWorkgroupsPerDimension` 65535, `maxComputeInvocationsPerWorkgroup` 256, `maxStorageBufferBindingSize` 134217728, `maxBufferSize` 268435456, `maxStorageBuffersPerShaderStage` 8. https://www.w3.org/TR/webgpu/
- **S3.** WebGPU specification: `queue` is "The primary GPUQueue for this device", with no call to create another (multiple queues are a proposal, gpuweb issue 1066, open). Object state lives on "a single well-ordered device timeline". `submit()` "Schedules the execution of the command buffers by the GPU on this queue". "Shader invocations have no guaranteed order". https://www.w3.org/TR/webgpu/ and https://github.com/gpuweb/gpuweb/issues/1066
- **S4.** WebGPU specification, section 3.5.2: when the device "is lost or destroyed, it and all objects created on it … become implicitly unusable". Section 22: after loss, "Most will appear to succeed, except for mapAsync()". Section 3.5.1: an adapter makes one device. `GPUBuffer`'s internal states: "unavailable" means "The buffer cannot be used in queue operations due to being mapped." MDN, `GPUDevice.lost`: resources made with a lost device "will need to be re-created with the new one". https://www.w3.org/TR/webgpu/ and https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/lost
- **S5.** wgpu 31.0.1, released 2026-12-04 (its CHANGELOG: "v31.0.1 (2026-12-04)"), read in its source at tag v31.0.1 and on docs.rs, 2026-12-05. docs.rs builds wgpu for a native target, so calls that exist only on the WebGPU backend, such as `Device::as_webgpu`, aren't listed there and were read in the source:
  - `wgpu/src/api/device.rs`: `Device::as_webgpu()` (with matching accessors on `Queue`, `Buffer` and `Texture`; pull request 9530, in v30.0.0) and `Device::create_texture_from_webgpu_handle`, for textures only. `Device`'s constructors are `from_core` and `from_custom` ("Creates Device from custom implementation"), and nothing builds one from a `GpuDevice` or wraps a `GpuBuffer`. `Device::on_uncaptured_error` and `Device::set_device_lost_callback` exist (docs.rs).
  - `wgpu/src/api/adapter.rs` and docs.rs's `Adapter` page (16 items: `from_core`, `from_custom`, `as_core`, `as_custom`, `as_hal`, `cooperative_matrix_properties`, `create_device_from_hal`, `features`, `get_downlevel_capabilities`, `get_info`, `get_presentation_timestamp`, `get_texture_format_features`, `is_surface_supported`, `limits`, `ray_tracing_invocation_reorder_mode`, `request_device`): no `as_webgpu`.
  - `wgpu/src/backend/webgpu.rs`: the device wrapper's JavaScript device is `pub(crate)`, and the wrapper holds the device, its queue, an identifier, an error-scope count, a listener slot and cached properties. `map_adapter_info` fills the name from the description, sets `vendor` and `device` to 0 and the device type from the fallback flag, and keeps the subgroup sizes, with no architecture. `request_device` refuses features outside `Features::ALLOWED_ON_WEB_BACKEND`. `get_browser_gpu_property` reads `navigator.gpu` only where `globalThis.Window` or `globalThis.WorkerGlobalScope` is defined. No uncaptured-error listener is installed when a device is made; `on_uncaptured_error` adds an `uncapturederror` listener to the `GPUDevice`. `error_from_js` panics ("Unexpected error") on an error that isn't a validation, internal or out-of-memory error. `pop_error_scope` panics on a mismatched call. Other calls panic when a feature they need isn't enabled.
  - `wgpu-core/src/error.rs`: the default handler for an uncaptured error is `default_error_handler`, which panics with "wgpu error: …".
  - The interop proposal, issue 4067, is open.

  https://docs.rs/wgpu/31.0.1/wgpu/, https://github.com/gfx-rs/wgpu/tree/v31.0.1 and https://github.com/gfx-rs/wgpu/issues/4067
- **S6.** wgpu 31.0.1 and wgpu-hal at tag v31.0.1. All of these are `unsafe`: `Instance::from_hal`, `Adapter::create_device_from_hal` ("`hal_device` must be created from this adapter internal handle"), `Device::create_buffer_from_hal`, `create_texture_from_hal`, and `Buffer::as_hal` (which returns `None` on the WebGPU backend). Also `unsafe`: `wgpu_hal::vulkan::Adapter::device_from_raw`, `wgpu_hal::metal::Device::device_from_raw` with `metal::Queue::queue_from_raw`, and `wgpu_hal::dx12::Adapter::device_from_raw` ("wgpu-hal takes ownership of the `raw_device` and `raw_queue` references"). https://docs.rs/wgpu/latest/wgpu/struct.Adapter.html and https://github.com/gfx-rs/wgpu
- **S7.** Microsoft Learn, "TDR registry keys" (updated 2025-11-07): `TdrDelay`, "The default value is 2 seconds", and "TdrDelay is effectively the timeout threshold". The page says the keys are for driver development. https://learn.microsoft.com/en-us/windows-hardware/drivers/display/tdr-registry-keys
- **S8.** Khronos, WebGL 2.0 Compute (Editor's Draft, 31 March 2021): "this specification should be considered obsolete… WebGPU will be the path forward for compute shaders on the web". WebGL 2.0 "conforms closely to the OpenGL ES 3.0 API". https://registry.khronos.org/webgl/specs/latest/2.0-compute/ and https://registry.khronos.org/webgl/specs/latest/2.0/
- **S9.** webgpu-native/webgpu-headers, README: `webgpu.h` is "a C API equivalent of the WebGPU API for JavaScript". It lists Dawn and wgpu-native as implementations, and says "wgpu-native does not yet implement the stable version of this header." https://github.com/webgpu-native/webgpu-headers

## 15. Not decided here

- **The tile pipeline's open decision 10.4** (who decodes PNG, JPEG and WebP; CS-1836 measures first).
- **Who creates the browser's device** (decision 2) and **the executor on the engine's thread** (decision 1), and, only if a measurement asks, **generated kernels** (decision 3).
- **Whether the browser's executor runs in Node over Dawn** (build item 8's spike), and so whether 2.0's tests in Node exercise the GPU executor (section 4.2). The native host itself is decided (CS-1876).
- **Whether upstream wgpu takes an addition that wraps a host's device and buffers** (build item 10, under decision 2's A).
- **The size classes' constants and the measured `MAX_DISPATCH_WORK`** (build item 2 and item 9's measurement). The stage layouts' fields are fixed in the stage catalog (build item 1, CS-1907).
- **A software GPU adapter in CI** (none today, section 7).
- **Collision's algorithm in detail** (CS-1328, CS-1327).
- **The extended styling language and the `.lyrx` front end** (CS-1672 and its successors), and what any front end accepts.
- **How a native host sandboxes the session** (CS-1792).
- **Whether CesiumJS 1.x ever shares a device:** it takes the CPU path's columns (CS-1439, CS-1791).
- **Any handbook change:** none until the executor is built.
