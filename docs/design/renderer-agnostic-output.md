# cesium-runtime's output stays renderer-agnostic: a plan, viewer kernel hooks, and the CPU as the fallback (design note, 2026-12-05)

**What this holds:** The design CS-1793 asks for. Asked on 2026-12-05 whether cesium-runtime may still write WGSL compute kernels for 2.0 from declarative styles, the owner answered: "yes, generated kernels OK, though we should explore architectures that don't require that, if possible, so any viewer specific code doesn't live in the runtime...ideally the output of the runtime is renderer agnostic", and "perhaps this is where the runtime needs hooks for the viewers to be able to tie into the runtime to create its own kernels, etc." This note lays out four architectures for style evaluation (section 4), designs the hooks (section 5), treats label collision on its own (section 6), and says what each costs (section 7), what each viewer implements, and where each one's security boundary is (section 8). It recommends one (section 9) and puts three decisions to the owner (section 10). **It decides nothing.** Until the owner answers, the runtime's generated WGSL kernels for 2.0 stay allowed (the owner, 2026-12-05).

**Read first:** "At a glance" (section 1), "Two workloads, not one" (section 3), "Hooks" (section 5) and the decisions (section 10).

**What it read.** Main at `b25de98e86`, 2026-12-05, and CS-1781's branch, `hitld/CS-1781-runtime-c-interface`, at `d70ddfcb1d`. A claim about this repository's code or documents is marked _checked_ (read on that commit, in the file named) or _unverified_. An owner's answer is cited by its item, read on the same commit. Outside facts are in section 12, each with its URL and the date it was read; facts about Cesium Native, its integrations and naga are cited through [cesium-runtime-and-cesium-native.md](cesium-runtime-and-cesium-native.md)'s sources (S19, S35 and so on), which that note's review checked.

**Marks on each part.** _Decided_: the owner answered, and the item says which. _Design_: this note's proposal, cheap to change before anything is built on it. _Open_: a decision for the owner, in section 10. _Can't tell_: no measurement or source settles it yet.

## 1. At a glance

| Option | What the runtime hands a viewer | Where viewer-specific code lives | Fast on the GPU? | Security boundary |
| --- | --- | --- | --- | --- |
| **C. Today's baseline** (CS-1643) | WGSL kernels, declarations and data | In the runtime (its WGSL writer) | Yes, for 2.0 only | One writer, bounded by construction; its output checked again at run time (CS-1686 A) |
| **B. CPU only** | Result columns per feature, plus a fixed menu of stage functions by name | Nowhere: each viewer has a fixed material layer | Feature rate: no, evaluated on the CPU. Per-tick inputs trail one tick | Smallest: no code from a style reaches any GPU |
| **A. A plan, and viewer hooks** (recommended) | A versioned, renderer-neutral plan (a typed op list with data layouts; each version pins its ops' meanings, amending CS-1458 A in part), and the CPU's columns for what no hook takes | In each viewer's hook: 2.0's WGSL generator, 1.x's own if it ever wants one | Yes, wherever a viewer registers a hook | The plan is data; each viewer validates it; each generator's output is checked before it runs |
| **D. A fixed interpreter** in each viewer | The same plan as A, uploaded as a buffer | In each viewer's one interpreter kernel, written at build time | Yes, at an interpretation overhead: _can't tell_ how much | No shader is compiled from a style at all; the interpreter is the viewer's own checked code |

**Label collision needs no generated code under any option** (section 6): it is one algorithm, and what a style changes about it (priority, padding, overlap, candidates) is data. The runtime owns its specification, data layouts, CPU form and test vectors; each viewer writes one fixed kernel for it.

**Recommended** (section 9): A, with D as the same plan's second kind of hook, measured by a spike; the CPU path as the fallback in every viewer; collision as a fixed kernel per viewer. The runtime then writes no shader code for anyone, 2.0 included.

## 2. What the owner set, and what exists today

### 2.1 The answers this note works inside

- **No shader code through the runtime to any renderer** (CS-1778, part 2; 1.x too, the CS-1643 note of 2026-12-05). "the input styling languages will be compiled down to some IR (rust AST?) that feeds into some runtime code (with places for the renderer to provide inputs to the system, places to store vector outputs, gpu interop, whatever) and the output will be gltfs and vectors in a renderer agnostic form." Generated WGSL kernels for 2.0 stay allowed until this note's decisions.
- **Declarative styling only, across a trust or product boundary** (CS-1671 A). Content and third-party styles never carry shader code.
- **The runtime plans and compiles; the viewer executes** (CS-1131 A). Its first form already had the viewer compile GPU kernels "for its backend" from the runtime's IR ([styling-runtime.md](styling-runtime.md), section 6, _checked_). CS-1458 A then had the runtime write WGSL instead ([wgsl-input.md](wgsl-input.md), section 3.2). Option A of this note returns to CS-1131's first shape, with a plan in place of the retired public IR.
- **A plan format, versioned on its own** (CS-1136 A): a typed graph of stages with inputs, outputs, buffers and budgets. The CS-1458 banner on [styling-runtime.md](styling-runtime.md) keeps it (_checked_: "The plan format, viewer inputs, outputs, rates, labels and overflow rules stand"); only what its stages referenced, IR functions, was replaced by WGSL.
- **The private tree has no serialized form and no version** (CS-1458 A, CS-1539 A). Options B and C keep that whole. **Options A and D amend it in part.** Their plan is a lowered, flat form the runtime writes from the tree, not the tree, but its ops are the tree's ops, with the tree's formulas (`ops.rs`). So each published plan version pins the meanings of the ops it carries. A change to one of those formulas becomes a plan version change, and every outside hook re-certifies against it. That is a public, versioned op vocabulary: what CS-1458 A declined for the IR, and what CS-1539 A retired the name of. The tree itself stays private and can still change behind a plan version, but only where the plan's ops don't: its internal form, its passes, and ops no plan carries. Decision 1 puts this trade to the owner.
- **Collision is a per-tick GPU kernel** (CS-1137 A), **built as one of the runtime's first pieces** (the owner's Q4 of 2026-11-24, [vector-drawing.md](vector-drawing.md), section 13, _checked_: "Yes, a runtime GPU kernel (Recommended)"). WebGL 2 uses the runtime's CPU form, one tick behind (CS-1135 A, CS-1328).
- **One decoded tile for every viewer** (CS-1787), **one pipeline** (the CS-1787 note), **every time-bound value in the runtime's side channel as plain columns** (CS-1788). The runtime is a client-side viewer runtime; files are for tests only.
- **1.x is the second viewer** (CS-1791), and it takes styling results as data (CS-1439's note of 2026-12-05).
- **Our native viewer is 2.0's engine on a native WebGPU**, after a spike, with a Rust viewer on wgpu as the fallback (CS-1778, part 3). The plugins and Cesium Native are a parallel project.

### 2.2 What is built

- **The private tree, its column evaluator and its WGSL writer** (`cesium-runtime/crates/style-tree`, _checked_). The writer emits no loop, clamps every table read as `min(i, arrayLength(&t) - 1u)`, and writes literals as `vec4` uniform slots (`src/write.rs`, `src/wgsl.rs`). `crates/shader/tests/style_tree_output.rs` runs every kernel in the readback fixture through naga's validator and a shape check; Dyno's Lab suite `runtimeTree` compares each kernel's answers on WebGPU with the CPU's (_checked_, `bench/runtimeTree.ts`). The tree's ops are in `src/ops.rs` (_checked_): 65 variants, the leaves (`Const`, `Literal`, `Input`) and the conversions included: scalar and vector math, comparisons, logic, `select`, the missing value, with `KHR_interactivity`'s formulas where WGSL differs at the edges.
- **2.0 already writes WGSL from a private IR of its own,** in TypeScript: the route compiler's `packages/core/src/ir/wgsl.ts` (511 lines), with `scalarize.ts` and `float32Forms.ts` (_checked_). The runtime's writer was ported from it (`write.rs`'s header). It doesn't bind feature-table columns yet (`refuseTables`, _checked_). Today's styles are compiled to WGSL in 2.0 too, by `scene/styleExpression.ts` (_checked_), which CS-1643's tree is to replace.
- **2.0 uploads per-feature columns** for meshes (`scene/world/featureTables.ts`, _checked_) and has a per-tick compute hook, `World.addFrameCompute` (`scene/World.ts`, line 2112, _checked_).
- **The runtime's job path:** one trivial job on transferred columns (`crates/styling`, `crates/wasm`, _checked_), measured by the Lab harness `stylingRuntime` (`bench/stylingRuntime.ts`, _checked_).
- **The native interface is built on CS-1781's branch, with no style calls yet** (its merge is CS-1820, pending). `cesium-runtime/crates/c/src/lib.rs` there (_checked_) has the version calls and the trivial scale job, with a cbindgen header (CS-1779). Its conventions: every export takes a `cr_message* error` and returns a `cr_status`; a payload struct the host passes starts with a `cr_version` field, so a later minor version may add fields at its end; and versions are looked up by kind (`CR_VERSIONED_INTERFACE`, `CR_VERSIONED_PAYLOAD` by job type, `CR_VERSIONED_LANGUAGE`). It has no `cr_style`, no `cr_viewer_caps` and no compile call. Those are in the native note's sketch, where `cr_style_compile` takes a `cr_viewer_caps` for "no shader code" ([cesium-runtime-and-cesium-native.md](cesium-runtime-and-cesium-native.md), section 5.2, _checked_): designed, not built.

## 3. Two workloads, not one

The question bundles two different kinds of GPU work. They want different answers.

### 3.1 Style evaluation, by rate

A style's outputs (`show`, `color`, `opacity`, `size`, `offset`, as CS-1205 reserves them, and the discrete `filter` and `category` of CS-1462 and [wgsl-input.md](wgsl-input.md), section 3.2) each have a rate ([wgsl-input.md](wgsl-input.md), section 6.2, _checked_):

- **Uniform rate:** evaluated once on the CPU, in binary64. No GPU code under any option.
- **Feature rate:** one value per feature. It changes only when an input it reads changes: the feature's properties (at load), per-feature state (at a write, CS-1108), or a viewer input (CS-1206: the camera and view scale per camera move, time per tick). Most styles read only properties and state (_unverified_: no survey of real styles was made), so their feature-rate outputs are evaluated **once per load and once per change**, not per tick. Only a feature-rate output that reads a per-tick or per-camera-move input is per-tick work, and only then is a GPU kernel's advantage over the CPU large.
- **Vertex and fragment rate:** a ramp over a per-vertex value, an isoline, a dash pattern. These run inside the viewer's own draw, so they need code in the viewer's style stage. This is the one place a style must become GPU code, or be restricted to a fixed menu of stage functions.

### 3.2 Label collision

Collision is **one algorithm**, the same for every style: the candidates, the camera and the depth pyramid in; per label, shown, opacity and the chosen candidate out ([vector-drawing.md](vector-drawing.md), section 4.4, _checked_). The per-label parameters a style would set, such as a priority, padding and overlap rules, are this note's design: they are data the kernel reads, not code. What a style changes is the data, not the algorithm. So collision needs a **fixed kernel**, written once per viewer, never generated per style. Section 6 designs it.

## 4. The options

Each option says what crosses, what it costs (section 7 has the evidence), what each viewer implements, and its security boundary (section 8 compares them).

### 4.1 C. Today's baseline: the runtime writes WGSL (CS-1643)

- **What crosses:** per style and schema, the style stage's WGSL with its declarations and uniform slots, the data, and the CPU's discrete-result columns ([wgsl-input.md](wgsl-input.md), section 3.2, _checked_). Feature-rate work as a compute kernel of its own is what CS-1325's kernel stage would add.
- **2.0** links the WGSL and runs it; a generated stage is validated again at run time (CS-1686 A) once CS-58 builds the checks.
- **1.x** takes columns only (CS-1439): the runtime evaluates every output on the CPU for it. That is option B for 1.x.
- **A native viewer** on 2.0's engine takes the same WGSL. A Rust viewer on wgpu takes it through naga. Cesium Native's integrations take data only (CS-1778, part 2).
- **Against the owner's direction:** viewer-specific code lives in the runtime. Each new GPU viewer would add a writer there.

### 4.2 B. CPU evaluation in the runtime, results as columns

- **What crosses:** result columns per feature, as typed arrays (`cr_result` columns in the C interface, as CS-1781's branch has them for its scale job, _checked_; transferred buffers in the browser), keyed by the feature's row and stable ID, and for vertex and fragment rate a **fixed menu of stage functions** named in the result: a ramp (a lookup table over a named attribute), bands, an isoline over a scalar field, a dash pattern. Each viewer implements the menu once, in its own shading language, as its material layer (CS-1778's (i)).
- **Vertex and fragment-rate expressions outside the menu** are either refused by name, or baked per vertex on the CPU into a vertex column, re-evaluated when an input changes. Baking costs memory per vertex and can't follow a per-fragment input. _Design._
- **Per-tick inputs:** a feature-rate output that reads time or the camera is a job per tile per tick. A job's result applies at the end of a tick ([job-system.md](job-system.md), via [styling-runtime.md](styling-runtime.md), section 6, _checked_), so it trails the camera or the clock by at least one tick, as CS-1137 says of CPU collision.
- **Each viewer implements:** the column upload (2.0 has it for meshes, `featureTables.ts`; 1.x has batch-table textures, CS-1439), the menu of stage functions, and nothing generated.
- **Accuracy:** closer to the meaning than the GPU's. Feature-rate results are evaluated in binary64, which is the meaning ([wgsl-input.md](wgsl-input.md), section 10, _checked_), and rounded once to the column's type, which may be float32; the GPU's float32 code approximates every op along the way.

### 4.3 A. A renderer-neutral plan, turned into kernels by each viewer's hook

- **What crosses:** the plan (section 5.3): a versioned, typed list of ops in dependency order, its inputs and their sources (a column of the content's schema, a viewer input, a uniform slot), its literal slots, its outputs with their rates, and its limits. Plus the CPU's columns for everything the planner put on the CPU: strings, discrete results, aggregation, and any stage no hook took.
- **Each GPU viewer registers a hook** for the plan's stage kinds and versions it runs (section 5.1). The hook turns the plan into its own kernels and style-stage functions, or refuses it, and the runtime's CPU path takes what it refuses.
- **2.0's hook** is a WGSL generator in 2.0 (where it lives is decision 3, section 10). If it is today's writer moved, the WGSL that runs each tick is the text option C writes, so per-tick GPU cost is C's by construction; only where the text is written moves.
- **1.x** registers no hook at first and gets columns, as under B. A later 1.x hook that writes its own GLSL from the plan is 1.x's code, not the runtime's, and would be the 1.x team's call (CS-1439); 1.x compiles its own style expressions to GLSL today (section 12, X1), which such a hook would replace. Not recommended here, and not needed.
- **A native viewer** on 2.0's engine uses 2.0's hook unchanged. A Rust viewer on wgpu would register a Rust hook that writes WGSL and hands it to wgpu.
- **Cost of the format:** the plan is a public, versioned payload format, beside the tile table, the result columns and the viewer-input interface ([cesium-runtime-and-cesium-native.md](cesium-runtime-and-cesium-native.md), section 5.3, _checked_). That list already names "the plan (CS-1136)", but there a plan's stages referenced functions, not an op vocabulary. Here they carry ops, and the ops are the tree's. So **A and D amend in part CS-1458 A and CS-1539 A** (section 2.1): each published plan version pins the meanings of the ops it carries, a change to one of their formulas becomes a plan version change, and every outside hook re-certifies. The tree can still change behind a plan version only where the plan's ops don't. The vocabulary is close to the retired Cesium IR's (`cesium-ir/0.1`). Styles still enter only as styling languages, and no front end reads a plan, but that limits who writes plans, not what a plan version commits to. The commitment's size is the set of ops a plan version carries: a smaller set pins fewer meanings and sends more work to the CPU. That is a public commitment (decision 1).

### 4.4 D. A fixed interpreter in each viewer, the plan as data

- **What crosses:** the same plan as A. The viewer packs its ops, slots and table indices into a buffer.
- **The viewer writes one interpreter kernel,** at build time, in its own shading language: a loop over at most `MAX_PLAN_OPS` ops (a constant), a `switch` on each op, registers in a fixed-size array indexed by a clamped operand, and table reads clamped to their length. In 2.0 it is engine Slang, checked by `test/boundedLoops.test.ts` (_checked_: it reads every `.slang` under `packages/core/src`) and `shaders:check` like any engine shader. Every invocation runs the same program, so the `switch` takes the same branch across a workgroup.
- **No shader is compiled from a style.** A style edit, or a new style, uploads a buffer and creates no pipeline. That removes both the generator and the browser's shader compiler from what a hostile style can reach.
- **Its costs are unknown:** an interpreter does more work per op than compiled code (a fetch, a decode and a branch per op, and registers in memory rather than in registers), and Chrome's Tint guards every loop it can't prove finite in the Metal it emits ([bodies-frames-and-engineering-coordinates.md](bodies-frames-and-engineering-coordinates.md), _checked_; read with `scripts/dumpMsl.mjs` before the first browser run, as AGENTS.md asks). How much slower than A's generated kernels, on a large scene: _can't tell_ (build item 5).
- **Vertex and fragment rate:** the interpreter runs inside the style stage, per vertex or per fragment. Its register array per invocation may limit occupancy in a fragment shader: _can't tell_.
- **Each viewer implements:** one interpreter per stage it runs, written once, and the plan's packing. A viewer with no compute, such as WebGL 2, can run it only in vertex and fragment stages, with tables in data textures.

## 5. Hooks

### 5.1 Registration is a declaration, not a callback

The runtime is a library a viewer calls; it starts no thread and calls nothing back ([cesium-runtime-and-cesium-native.md](cesium-runtime-and-cesium-native.md), section 4.3, _checked_). A callback from the runtime into viewer code would have to cross the WebAssembly boundary from a worker, and the C interface, at every compile. So a hook is two halves:

- **In the runtime: a declaration.** When a viewer compiles a style, it says which plan stage kinds and plan versions it executes on the GPU, in the viewer capabilities the compile call takes in the native note's sketch (`cr_viewer_caps`; designed, not built, section 2.2). The planner then puts on the GPU only the stages some declared hook runs, and everything else on the CPU, as it must already for WebGL 2 (CS-1135 A). A viewer that declares nothing gets option B: columns and the fixed menu.
- **In the viewer: a registry of executors,** keyed by stage kind and plan version. Each executor takes a plan stage and returns the viewer's own kernel or style-stage function, or refuses it by name. A refusal sends that style back to the runtime with that stage kind removed from its capabilities, so it runs on the CPU, and the viewer reports the fallback once on its error channel (`Engine.errors` in 2.0, `scene/Engine.ts`, _checked_). _Design._

So viewer-specific code lives only in the viewer, and the runtime's CPU path is the fallback when a viewer registers no hook, or its hook refuses.

```ts
// 2.0's side, to fix ideas: not an API. A host or a native viewer could
// replace or extend the registry.
interface KernelHook {
  readonly stageKind: "featurePass" | "styleStage"; // the plan's stage kinds
  readonly planVersions: readonly string[]; // e.g. ["plan/1.0"]: refusal by name otherwise
  /** Validates and turns one stage into this viewer's code, or refuses it. */
  build(stage: PlanStage, device: DeviceLimits): KernelBuild | Refusal;
}
```

```c
// The C interface's side, to fix ideas: not an API. It extends the sketch in
// cesium-runtime-and-cesium-native.md, section 5.2, which names the
// capabilities only in a comment, and follows CS-1781's conventions: a
// cr_version first in a struct that grows, a cr_message* error on every call,
// and a version kind of the plan's own.
typedef struct cr_viewer_caps {
  cr_version version;            // the caps struct's version: later minors add fields at the end
  uint32_t shader_code;          // 1 if the viewer takes the runtime's WGSL (option C); 0 under A, B and D
  uint32_t gpu_stage_kinds;      // bits: feature pass, style stage
  const cr_version* plan_versions; size_t plan_version_count;
  cr_limits limits;              // the device's: storage buffers per stage, uniform bytes, work per dispatch
} cr_viewer_caps;

#define CR_VERSIONED_PLAN 3      // cr_version_of and cr_require: the plan format; it has no name, pass null

// The style's plan, borrowed until the style is released; null when no stage went to a hook.
cr_status cr_style_plan(const cr_style* style, const cr_plan** out, cr_message* error);
```

Under C, 2.0 in the browser takes the runtime's WGSL through the WebAssembly module, not through this interface, so `shader_code` there is the module's equivalent flag. A native host on 2.0's engine would set it to 1 under C. Under A, B and D no viewer sets it.

### 5.2 What crosses the boundary, in the seam's terms

- **Into the runtime, per style and schema:** the style's text and language, the content's `FeatureSchema` (the source's `schema`, [content-source-seam.md](content-source-seam.md), "How styling binds", _checked_), the viewer's capabilities, and the viewer inputs the style reads (CS-1206's declarations).
- **Out, once per style and schema:** a compiled style handle (`cr_style`), and its plan (`cr_plan`) when any stage went to a hook. Both are immutable and usable from any thread.
- **Out, per tile, from the CPU path:** result columns (`cr_result`), keyed by row and stable ID (CS-815), which the source writes through its sinks (`FeatureSink` rows, or the per-feature state columns 2.0's shaders read). In the browser they are transferred buffers from a job on `SourceHost.jobs`; in a native host, buffers the runtime owns until released (section 4.4 of the native note, _checked_).
- **Never across:** shader code of any language, the private tree, and any callback.

### 5.3 The plan, as a sketch

One plan per style and schema. Every array is plain data, so it crosses the WebAssembly boundary and the C interface without a serializer. _Design._

- **Header:** the plan format's version (additive minors, refusal by name; [styling-runtime.md](styling-runtime.md), section 8, _checked_; looked up as its own version kind in the C interface, section 5.1) and its limits: op count at most `MAX_PLAN_OPS`, literal slots at most 1,024 (the bound CS-55's rules carry, [wgsl-input.md](wgsl-input.md), section 6.1, _checked_), tables at most the device's storage buffers per stage, and **work per dispatch** at most `MAX_DISPATCH_WORK` op evaluations.
- **Work per dispatch:** loops and indices are bounded, but a hostile style at `MAX_PLAN_OPS` over 1,000,000 features would still be one long dispatch. A GPU watchdog then resets the GPU for every app that shares it (AGENTS.md, GPU safety). So a feature pass runs in chunks: ops times features per dispatch stays under `MAX_DISPATCH_WORK`, and a larger table takes several dispatches, across ticks if it must, with the results applied when the last chunk lands. Under D each op costs more, so the interpreter's chunks are smaller. The constant, and whether the device's limits lower it, is set from build item 1's measurements. _Design._
- **Inputs:** name, type (base, lanes, unit, may be missing), rate, and source: a schema column (by index), a viewer input (by CS-1206's name), or a uniform slot.
- **Ops:** in dependency order, each an opcode, a result type and up to three operand indices, every index pointing to an earlier op, an input or a literal slot. Op meanings are the tree's (`ops.rs`), with the formulas written beside each op. Each published plan version pins those meanings for the ops it carries, so a formula change to one of them is a plan version change and every outside hook re-certifies (section 4.3; this is where A and D amend CS-1458 A and CS-1539 A in part). No loop op until a constant-bounded one is specified (CS-1325's part).
- **Outputs:** `StyleOutputs` names with their rates, and which stage computes each.
- **Stages:** `featurePass` (feature-rate outputs as a compute pass over a table) and `styleStage` (vertex and fragment-rate outputs as functions the viewer's draw calls), each listing the ops it needs.

### 5.4 Who validates a plan

The plan is data derived from an untrusted style, so it is checked twice, as CS-1686 A checks generated WGSL twice:

1. **The runtime, before it hands a plan over:** the front end bounds the style by construction (CS-55's bounds, units refused by name, CS-1139), and a plan validator in the runtime's plan crate checks every rule the format states: version, counts against the limits, every operand index earlier than its op, types consistent per op, every table index below the schema's column count. Its tests run every plan the front ends write through it, and CS-1452's fuzzing grows to cover it.
2. **Each hook, on receipt:** the same rules, before its generator or interpreter reads anything. A viewer may link the runtime's validator or write its own from the format's text; either way it never trusts a plan's indices. **In 2.0 this check isn't independent of check 1:** 2.0's hook links the runtime's validator through the job that wrote the plan, so the same code checks the plan twice, and a bug in it passes both times. What would make it independent: a second validator in 2.0, written from the format's text alone and not from the runtime's code, run on a shared corpus of hostile plans that both must refuse; and a generator or interpreter that clamps every index it reads or emits whatever the validator said.
3. **What a hook writes** is checked again before it runs: in 2.0, a generated stage passes CS-58's checks once per style and schema (CS-1686 A); under D the interpreter is engine code, checked at build time, and only the plan buffer changes.

### 5.5 How a hook works in each viewer

| Viewer | Its hook | What it implements | Without a hook |
| --- | --- | --- | --- |
| **2.0 on WebGPU** | A WGSL generator (A) or the interpreter kernel (D), registered for `featurePass` and `styleStage`. Feature passes run through `World.addFrameCompute`; style-stage functions link by name into the stage, as the planned `styleMain` would ([wgsl-input.md](wgsl-input.md), section 3.1, _checked_) | The plan reader, the generator or interpreter, CS-58's checks on generated text, the collision kernel (section 6) | Columns through `featureTables.ts`, and the fixed menu |
| **2.0 on WebGL 2** | `styleStage` only, through naga's GLSL for the generated WGSL (A, [wgsl-input.md](wgsl-input.md), section 5.2, _checked_), or the interpreter in a fragment stage (D) | The same, minus compute | Columns as data textures; collision's CPU form (CS-1328) |
| **CesiumJS 1.x** (WebGL 2, its own GLSL) | None at first. A later GLSL hook is 1.x's code and the 1.x team's call (CS-1439) | Batch-table textures from columns (CS-1439), a fixed material layer for the menu | That is its path |
| **2.0's engine on a native WebGPU** (CS-1778, part 3, B) | 2.0's hook, unchanged: wgpu or Dawn take WGSL (S35, S36 in the native note) | Nothing new | As 2.0 |
| **A Rust viewer on wgpu** (the fallback) | A Rust hook over the plan crate, writing WGSL for wgpu | Its own generator or interpreter | Columns |
| **Cesium Native's integrations** | None (data only, CS-1778, part 2) | Their material layer, in the parallel project | Columns |

## 6. Label collision, under every option

**Recommended for decision 2: a fixed kernel per viewer, specified by the runtime.** _Design._

- **The runtime owns the algorithm:** its specification (screen-space boxes per candidate, a grid of cells, a priority order, padding, overlap modes, fade rates), the data layouts of its inputs and outputs (the candidates CS-1326's jobs write; shown, opacity and the chosen candidate per label; a `dropped` counter, CS-1138), its CPU form (CS-1328's job, the reference), and test vectors from that CPU form. The layouts are a versioned payload format like the plan.
- **Each GPU viewer writes one kernel** that implements the specification over those layouts. 2.0's is engine Slang beside the vector kinds' code (`packages/core/src/vector/`, _checked_), bounded by constants (candidates per label, labels per cell, cells per label) and clamped, its dispatches chunked under a limit on work per dispatch as feature passes are (section 5.3), checked at build time like every engine shader, with its Metal output read before the first browser run. A conformance test runs it against the CPU form's vectors within a stated tolerance: the GPU's float32 boxes may differ from the CPU's binary64 at an edge, so the vectors keep their cases away from exact ties, and a tie case states which label wins.
- **A viewer with no hook** runs the CPU form, one tick behind (CS-1137 A, CS-1135 A).
- **What changes from Q4:** the owner chose "a runtime GPU kernel". Under this design the runtime owns collision's meaning, layouts and CPU form, and the GPU kernel is the viewer's, written once from the runtime's specification. Whether that still meets Q4 is decision 2.
- **Precedent outside:** MapLibre GL JS collides labels on the CPU with a grid index (`CollisionIndex`, `GridIndex`), and places them a little at a time across ticks with a 2 ms budget per tick (`PauseablePlacement`; section 12, M1 and M2). That is option B's form, and the cost CS-1137 moved to the GPU to avoid.

## 7. Costs

**What "a large scene" means here.** A design target, not a measurement: 1,000,000 features over about 1,000 loaded tiles, with a style that reads one per-tick input (time) at the feature rate, and 20,000 label candidates in view. No instrument measures any option at that size today.

| Cost | C (baseline) | B (CPU) | A (plan, hooks) | D (interpreter) |
| --- | --- | --- | --- | --- |
| Per-tick feature-rate evaluation, large scene | _Can't tell_: no run. One compute pass over the tables | _Can't tell_ in absolute terms. CS-1413's spike: by column with pxfm, 0.09 of a per-feature interpreter's time at 100,000 features (runs `2026-11-26T01-12-13-855Z-apple-metal-3`, `2026-11-26T01-23-16-343Z-apple-metal-3`, cited from [wgsl-input.md](wgsl-input.md), section 6.4). Plus a job per tile per tick, and one tick behind | C's, by construction, if 2.0's generator is today's writer moved (section 4.3) | _Can't tell_: interpretation overhead over A |
| Per-tick collision, large scene | The same fixed kernel under every option (section 6): _can't tell_, no kernel yet | CPU form only: _can't tell_; one tick behind | As C | As C |
| A new style or a style edit | A value edit is a uniform write (literals are slots). A new shape: the runtime writes WGSL, the engine validates and builds pipelines. Arrival cost: the `shaderCost` harness measures it (`bench/shaderCost.ts`, _checked_), with no run on record | No pipeline; columns re-evaluated | As C, with the generator in 2.0 | No pipeline: a buffer upload |
| The CPU path's floor, per job | The `stylingRuntime` harness measures a job's round trip on the content worker. A run was queued for this note (`m-2026-12-05T04-43-24-538Z-23b3`) and canceled after about two hours waiting for a quiet machine; no earlier run's record was found in any results store, so: _can't tell_ | Same | Same | Same |
| What 2.0 carries | The runtime's writer, inside its module | Nothing generated | 2.0's generator (decision 3) | One interpreter kernel |

**What is argued, and what no evidence settles yet.** By construction, not by measurement: if the writer moves unchanged, A runs the same WGSL as C, so choosing A over C trades no GPU time for the owner's direction. No evidence settles whether B's CPU evaluation fits a tick at a large scene, nor whether D's interpreter is close enough to A's generated kernels to replace them. Build item 1 is the instrument that settles both; until it runs, those cells say _can't tell_.

**Precedent outside, for B.** MapLibre GL JS evaluates data-driven paint properties per feature on the CPU into vertex attributes. For a property that depends on both zoom and feature properties, it stores the value at the tile's zoom and at that zoom plus one, and the shader interpolates between them with a uniform factor; a feature-state change re-evaluates only the state-dependent properties and uploads them again (section 12, M3 and M4). That is B with a fixed stage function (an interpolation) for the one per-camera-move input most map styles read.

## 8. Security boundaries

The plan and every column are data derived from untrusted styles (CS-1671 A). In every option the runtime's front ends bound a style by construction, and the runtime runs sandboxed in a worker in the browser (CS-1188; CS-1792 for how a native host sandboxes it, open).

| | C | B | A | D |
| --- | --- | --- | --- | --- |
| Code a style reaches | The runtime's WGSL writer, then the browser's shader compiler | None on any GPU | Each viewer's generator, then that viewer's shader compiler | None compiled; the interpreter reads it as data |
| Loops | None emitted (`write.rs`); constant-bounded once CS-1325 adds them | None | Each generator emits only constant-bounded loops | One loop, bounded by `MAX_PLAN_OPS`, in build-time-checked code |
| Work per dispatch | No feature pass is written yet; CS-1325's kernel stage would add one, and it needs the same limit | None on any GPU; a CPU job's work per tick is the job system's to bound | Chunked under `MAX_DISPATCH_WORK` by the viewer's pass (section 5.3) | Chunked under `MAX_DISPATCH_WORK`, with smaller chunks for the interpreter's cost per op |
| Indices | Clamped by construction; checked again at run time (CS-1686 A, CS-58) | Not applicable | Clamped by each generator; checked by the viewer's checks (CS-58 in 2.0) | Registers and tables clamped in the interpreter; plan validated on receipt |
| Who validates | The runtime's tests; 2.0 at run time | The runtime's front ends and evaluator | The runtime's plan validator, then each hook, then each viewer's checks on its own output (section 5.4) | The runtime's plan validator, then the hook |
| What must be fuzzed | One writer (CS-1452) | The front ends and the evaluator | The plan validator, and every viewer's generator | The plan validator, and the interpreter against the CPU form |

The GPU safety rules of AGENTS.md apply to every kernel a hook builds and to the interpreter and collision kernels, as they do to the engine's own shaders: bound every loop by a constant, clamp every buffer index, read the Metal output before the first browser run. Bounded loops and clamped indices don't bound a dispatch's length, so every option that runs a style's work on the GPU also needs the limit on work per dispatch (section 5.3): the GPU is shared with every other app on the machine, and a dispatch that trips its watchdog resets it for all of them.

## 9. Recommendation

1. **A for style evaluation:** the runtime writes a versioned, renderer-neutral plan and computes columns on the CPU; each GPU viewer registers a hook for the plan's stages; a viewer with no hook, or whose hook refuses, gets the CPU's columns and the fixed menu. The runtime writes no shader code for anyone. The price is a public op vocabulary: each plan version pins the meanings of the ops it carries (decision 1). 2.0's hook starts as today's WGSL writer, moved out of the runtime (decision 3), so the GPU cost doesn't change.
2. **D as a second kind of hook,** behind a spike (build item 5): if an interpreter is close enough to generated kernels on the large scene, 2.0 compiles no shader from any style, which closes the generator and the shader compiler to hostile styles. A and D read the same plan, so choosing between them later costs no format change.
3. **Collision as a fixed kernel per viewer** (section 6), with the runtime owning its specification, layouts, CPU form and vectors.
4. **Until the owner decides,** the runtime's generated WGSL for 2.0 stays as it is (the owner, 2026-12-05), and nothing built here depends on the choice.

**Why not B alone:** a per-tick input at the feature rate trails a tick and costs CPU time per tick that no run has measured at scale, and vertex and fragment-rate styles shrink to a menu. **Why not C:** it is the arrangement the owner asked to move away from, and each new GPU viewer would add a writer to the runtime.

## 10. Decisions for the owner

Each was checked with `hitld rights who` (decider: owner) and `hitld precedent match` (no candidates) on 2026-12-05.

1. **How does cesium-runtime hand style evaluation's GPU work to viewers without writing their shader code?** Options: **A** a versioned, renderer-neutral plan with viewer hooks and the CPU as the fallback (recommended); **B** CPU only, with columns and a fixed menu of stage functions; **C** keep today's generated WGSL; **D** the plan as data for a fixed interpreter in each viewer.
   - **A and D amend in part CS-1458 A and CS-1539 A** (sections 2.1 and 4.3). Each published plan version pins the meanings of the ops it carries, which are the tree's (`ops.rs`). A change to one of those formulas, such as a `KHR_interactivity` edge case, becomes a plan version change, and every outside hook re-certifies: Native's integrations if they ever take a plan, 1.x if it ever adds a hook, a Rust viewer on wgpu. The tree can still change behind a plan version only where the plan's ops don't. That is a public, versioned op vocabulary close to the retired Cesium IR's, the conformance cost CS-1458 A was chosen to avoid.
   - **The trade:** A and D take viewer-specific code out of the runtime and keep the GPU's speed where a viewer has a hook, at the price of that public op vocabulary. B keeps the tree wholly private, at the price of a CPU evaluation per tick for per-tick inputs (one tick behind) and a fixed menu for vertex and fragment rates. C keeps the tree private and the GPU's speed, at the price of viewer-specific code in the runtime, against the owner's direction.
   - One-way door and public commitment. Recommended: A, with D as a hook kind behind its spike.
2. **Is label collision a fixed kernel each viewer writes from the runtime's specification, rather than a kernel the runtime generates?** The runtime keeps the algorithm's meaning, layouts, CPU form and test vectors; 2.0's GPU kernel becomes engine Slang. It changes what Q4's "a runtime GPU kernel" means, and rescopes CS-1325, CS-1327 and CS-1328 (section 11). Recommended: yes.
3. **Under A, where does 2.0's WGSL generator live once it leaves the runtime?** (i) TypeScript in `@cesium/core`, reading the plan into the route compiler's private IR and writing through `ir/wgsl.ts`, which then learns table columns: one WGSL writer in 2.0 for routes and styles, and no Rust build on 2.0's side once the runtime moves to its own repository (recommended). **This reverses [wgsl-input.md](wgsl-input.md), section 8** ("Styles leave TypeScript for cesium-runtime", _checked_): style WGSL would be written in TypeScript again, CS-1643's Rust writer would be retired, and its readback fixture's cases would move to 2.0's TypeScript writer; (ii) a Rust crate owned by 2.0, outside the runtime's workspace, built into a WebAssembly module of 2.0's own, keeping today's Rust writer and its readback fixture as they are; (iii) a reference generator crate kept in the runtime's repository behind a cargo feature, which viewers may link (CS-1131's "reference compiler"): the least work, but viewer-specific code would still ship from the runtime's repository.

## 11. Build items

For the main session to file. Contingent ones stay `proposed` until their decision is answered.

| # | Kind | Project | Title | Needs |
| --- | --- | --- | --- | --- |
| 1 | work | CS-1648 | A Lab suite for style evaluation and label collision on a large scene: per-tick feature-rate evaluation by the CPU path, a generated kernel and an interpreter, and collision by the CPU form and a GPU kernel, at 1,000,000 features and 20,000 candidates | none |
| 2 | work | CS-1648 | The plan format: a versioned, typed op list with inputs, slots, outputs, stages and limits (work per dispatch among them), its own version kind in the C interface, written from the private tree, with a validator in the runtime's plan crate and fuzzing in CS-1452. It owns the plan format, taking over CS-1325's plan-format clause | decision 1 |
| 3 | work | CS-1648 | Viewer capabilities and kernel hooks: a `cr_viewer_caps` struct, versioned, with stage kinds, plan versions and limits, added to CS-1781's C interface and to the WebAssembly module's compile call; the planner puts what no hook takes on the CPU; 2.0's hook registry, with refusals falling back to the CPU and reported on `Engine.errors` | decision 1, item 2, CS-1781 |
| 4 | work | CS-1648 | 2.0's WGSL generator reads the plan, moved out of cesium-runtime, with the readback suite following it; feature passes chunked under the plan's work-per-dispatch limit; the runtime then writes no shader code | decision 1, decision 3, item 3 |
| 5 | work | CS-1648 | Spike: a fixed WGSL interpreter for the plan in 2.0, against generated kernels, on item 1's scene, with its Metal output read first | item 1, item 2 |
| 6 | work | CS-1648 | The fixed menu of stage functions: a ramp, bands, an isoline and a dash pattern, with their names and parameters in the runtime's result, the per-vertex baking rule for vertex and fragment-rate expressions outside the menu (or refusal by name), and 2.0's implementation of each in its style stage. It is the fallback for every viewer without a hook under A and D, and all there is under B | decision 1 |

No new item for collision: CS-1327 is rescoped in place (below). The needs were checked against today's. Every new item needs only decisions, earlier new items, or CS-1781 (which needs only CS-1779, done). Today CS-1328 needs CS-1327, and only CS-259 and CS-1634 need either of them. The reversed edge drops CS-1328's need on CS-1327; CS-1326 and CS-1206, the other needs of the two, need only done items (CS-1324 and CS-1435). So none of this makes a cycle.

Rescopes, for the main session after the answers:

- **CS-1325**, retargeted: its clause "A plan-format stage for a GPU kernel ... versioned with additive minors and refusal by name" moves to item 2, which owns the plan format, and is stripped from CS-1325. Under A or D, its "GPU-kernel stage written as WGSL" becomes a plan stage with no code. Its constant-bounded loops, item rate and string handling stay.
- **CS-1327**, rescoped in place, if decision 2 is yes: label collision and fading as a fixed viewer kernel, 2.0's engine Slang, implementing the runtime's specification over its layouts, and passing a conformance test against CS-1328's reference vectors within a stated tolerance. Its clauses on overflow (CS-1138), a label across a tile edge, and GPU safety stay. Its needs become decision 2, CS-1326, CS-1206 and **CS-1328**; it drops CS-1325, since a fixed kernel needs no tree loops.
- **CS-1328**, reworded, if decision 2 is yes: the runtime's collision specification, its data layouts, its CPU form as runtime jobs (WebGL 2's path, one tick behind), and the **reference test vectors** produced from that CPU form. It no longer agrees with a GPU kernel; the GPU kernel agrees with it. Its needs become CS-1326 (the candidates), and it drops CS-1327. Effect on the schedule: CS-1328 sits in CS-1639 (WebGL 2) through CS-1634 today; as a need of CS-1327 it joins milestone CS-1650's chain (alpha.1).
- **Milestone CS-1650's c1 and c3:** no WGSL written by the runtime.
- **CS-1643's WGSL writer:** moved by item 4.
- **[wgsl-input.md](wgsl-input.md), section 8** ("Styles leave TypeScript for cesium-runtime"), if decision 3 is (i); sections 3.2 and 6.3, and the README of `cesium-runtime/`, once item 4 lands.

## 12. Sources

Outside facts, each read on 2026-12-05 from MapLibre GL JS's `main` branch:

- **M1.** `src/symbol/collision_index.ts`: `export class CollisionIndex {`, with `grid: GridIndex<FeatureKey>;` and hit tests through `this.grid.hitTest(…)`; its comment: "A collision index used to prevent symbols from overlapping". https://raw.githubusercontent.com/maplibre/maplibre-gl-js/main/src/symbol/collision_index.ts
- **M2.** `src/style/pauseable_placement.ts`: `return this._forceFullPlacement ? false : (now() - startTime) > 2;`, and "We didn't finish placing all layers within 2ms, … We'll resume here on the next frame". https://raw.githubusercontent.com/maplibre/maplibre-gl-js/main/src/style/pauseable_placement.ts
- **M3.** `src/data/program_configuration.ts`: a composite expression is evaluated per feature at `this.zoom` and `this.zoom + 1` into attributes named `a_<name>`, and the shader interpolates with the uniform `u_<name>_t`, set from `interpolationFactor(currentZoom, this.zoom, this.zoom + 1)`. https://raw.githubusercontent.com/maplibre/maplibre-gl-js/main/src/data/program_configuration.ts
- **M4.** The same file: `updatePaintArrays` re-evaluates only binders whose expression `isStateDependent`, for the features the state names, and returns whether anything changed; the caller then marks the set for upload (`needsUpload`), and the binder's `upload()` later calls `this.paintVertexBuffer.updateData(this.paintVertexArray)`. The path from the public `setFeatureState` to it is in other files, not read here. https://raw.githubusercontent.com/maplibre/maplibre-gl-js/main/src/data/program_configuration.ts

CesiumJS 1.x, read on 2026-12-05 in the pinned package this repository installs (`cesium` 1.147.0, `@cesium/engine` under it):

- **X1.** `Source/Scene/Expression.js`, line 184: `Expression.prototype.getShaderFunction`; `Source/Scene/Cesium3DTileStyle.js`, lines 1370 and 1408: `getColorShaderFunction` and `getShowShaderFunction`. 1.x turns a style's expressions into shader functions itself.

Facts about naga, wgpu, Dawn and Cesium Native's integrations are cited through [cesium-runtime-and-cesium-native.md](cesium-runtime-and-cesium-native.md), section 11 (S19, S35, S36, S40).

## 13. Not decided here

- The tile pipeline's selection and decoding (CS-1649), the decoded-tile interface (CS-1787) and the source framework (CS-1795).
- CS-1325, CS-1327 and CS-1328 themselves: they wait on decisions 1 and 2, and are rescoped after the answers (section 11).
- The plan format's exact encoding, op list and limits, `MAX_DISPATCH_WORK` among them (build item 2), and the collision algorithm's details (CS-1328 and CS-1327, rescoped).
- The declarative expressive language (CS-1672) and its front end; what any front end accepts.
- Whether 1.x ever writes GLSL from the plan: the 1.x team's call, after CS-1439.
- How a native host sandboxes the runtime (CS-1792, CS-1781).
- The plugins' material layers (the parallel project, CS-1778).
- Any change to the handbook: this note describes options, not what the engine does, so the shading and architecture tabs stay as they are until an answer is built.
