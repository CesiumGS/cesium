# Application curvilinear functions as KHR_interactivity graphs in cesium-runtime: the container, bounded iteration, one IR, 2.0's reader, authoring, the GPU split and trust (design note, 2026-12-05)

**What this holds:** The design CS-1935 asks for. The owner held CS-1926 (does cesium-runtime's reference-frame graph carry non-rigid edges, and how far) and asked: "How does this interact with the wgpu stuff that lets the runtime execute trusted gpu code? And is JavaScript still the right IR here? Anything a bit more neutral?" Then, on 2026-12-05: "Can we use KHR_interactivity directly instead of a JS thing that's shaped like it?", and chose "KHR is the form". So application curvilinear functions (`transform-graph.md`) are `KHR_interactivity` math and type graphs, with variables as inputs, read by CS-59's reader brought forward. This note says how such a function reaches the runtime's reference-frame graph (CS-1924 A) for every viewer: the container and its version (section 5), bounded iteration (section 6), the one IR and what the style tree needs for it (section 7), 2.0's own reader and how it agrees with the runtime's (section 8), authoring (section 9), the GPU split (section 10) and trust (section 11). The decisions for the owner are in section 13, CS-1926's restated question first. **The note settles none of them, and nothing here is built.**

**Read first:** "At a glance" (section 1), "A function in KHR's terms" (section 4), the GPU split (section 10) and the decisions (section 13).

**What it read.** Main at `0a7fc69843` (the item's amended done-when) and this branch at `f8532ac0ee` for code, design notes and items. `KHR_interactivity`'s specification and JSON schemas on the glTF repository's main branch, whose last change to the extension is `a7963af6dc` (2026-10-19), read 2026-12-05 (S1, S2). A claim about this repository is marked _checked_ (read on that commit, in the file named) or _unverified_. Outside facts cite a source in section 15 by its number. "Can't tell" means neither a run nor a source says. Type sketches and JSON sketches fix ideas; they aren't a format. Nothing was timed or run in Dyno: no decision here needs a run before the owner answers. One quick accuracy check of two guarded formulas, in Node, is described where it is used (section 9).

**Marks on each part:**

- _Exists_: built on this commit, _checked_.
- _Decided_: the owner answered, and the item says which.
- _Design_: this note's proposal, cheap to change before anything is built on it. cesium-runtime is pre-release, so its job types, payloads, C exports and private forms are design calls (the owner on CS-1648, 2026-12-05).
- _Open_: a decision for the owner, in section 13.

**Words.** As AGENTS.md has them: a _reference frame_ is a coordinate system with a placement; a _tick_ is one pass of the engine loop. An _application function_ is a curvilinear map an application (or content) defines, as opposed to a _built-in kind_ (geographic to geocentric, Web Mercator, transverse Mercator, Lambert conformal conic, vertical exaggeration, height offset, flattening). A _graph_ is one element of `KHR_interactivity`'s `graphs` array. _Precision_, _accuracy_ and _agreement_ stay apart, as in `frames-graph-in-cesium-runtime.md`: agreement between two computations is neither precision nor accuracy.

## 1. At a glance

| Question | Recommendation | Status | Section |
| --- | --- | --- | --- |
| The form | `KHR_interactivity` math and type nodes, variables as inputs, read by CS-59's reader brought forward | Decided (CS-1935's note, 2026-12-05) | 2 |
| Does the runtime's graph take application functions (CS-1926 restated) | Yes, after the built-in kinds: the runtime reads the graph, evaluates it on the CPU in binary64 with forward-mode Jacobians, and answers picks, measurements and accuracy through it for every viewer | Open (13.1) | 3, 13.1 |
| The container and the version | A minimal glTF asset whose graph carries a `BENTLEY_` extension object: the function's inputs, outputs, parameters, inverse, accuracy, id and version. In memory, the same graph object | Open (13.2: a file format and a published name) | 5 |
| Bounded iteration | Fixed unrolling in the file; a `BENTLEY_` iterate operation only if a real function's unrolled size is shown to hurt | Design (a call, 13.3: unrolling publishes nothing) | 6 |
| One IR | The style tree is the one IR: it grows forward-mode autodiff (Jacobians and Hessians as programs), interval evaluation and first-order Taylor models, ported from 2.0's `ir/` | Part of 13.1 | 7 |
| 2.0's own reader | A TypeScript reader of the same graphs into the route compiler's IR (`packages/core/src/ir/`), lazily loaded, checked against the runtime's reader on a shared vector record | Design | 8 |
| Authoring | Today's restricted JavaScript stays as sugar that writes a graph (a narrow writer, against CS-1538 B's drop); files from tools are read as they are | Open (13.4) | 9 |
| The GPU split | Per-vertex warps stay fused into 2.0's shaders. The runtime's executor runs a route's warp only where a styling stage needs drawn positions (anchors, aggregation cells, collision boxes), through the interpreter as a program, never a generated kernel | Design, within CS-1778, CS-1853's note and CS-1857 | 10 |
| Trust | A function is untrusted and declarative, bounded by construction, read in the session's worker. Taking it from content (13.5 A) reopens "No shader is ever made from a style" and CS-1778's reason, this time for 2.0's route compiler; the first release takes functions only through the host's API (B) | Open (13.5) | 11 |

The one-line answer: **an application function becomes data, a small DAG of KHR's math nodes, which the runtime reads once in its worker, lowers to its one IR and evaluates on the CPU for every viewer, while 2.0 reads the same graph into its own route compiler and draws it in its own shaders; a shared vector record keeps the two readers in agreement, and no shader code crosses between them.**

## 2. The setting

### 2.1 What the owner set

_Decided._ Everything below works inside these answers.

- **The form** (CS-1935's note, 2026-12-05): "KHR is the form". The survey of other neutral forms is dropped.
- **The reference-frame graph moves into the runtime** (CS-1924 A): the whole graph, on the caller's thread, one batched query a tick; `@cesium/frames` a thin layer over it.
- **No shader code through the runtime to any renderer** (CS-1778): "the input styling languages will be compiled down to some IR … only declarative styling languages will be supported. bringing content sourced shaders into automatically is too much of a security risk to the engines."
- **Runtime drives GPU** (CS-1853's note) and **Only via wgpu** (CS-1857): the runtime runs fixed kernels and an interpreter through wgpu, on a device the host shares (CS-1905 A: 2.0 creates it and hands it in), in a second module on the engine's thread with no parser (CS-1904 A). "No shader is ever made from a style."
- **Third-party code** (CS-1792): battle-tested crates, each reviewed for security before it's taken; readers of untrusted input run sandboxed.
- **The style tree is private** (CS-1458 A, CS-1539 A): no serialized form, no version, nothing outside the runtime reads it.
- **The route compiler stays private TypeScript for now** (CS-1535 C), asked again once the tree's evaluator and writers pass their readback tests and a Dyno run shows per-draw centers through WebAssembly no slower.
- **A `KHR_interactivity` reader, later, as a runtime front end; the writer dropped** (CS-1538 B).
- **Application functions are restricted plain JavaScript first** (`transform-graph.md`, decision 1, 2026-11-11). The owner's answer of 2026-12-05 makes KHR the form; whether that JavaScript stays as authoring sugar is decision 13.4.
- **Vendor extensions take the `BENTLEY_` prefix** (`core-ir.md`, decision 9, owner, 2026-11-13).

### 2.2 What this changes in earlier designs

- **`frames-graph-in-cesium-runtime.md`, section 4.5:** "Application functions … stay in the viewer that defined them" assumed the JavaScript subset was the form. With KHR as the form, the language is neutral, so the runtime can read it without a second compiler for 2.0's subset. Option C of that note's decision 11.3 loses its main cost (section 3).
- **`transform-graph.md`, decision 1:** "The CPU path is the function itself." Under 13.1 A, the runtime's evaluation of the graph is the CPU answer for picks, measurements and accuracy; the JavaScript function, if it stays (13.4), is authoring sugar and 2.0's per-draw center path, checked against the graph (section 8).
- **`core-ir.md`, decision 2** (a lossless writer and reader to KHR's graph JSON) was superseded by CS-1458 and CS-1538 B. Decision 13.4 A brings back a writer for functions only.

## 3. 2.0 and the runtime today

_Exists_, _checked_ on this commit:

- **2.0's IR already speaks KHR's vocabulary.** `packages/core/src/ir/types.ts` names it (`VOCABULARY = "KHR_interactivity"`) and takes KHR's types ("matrices come later"). Its op table (`ir/ops.ts`) uses KHR's names (`math/abs`, `math/mix`, `math/smoothStep`, `type/intToFloat` and the rest) with KHR's formulas. It adds two ops KHR has no node for, `math/expm1` and `math/log1p`; a third, `math/hypot`, is KHR's `math/length` over a `float2`, which the spec defines to match IEEE-754's hypot, special cases included (S1, L1503), and which `ir/ops.ts` (line 294) evaluates with `Math.hypot`. It also adds the internal table ops `cesium/search`, `cesium/tableGet` and `cesium/tableAt` (CS-56).
- **Its passes:** forward-mode autodiff as a program-to-program pass (`ir/ad.ts`, 492 lines: a Jacobian is one pass per input lane, a Hessian forward over forward), interval evaluation with breakpoint splitting (`ir/interval.ts`, 885 lines), first-order Taylor models (`ir/taylor.ts`, 512 lines), kinks and steps (`ir/kinks.ts`, 85 lines), and the WGSL writer the route compiler uses.
- **The restricted JavaScript parser** (`transform/parse.ts`, 1,991 lines): parses `fn.toString()`, never evaluates it, and interprets the AST symbolically into the IR. It unrolls `for` loops with constant bounds, up to 1,024 iterations (`MAX_ITERATIONS`), and refuses `break` and `continue`.
- **Built-ins use the same path.** A built-in's `source` is restricted JavaScript (`CurvilinearSpec.source`, `transform/graph.ts`). The geodetic foot point is five unrolled Newton steps (`FOOT_STEPS = 5`, `georeference/ellipsoid.ts`), 35 scalar ops a step counted from its source lines, so 175 for the iteration as a tree. Shared subexpressions bring the iteration to about 145 as a DAG (each step's denominator reuses the residual's `x2 * ax * ax` terms), and the setup and the final normal and height add about 35 more.
- **A curvilinear spec** (`CurvilinearSpec`, `transform/graph.ts`): `forward`, an optional `inverse` (left out, the route solves by Newton with the Jacobian), `params` with starting values, an `id` for the route's shape key, `accuracy` (1σ in meters, absent means unstated), `separable` parameters (uniforms in the GPU residual) with `identity` values, and internal tables.
- **The runtime's style tree** (`cesium-runtime/crates/style-tree`): an arena of single-assignment nodes, hash-consed, with KHR's formulas where WGSL differs (`src/ops.rs`; its `length` folds `hypot` over the lanes, lines 341 to 345), a binary64 column evaluator (`src/eval.rs`), a WGSL writer (`src/wgsl.rs`, `src/write.rs`) and readback cases. It has **no autodiff, no interval evaluation and no matrix types** (`grep` over `src/` for interval, derivative, Jacobian and tangent finds nothing). It depends on the runtime's math crate only, and no workspace crate depends on `serde_json` today (`Cargo.toml` files, _checked_).
- **CS-59** (planned, project CS-10, committed into CS-1771): a `KHR_interactivity` reader front end whose math and type nodes, with variables as inputs, lower to the tree; flow, pointer, animation and event nodes refused by node index; files checked against the spec's schemas.

**What `KHR_interactivity` gives** (S1, S2, read 2026-12-05):

- **A graph is a DAG in topological order by construction.** "Behavior graphs are directed graphs with no directed cycles" (S1, L182), and a value reference "MUST" point to a lower node index (L5300). The math and type nodes have no flow sockets.
- **`float` is binary64:** "a double precision IEEE-754 floating-point scalar value" (L278). Types: `bool`, `int`, `float`, `float2` to `float4`, `float2x2` to `float4x4`, `ref`.
- **Inputs are custom variables**, read by `variable/get` with the variable's index as its configuration (L3682). A variable's `name` is "not used for graph execution" and "MAY be non-unique" (L5043).
- **There is no output for a data subgraph.** Results leave a graph through flow nodes (`variable/set`, `event/send`, `pointer/set`), which are imperative.
- **Loops are flow nodes only:** `flow/for`, `flow/while`, `flow/doN`, whose bodies write state through `variable/set` (L3365, L3390). "The execution model … is Turing-complete" (L166).
- **No version field** on the extension object or a graph. A graph is a `glTFChildOfRootProperty` (S2, `graph.schema.json`), so it has `name`, `extensions` and `extras`.
- **Vendor operations** are declarations with an `extension` name and their sockets' types; an unsupported one "is implicitly replaced with a no-op" whose outputs are type-default values (NaN for floats) (L341).
- **Implementations may impose static limits** (the number of nodes, declarations, variables) and "MUST" reject a graph that exceeds them (Static Limits, L386 to L400).

## 4. A function in KHR's terms

_Design_, except where marked.

### 4.1 What the reader accepts

- **Math and type nodes** (`math/*`, `type/*`) whose meanings 2.0's IR and the tree already carry: arithmetic, comparisons, `select`, `switch` (lowered to a chain of `select`), `isNaN`, `isInf`, trigonometry, hyperbolics, exponentials, vectors (`length`, `normalize`, `dot`, `cross`, `combine*`, `extract*`), integer arithmetic and comparisons, and the boolean ops.
- **Matrix and quaternion nodes, lowered at read time.** Neither the tree nor 2.0's IR has matrix types. A `floatNxN` is held as N column vectors, and `matMul`, `transform`, `transpose`, `determinant` and `inverse` are written out as their formulas over those columns. `matDecompose` is refused: its result is left to the implementation (a threshold for shear, and one of four ways to place a negative scale, S1 L1880 to L1938), so two readers could disagree. Quaternion ops are written out the same way. _A call (reversible)._
- **Inputs:** `variable/get` nodes. Each variable's role (the point, a parameter, time) is named by the container (section 5), not by the variable's `name`, which the spec says isn't for execution.
- **Refused, naming the node index and the operation:** every flow, pointer, animation, event and debug node; `variable/set` and `variable/interpolate`; `math/random` (not a function of its inputs); the bitwise integer ops and the OkLCh color conversions (no use in a map, and no derivative); `ref` values; custom types; and any declaration with an `extension` the reader doesn't know.
- **Refusal, not a no-op.** The spec turns an unsupported operation into a no-op that outputs NaN (L341). For a function, that is a wrong answer that looks like data. The runtime isn't a behavior-graph execution environment; it reads a subset, and refuses a graph outside it, whole, by node index. _A call (reversible)._

### 4.2 What a function is

```text
function = {
  forward:   graph          // inputs: point (float3), parameters (float), time (float, optional)
                            // outputs: the mapped point (float3)
  inverse?:  graph          // the same roles, the other way; left out, Newton with the Jacobian
  parameters: name -> { variable, default, separable?, identity? }
  accuracy?: meters (1σ)    // absent: unstated, as today
  id, version               // section 5.3
}
```

The roles are `CurvilinearSpec`'s, one for one, so a built-in kind and an application function are the same thing to the route compiler and to the runtime's graph. Tables (CS-56's `params.<table>.<column>`) have no form in KHR: a function that reads one stays a 2.0-only built-in until a later design gives tables a form (KHR has no array type; a custom type needs an extension). _Design._

### 4.3 Limits the reader enforces

The spec allows static limits (L386). The reader's, as starting points for its item:

- **Size:** a graph's JSON at most 1 MiB; at most 4,096 nodes after any unrolling (section 6), against about 210 for the whole geodetic foot point written as a tree (section 3); at most 64 variables; at most 256 declarations.
- **Shape:** the schema's fixed nesting (no free-form depth), every reference to a lower index (the spec's own rule), every type resolved before use.
- **Cost of a pass:** evaluation is one visit per node per point. A Jacobian adds at most one tangent per node per input lane (three for a point), a Hessian at most six more per node (the symmetric second derivatives), each a new program the reader bounds by the same node cap; a derived program past it is refused by name, and that function has no Hessian (its bounds fall back to sampling, as section 7.3 says).
- **Where the derived programs are made:** in the session's worker, by the same front end that reads the graph, right after lowering. The Jacobian and Hessian programs cross to the engine-thread module with the function, each checked on receipt against the node cap, so that module evaluates programs and derives none. This keeps CS-1904 A's terms for a module on the engine's thread ("no parser", "twice-checked programs") whether the reference-frame graph shares the executor's module or has its own; the cost is three programs crossing for each direction (the function, its Jacobian, its Hessian) instead of one. Deriving them on the engine's thread would add a tree-to-tree pass there, which isn't a parser but is code CS-1904 A's module doesn't need. _A call (reversible)._

## 5. The container and the version

### 5.1 The options

- **A. A minimal glTF asset.** `asset.version: "2.0"`, `extensionsUsed: ["KHR_interactivity", "BENTLEY_curvilinear_function"]`, the root `KHR_interactivity` object with one graph (or two: forward and inverse), and the function's description in a `BENTLEY_curvilinear_function` object in the forward graph's `extensions`. No scene, nodes or buffers. As JSON (`.gltf`) or binary (`.glb`).
  - What it gives: the graph sits in its own home, so KHR's schemas validate it as it is, a glTF tool opens it, and a model or a tileset's content can carry its own function next to its geometry later, with no new container. Authoring tools that write `KHR_interactivity` write the graph; only the extension object is ours.
  - Costs: about ten lines of wrapper; a behavior-graph viewer that opens it runs nothing (the graph has no event nodes), which is harmless. The extension's name and shape are a published format.
- **B. The bare graph object.** One element of `graphs`, as a JSON document of our own, with our description beside it in a wrapper we define.
  - What it gives: the smallest file.
  - Costs: it isn't a glTF, so no tool opens it as one, and our wrapper is a format of our own anyway. Schema checks need our own schema around KHR's `graph.schema.json`. A function that later travels in content needs A's form as well, so two forms.
- **C. Both:** A for files, B for in-memory calls. This is A, with the observation that the API takes the graph object (section 9), which is A's graph element. It adds no third form.

**Recommended: A**, with the API taking the same graph object in memory (C's observation), so there is one form on disk and its graph element in memory.

### 5.2 The extension object

A sketch, not a format:

```json
"extensions": {
  "BENTLEY_curvilinear_function": {
    "id": "example.lensDistortion",
    "version": "1.2.0",
    "point": 0,
    "time": 3,
    "parameters": {
      "k1": { "variable": 1, "default": 0.0, "separable": true, "identity": 0.0 },
      "k2": { "variable": 2, "default": 0.0, "separable": true, "identity": 0.0 }
    },
    "outputs": { "point": { "node": 41, "socket": "value" } },
    "inverse": 1,
    "accuracy": 0.001
  }
}
```

- `point`, `time` and each parameter name a variable by index; `outputs.point` names the node and socket whose value is the mapped point; `inverse` names another graph of the same asset, with the same roles.
- **Why outputs live here:** KHR has no output for a data subgraph (section 3). The alternative is a fixed flow pattern (`event/onStart` into `variable/set` on output variables), which brings flow nodes into a reader built to refuse them. An extension object on the graph is invisible to a behavior-graph viewer, and the spec lets any glTF property carry one.
- **Name:** `BENTLEY_curvilinear_function` is this note's proposal; the name is published with the format, so it is in decision 13.2.

### 5.3 How a function names its version

Two different versions, kept apart:

- **The format's version:** glTF's practice is that an extension's name names its format, and a breaking change is a new extension (`…_function2`), not a field. The reader refuses an unknown extension name, so a newer format meets a clear refusal, never a misread. _Design._
- **The function's own version:** `id` (what the function is; today's `CurvilinearSpec.id`, which keys a route's shape) and `version` (the author's, for people: a changelog, a support question). Neither is trusted for caching.
- **The cache key is the runtime's own:** a hash of the canonical graph after reading (node order as given, inline values as binary64 bits, the extension object minus `version`). Two files with the same hash are one function; a changed coefficient with an unchanged `version` is still a new function. 2.0's route compiler keys pipelines the same way, by the IR's shape (`shapeKey`, `ir/builder.ts`), with parameter values as uniforms. _Design._

## 6. Bounded iteration

The math nodes have no loops, and loops in KHR are flow nodes that write state (section 3). Curvilinear functions need bounded iteration: the geodetic foot point (five Newton steps), inverse projections, a lens model's undistortion.

- **A. Fixed unrolling in the file.** The author's tool (or 2.0's sugar, section 9) writes N copies of the step. No extension; every KHR tool reads the graph.
  - Costs: the file grows linearly in N (the foot point: the iteration's 175 nodes in KHR terms, about 145 where the file shares subexpressions, plus about 35 for the setup and the final normal; the order of the parser's own unrolled IR today); the reader's node cap (section 4.3) bounds it. Interval bounds over many unrolled steps swell, as `transform-graph.md` measured for the foot point (J over a 100 m box: [−3, 9] for a true 5.1), but that is true of any form that iterates, including today's.
- **B. A `BENTLEY_` iterate operation.** A declaration (for example `bentley/iterate`) with a constant `count` in its configuration and a body graph named by index, whose inputs and outputs are the loop state. The reader unrolls it into the IR, so every pass still sees straight-line code.
  - Costs: a published operation with its own specification and schema; a structure KHR doesn't have (a graph called from a graph); behavior-graph viewers see a no-op. It saves file size only.
- **C. A restricted pattern of `flow/for` and `variable/set`.** Costs: flow nodes and mutable state in the reader, a pattern matcher for imperative code, and a door to the Turing-complete part of the spec. Against CS-59's refusal of flow nodes.

Never allowed under any option: a loop whose count depends on data, or one that runs until a tolerance is met. A fixed count is what AGENTS.md's GPU safety rules ask of every shader loop (bounded by a constant, with an early `break`), and what every writer's output keeps by construction (wgsl-input.md, section 10).

**The call: A** (section 12, reversible). It needs no new format, it is what 2.0's parser already does internally, and the node cap bounds it. It publishes nothing: an unrolled graph is plain `KHR_interactivity`, so it isn't a decision for the owner, and B can be added later as a new operation without changing a file written under A. B is a published operation, so it would go to the owner, and is worth asking for only if a real function's unrolled graph is shown to hurt (file size or read time), with its node count in hand.

## 7. One IR

### 7.1 Where functions lower

`transform-graph.md` records the owner's interest, on 2026-11-11, in "an IR shared by the curvilinear map functions, the 3D Tiles styling language and other styling languages for vectors and geometry" (its decision 3, in its own words, not the owner's). The runtime's one IR is its private style tree (CS-1850, CS-1458 A). So: the function reader is a front end like the style front ends, it lowers a graph to the tree, and the runtime's reference-frame graph evaluates application edges through the tree's evaluator. _Design, under 13.1 A._

The alternative, a separate small IR in the frames crate for functions, is two IRs with two sets of formulas to keep in agreement, against that interest. Not recommended.

### 7.2 What the tree needs

| Need | Why | Where it comes from | Size of the port |
| --- | --- | --- | --- |
| Forward-mode autodiff as a tree-to-tree pass: a Jacobian as one pass per input lane, a Hessian forward over forward | J for normals, distortion, σ propagation (Σ_out = J Σ Jᵀ) and Newton inverses; H for chord error, tessellation and Taylor bounds (`transform-graph.md`) | `ir/ad.ts`, with KHR's composites (`clamp`, `mix`, `smoothStep`, `saturate`) differentiated through their definitions | 492 lines of TypeScript |
| Kinks and steps | A function with `abs`, `min`, `max` has a kink (bounds take the mean-value form); one with `floor` or a data-dependent `select` has a step (bounds refused) | `ir/kinks.ts` | 85 lines |
| Interval evaluation, with breakpoint splitting | Selection bounds and refusals over parameter ranges | `ir/interval.ts` | 885 lines |
| First-order Taylor models | Bounds over a box that don't swell with the box (F(c) + J(c)·δ + a Hessian remainder) | `ir/taylor.ts` | 512 lines |
| Matrix and quaternion ops | KHR has them; the tree doesn't | Lowered at read time (section 4.1), so the tree needs none | None |
| A point rate | A function's point varies per element; its parameters and time are uniform | The tree's rates (uniform, feature, vertex), with CS-1416's abstract element rate when it lands | Small |
| `expm1`, `log1p`, `hypot` | Already in the tree (`src/ops.rs`); used by 2.0's built-ins | Exists | None |

About 2,000 lines of TypeScript, each pass an interpretation of one structure, as in 2.0's `ir/`. Each pass's output is checked against 2.0's on the shared record (section 8).

### 7.3 What the bounds can and can't say

`transform-graph.md` ("Queries through routes") records that first-order Taylor bounds are within 1.1× of sampling for a twist up to 10 km boxes and a lens up to 10 m, but 5× to 28× sampling's radius for exaggeration and UTM at 100 m to 10 km, and refused at 100 km, because the unrolled foot point's intervals swell. So selection keeps sampling in 2.0 (`curvilinearBounds.ts`, `tileCurvilinearMap.ts`), and the runtime's tree inherits the same limit. Interval Hessians over geodetic functions need affine arithmetic to be useful; that is later work, not this design. Accuracy statements through a function use J at a point, which has no such swell.

### 7.4 Where the evaluation runs

- **In the runtime's graph, on the caller's thread** (CS-1924 A): an application edge is evaluated by the tree's binary64 evaluator. A batched transform of N points (`frames-graph-in-cesium-runtime.md`, section 5.1) is one column of N, which the column evaluator already takes. A single point is a column of one; its overhead against a scalar evaluator is _can't tell_ until measured, and the tick's anchor placement crosses no curvilinear edge in the common case (that note, section 5.4).
- **The reader runs in the session's worker**, with the other front ends, not on the engine's thread (section 11), and so do the Jacobian and Hessian derivations (section 4.3). What crosses to the graph's module is the lowered, checked function and its derived programs in the runtime's private form, as a styling program crosses to the executor (styling-pipeline.md, section 3.2). Its private form is a design call; it is never a format anyone else reads.

## 8. 2.0's reader, and agreement with the runtime

### 8.1 The TypeScript reader

- **What:** a reader of the same container (section 5) into the route compiler's IR (`packages/core/src/ir/`), in `packages/core/src/transform/` beside `parse.ts`. Its output is a `Program` the route compiler takes exactly as it takes `parseTransform`'s today, so routes, fused WGSL, the df64 center pass, Taylor bounds and tessellation need no change. _Design._
- **Why it is small:** 2.0's IR already uses KHR's op names, types and formulas (section 3). The reader maps declarations to ops, `variable/get` to inputs by role, lowers matrices and `switch`, and refuses the rest, as the runtime's reader does (section 4.1).
- **Loaded on demand,** behind `transform/lazyIr.ts` (CS-794), so a view with no curvilinear map loads none of it.
- **Why 2.0 reads the graph itself, rather than asking the runtime for its tree:** the tree is private (CS-1458 A), and the route compiler stays TypeScript (CS-1535 C). 2.0 needs the IR on the engine's thread, synchronously, when a route compiles; the runtime's reader is in the worker.

### 8.2 The shared vector record

CS-1825's pattern (`cesium-runtime/crates/math`, its records in `crates/math/vectors/`, and `cesium-runtime/scripts/math-vectors.mjs`, all in this repository):

- **The record** lives beside the runtime's crate in this repository, under `cesium-runtime/`, as the math crate's do: a set of graphs (every built-in kind written as a graph, the gallery's application functions, and hostile and edge cases), with, per graph, the points and parameter values asked, and the runtime's answers: the mapped point, J, H, interval bounds over stated boxes, or the refusal (node index and reason).
- **The runtime's test** writes and checks it for the native build; the WebAssembly build is checked as CS-1825's is.
- **2.0's test** (`test/curvilinearRecord.test.ts`, a name for its item) reads the same graphs with the TypeScript reader, evaluates them with 2.0's IR, and checks each answer within the bounds below. Refusals must match exactly.
- **Today's JavaScript functions,** if 13.4 A keeps them, are checked against their own written graphs the same way. A function that uses `expm1` or `log1p` differs from its written graph by the guarded formula's error (section 9), so its rows carry that bound, not bit-for-bit agreement.
- **The built-in kinds' reference:** CS-1932's hand-written forms in the runtime (each kind with its Jacobian and accuracy, ported and checked against 2.0's transform-graph CPU forms, over CS-1827's projections, which are tested against PROJ) are the reference for the built-ins. Item 5's graphs of the same kinds are checked against them on this record within section 8.3's bounds; they are what the executor runs and what 2.0's reader is tested on, never the reference. One reference per kind, which doesn't wait on the tree's autodiff (item 1). _A call (reversible)._

### 8.3 Tolerances

Each bound is a starting point, set from the record's measured spread and stated in the test (as `frames-graph-in-cesium-runtime.md`, section 7.2, does). A relative bound r has an absolute floor, so values near zero pass: two answers a and b agree when |a − b| ≤ max(r · max(|a|, |b|), f), where the floor f is r times the largest magnitude in the same answer (the Jacobian's largest entry; the larger end of the widest interval in the box), and 10⁻⁹ m for σ. Without it, a Jacobian entry that is 0 on one side and 10⁻¹⁷ on the other fails.

| What | The runtime's CPU against 2.0's CPU | The runtime's CPU against what 2.0 draws |
| --- | --- | --- |
| Refusals (which graph, which node, which reason) | Exactly the same | Not applicable |
| Graphs of `+ - * /` and `sqrt` only (affine runs, exaggeration, offsets) | Bit for bit: both IRs fold constant operands and keep the file's order of operations. 2.0's builder also makes exact rewrites as it builds (`x + 0`, `x − (+0)`, `x · 1`, `x / 1`, `−(−x)`, a `select` with a constant condition or equal arms, an `extract` of a `combine`; `ir/builder.ts`, line 176), which hold for every float64 except that `x + 0` keeps a −0 that evaluating would make +0. The tree makes none of them today, so it must make the same ones for this row to hold | The route compiler's drawn error, unchanged: with the CPU's float64 records, float32's rounding of the center term, 3 × 10⁻⁷ m with the eye 10 m away, 2 × 10⁻⁵ m at 1 km (4 × 10⁻⁵ m for transverse Mercator), 0.0026 m at 100 km (CS-921, `transform-graph.md`) |
| Graphs with transcendentals (`sin`, `atan2`, `exp`, `pow`) | Within a bound: the runtime computes them through pxfm (CS-1414), 2.0 through V8's `Math`. A point at the Earth's radius within about 10⁻⁸ m; a Jacobian entry within 10⁻¹² relative | The CPU-to-CPU bound plus the drawn error above |
| Interval and Taylor bounds | Within 10⁻¹² relative on each end: neither side rounds outward (`ir/interval.ts`'s header), so they agree as computations, and neither is a guaranteed enclosure past the last bit | Not compared: selection's bounds are 2.0's (section 10.3) |
| Accuracy statements (σ) | Within 10⁻⁶ relative: they are stated to a few significant figures | Not applicable |

Where the df64 center pass writes the records (16 or more draws on one route, on a device whose self-test passes), the drawn error is the pass's own, as `transform-graph.md` ("The df64 center pass on the GPU") records; on the Apple M2 the self-test fails and the CPU writes them. The record checks agreement only: both sides can share an error, and neither is the truth. Accuracy is stated per edge, as today.

## 9. Authoring

- **A. Restricted JavaScript as sugar that writes a graph.** Today's API stays: `curvilinear({ forward, inverse?, params })` takes a function, `parseTransform` parses its source to the IR (as today), and a new, narrow writer turns that IR into a KHR graph and its extension object. That graph is what crosses to the runtime. It brings back the writer CS-1538 B dropped, for functions only.
  - Costs: a writer to keep in step with the reader (both are 2.0's code, checked on the record). `hypot(a, b)` has a lossless encoding, `math/length(math/combine2(a, b))`, since KHR defines `math/length` to match IEEE-754's hypot (S1, L1503) and both IRs evaluate it as hypot (section 3). Only `expm1` and `log1p` have no node, so the writer writes them as guarded formulas built from `select`, `eq`, `isInf`, `exp`, `log` and arithmetic (below), or as `BENTLEY_` operations (more published names).
  - **The guarded formulas** (Kahan's form), the default: `expm1(x)` as `u = exp(x)`; `u == 1 ? x : (u − 1) · (x / log(u))`, with `u − 1 == −1` giving −1 and an infinite `u` giving `u`. `log1p(x)` as `u = 1 + x`; `u == 1 ? x : log(u) · (x / (u − 1))`, with an infinite `u` giving `u`. The quotient goes first so no product overflows near the top of the range (`(u − 1) · x / log(u)` overflows for x above about 709). The naive forms, `exp(x) − 1` and `log(1 + x)`, lose every digit near zero (both return 0 for x near 10⁻¹⁶). A quick Node check on 2026-12-05 (an accuracy probe, not timing, not a Dyno run) compared the guarded forms with V8's `Math.expm1` and `Math.log1p` over 2,000,000 samples, log-spaced in magnitude from 10⁻³⁰⁰ to about 1.8 × 10¹⁰, both signs (`expm1` below 709.78, where it overflows; `log1p` above −1): they agreed within 2 ulps, and gave the same values at 0, −0, ±∞, NaN, −1, 10³⁰⁸ (`log1p`) and the overflow edge of `expm1`. That is agreement with V8's functions, not their accuracy; the record states the bound it sees.
  - What it keeps: every existing function, the gallery's examples and the handbook's "Your own map as restricted JavaScript" section; CSP-safe, as today.
- **B. A builder API.** Typed calls that build the graph node by node (`f.mul(p.x, k)`). 2.0's `Builder` (`ir/builder.ts`) is this, internally.
  - Costs: a new public API surface to review and keep; verbose for real functions; the function's text is no longer something a person reads as math. It is the only option a native host could use too, through a C or Rust builder, but a native host can write JSON just as well.
- **C. Tools only.** Applications hand files (section 5) written by tools that author `KHR_interactivity`, or by hand.
  - Costs: today's API and its users change; an application developer needs a tool for a two-line map. Which tools write math-only graphs well today: _can't tell_; not surveyed.

Under every option the reader takes files from tools as they are, so C's path is always open.

**Recommended: A.** It keeps the one-line authoring that motivated decision 1 of 2026-11-11, it is the parser 2.0 already has, and the writer's output is checked by the same record as everything else. `hypot` is written losslessly as `math/length`; `expm1` and `log1p` are written as the guarded formulas by default, with the record showing where that matters; `BENTLEY_` operations for them are asked only if a real function needs the last ulps.

## 10. The GPU split

### 10.1 Per-vertex warps stay fused into 2.0's shaders

- **What they are:** a route's affine runs collapsed into matrices, its curvilinear residual on float32 offsets from a float64 center, the per-view eye step and the strength slider, all in one generated function per route shape, in each draw's vertex stage (`transform-graph.md`).
- **Why they stay there:**
  - Moving them into the runtime's executor would add a compute pass that writes warped positions for every vertex of every warped draw, each tick the route's parameters move: a second position buffer per draw, its memory and bandwidth, and a dependency between the executor's submission and every draw that reads it.
  - It would split what 2.0 fuses today (affine runs, residual, eye step, tessellation's subdivision) across two programs, one of them an interpreter.
  - The fused function is 2.0's own WGSL, written by 2.0's route compiler from a graph 2.0 read: no shader code crosses from the runtime to a renderer (CS-1778), and the runtime makes no shader from content ("Runtime drives GPU"). Where that graph may come from is section 11's question: from content, 2.0's route compiler would make a shader from it.
  - `tile-pipeline-in-cesium-runtime.md` (section 4) already keeps "curvilinear warps" with each renderer, as view-dependent drawing.
- **For another viewer:** a viewer with no route compiler draws a warped scene only through what the runtime hands it as data (CS-1778's renderer-agnostic output, CS-1793). Warped geometry for such a viewer is out of this note's scope; the runtime's graph gives it the CPU answers (picks, measurements, accuracy) either way.

### 10.2 Where the runtime's executor meets a warp

The styling stages compute positions in drawn space: `generate` makes label and symbol anchors, `aggregate` bins elements into screen or ground cells, `collide` tests boxes on screen, `emit` writes billboard and decal records (styling-pipeline.md, section 3.3). For content under a curvilinear node, those positions must go through the same route 2.0 draws, or a label sits away from its feature and clusters bin in the wrong cells. So:

| Work | Where | How | Why |
| --- | --- | --- | --- |
| Anchor placement (a reference frame's place in a root, once a tick) | The runtime's graph, on the CPU | The batched `place()` of CS-1924 A; a route that crosses a curvilinear edge returns its steps | A handful of rows a tick; binary64 |
| Picks, measurements, accuracy through a function | The runtime's graph, on the CPU | The tree's evaluator and its J | One question at a time, binary64 |
| Point batches (N points through a route, on request) | The runtime, on the CPU; the GPU only if a measurement asks | One column of N | Batched transforms are on demand; _can't tell_ whether any reaches a size where the GPU pays |
| Positions inside styling stages (`generate`, `aggregate`, `collide`, `emit`) | The executor, on the GPU | The route's warp lowered to the tree and then to an interpreter program, run as a step before the stage, on float32 offsets from a center the CPU reduces in binary64 and passes as a tick input, as the executor already does for each set's origin (styling-pipeline.md, section 6.5) | Stages run per element per tick on the GPU; the warp must be the one 2.0 draws, within the stated tolerance |
| The same on the CPU path (WebGL 2, hosts that don't share a device) | The runtime's CPU stage forms | The tree's evaluator | The CPU path is the reference (CS-1857) |
| Drawn bounds of tiles under a warp, for selection | 2.0, as today | Sampling (`curvilinearBounds.ts`), fed back to the session as moved volumes per tile | `tile-pipeline-in-cesium-runtime.md`, section 4; Taylor bounds swell for geodetic maps (section 7.3) |
| The df64 center pass | 2.0, as today | `centerConstantsWgsl` | It writes 2.0's draw records |

### 10.3 Fixed kernels per built-in kind, or the interpreter

- **The interpreter for everything, built-ins included** (recommended, a call): every built-in kind is written as a graph (section 8.2's record needs them anyway), lowered like an application function, and run by the one interpreter kernel. No new trusted kernel text per kind; a new kind is data.
- **Fixed kernels per built-in kind:** a WGSL kernel the runtime ships for each kind, faster per element than the interpreter. More trusted code to review, scan and read in Metal output, and still no path for application functions, which must use the interpreter anyway.
- **What limits the interpreter:** its size classes (S 32 ops, M 128, L 512; styling-pipeline.md, section 6.2, starting points for CS-1908). The geodetic foot point's iteration alone is 175 scalar ops as a tree, about 145 as a DAG, plus about 35 for the setup and the final normal (section 3), so geodetic warps need the L class, and their Jacobians, which a stage needs only for oriented billboards and decals on a warped surface, likely exceed it and go to the CPU path, refused by name. Whether that costs anything real: _can't tell_ until CS-1915 measures the interpreter. If it does, CS-1853's order holds: tune the interpreter first (fused op pairs, larger classes), and fixed kernels per kind come back only with a run in hand, as a decision.

### 10.4 How it all agrees

The executor's float32 warp, 2.0's drawn warp and the runtime's binary64 answer differ by stated tolerances only: the executor's against the CPU stage forms by the interpreter's per-op tolerances (CS-1911's conformance, on the record's graphs), 2.0's against the runtime by section 8.3. A label anchored by the executor and a feature drawn by 2.0 differ by the sum, which the conformance test states in meters at the record's points and in pixels for Lab's scenes.

## 11. Trust

- **A function is declarative data, treated as untrusted.** Whoever supplies it (the host's own code, a file the host fetched, or later a model's or tileset's content), it is a graph with no loops, no state and no effects, bounded by construction (section 4.3), and its readers treat it as untrusted input, as styles attached to content are (CS-1850, CS-1671 A). Which sources may supply it is 13.5.
- **The runtime's reader is a front end:** it runs in the session's worker with the others, under CS-1792's rules (sandboxed in WebAssembly in browsers, inside the trust boundary's limits, CS-1188), and is fuzzed under CS-1452 with random and hostile graphs. What reaches the engine-thread module is the lowered, checked function and its derived programs, checked again on receipt, so that module still holds no parser and derives nothing (CS-1904 A, section 4.3).
- **A JSON parser is new third-party code** for the runtime: no workspace crate depends on `serde_json` today (section 3). Taking one (serde_json, or the parser the 3D Tiles and MapLibre front ends will need anyway) goes through CS-1792's review once, for every front end that reads JSON.
- **2.0's TypeScript reader is inside the boundary too.** It reads the same graphs on the engine's thread, synchronously, when a route compiles (section 8.1). Under 13.5 A it parses untrusted content there: outside the session's worker and CS-1792's sandbox for readers of untrusted input, and outside CS-1452's fuzzing, which covers the runtime's Rust readers with cargo-fuzz. So under A it needs the same limits as the runtime's reader (section 4.3, enforced before lowering), the record's hostile graphs as its tests, and fuzzing of its own; or it moves off the engine's thread, which the synchronous compile doesn't allow today. Under B it reads only what the host's API hands it, as `parse.ts` reads an application's functions today.
- **The GPU side, in the runtime:** a function reaches the GPU only as an interpreter program, so it is data to a fixed kernel that is safe for any program (styling-pipeline.md, section 6.3). No shader is made from it.
- **The GPU side, in 2.0:** the route compiler writes WGSL from the function, as it does today from an application's own JavaScript. Its writer bounds every loop by a constant and clamps every index by construction (wgsl-input.md, section 10). What changes is the source. A graph from fetched content or from a model's or tileset's content would reach 2.0's WGSL writer, where today only an application's own code does. That is a shader made from content. **Taking functions from content (13.5 A) reopens "No shader is ever made from a style"** (the owner's "Runtime drives GPU", CS-1853's note) **and the security reason behind CS-1778**, "bringing content sourced shaders into automatically is too much of a security risk to the engines", this time for 2.0's route compiler rather than the runtime. styling-pipeline.md (sections 1 and 6.6, and its decision 3) and CS-1906 make the same point for the runtime: a kernel generated from a declarative style reopens both answers, and CS-1906 asks it as a rule change, contingent on a measurement. Being declarative, bounded and written by 2.0's own writer doesn't settle it: CS-1906's kernels would be just as declarative in origin, bounded and written by the runtime's own writer, and they still reopen both answers. Which sources may supply a function is the owner's (13.5).
- **Limits the runtime enforces** under CS-1792: section 4.3's size and shape limits at read time; the node cap on every derived program (Jacobian, Hessian); a constant cap on Newton iterations for a route's inverse where the function gives none; per-call work bounded by points × nodes; and every refusal named by node index, never a silent NaN.

## 12. Calls this note makes (reversible)

Checked with `hitld rights who` (decider: system) and `hitld precedent match` (no candidates) on 2026-12-05:

- The reader refuses an unsupported operation by node index rather than demoting it to the spec's no-op (section 4.1).
- Matrix and quaternion ops are lowered at read time, so neither IR grows matrix types (section 4.1).
- The reader's starting limits: 1 MiB, 4,096 nodes after unrolling, 64 variables, 256 declarations (section 4.3).
- The runtime's reader runs in the session's worker; the lowered function crosses to the graph's module in the runtime's private form, checked twice (section 7.4).
- The Jacobian and Hessian programs are derived in the worker and cross with the function, so the engine-thread module derives nothing (section 4.3).
- Bounded iteration is fixed unrolling in the file, with no extension (section 6, 13.3). It publishes nothing, so it is a call, not a decision; a `BENTLEY_` iterate operation would be one.
- CS-1932's hand-written forms are the built-ins' reference; item 5's graphs are checked against them (section 8.2).
- The cache key is a hash of the canonical graph, never the author's version (section 5.3).
- The executor runs built-in kinds and application functions through the interpreter, with no fixed kernel per kind (section 10.3).
- 2.0's reader lives beside `parse.ts` and loads behind `lazyIr.ts` (section 8.1).

## 13. Decisions for the owner

Four decisions, 13.1, 13.2, 13.4 and 13.5; 13.3 is kept as a heading, so the numbers don't move, and records a call. Each decision is written so the main session can file it as it stands: kind `decision`, `decider: owner`, project CS-1648. Each was checked with `hitld rights who` and `hitld precedent match` on 2026-12-05: the decider is the owner on the basis each names, with no precedent candidates.

### 13.1 Does cesium-runtime's reference-frame graph carry non-rigid edges, and does it take application functions? (CS-1926, restated)

**Question.** CS-1926 asked how far the runtime's graph goes. With KHR as the form for application functions, should the runtime read them, lower them to its one IR (the style tree, grown with autodiff, intervals and Taylor models) and evaluate them on the CPU for every viewer, or should they stay a viewer's edge? Basis: blast radius (it decides whether `transform-graph.md`'s one graph spans the runtime and 2.0) and security (a new reader of untrusted input and a JSON crate under CS-1792). Source: this note, sections 3, 7 and 11.

**Options and their costs:**

- A. **Built-ins, then application functions, in the runtime.** CS-1932's built-in kinds as non-rigid CPU edges first; then application functions as KHR graphs, read by CS-59's reader brought forward, lowered to the tree, evaluated with forward-mode Jacobians; picks, measurements and accuracy through them for every viewer. 2.0 keeps drawing them through its own reader (section 8). Costs: the tree's autodiff, interval and Taylor passes (about 2,000 lines to port, section 7.2); the reader and its fuzzing; a JSON crate's review; a shared record to keep 2.0's reader in agreement; a route answer that isn't always a matrix (as CS-1926's B already had).
- B. **CS-1926's B as it stood:** built-in kinds as CPU edges in the runtime; an application function stays a viewer's edge, which a route returns as a step for its viewer to evaluate. Costs: every other viewer that wants picks or measurements through an application function writes its own evaluator, now of KHR graphs; the graph's answers aren't complete for routes through such an edge.
- C. **Rigid and affine edges only** (CS-1926's A): curvilinear maps stay wholly 2.0's, layered over the runtime's graph. Costs: each viewer writes the built-in maps again; CS-1932 is dropped.

**Recommended: A**, staged: CS-1932's built-ins first, which A and B share and which wait on this answer and on CS-1929 (the graph) and CS-1827 (the projections); application functions when CS-59's reader and the tree's autodiff land. The old option C's main cost, a second compiler for 2.0's JavaScript subset in the runtime, is gone: the runtime reads a neutral form it already planned a reader for (CS-1538 B), into the IR the owner asked to share. B leaves every other viewer an evaluator to write. C gives up one implementation of the built-ins.

### 13.2 What container carries an application function, and how does it name its version?

**Question.** A file format for application functions, and a published `BENTLEY_` name. Basis: one-way door and public commitment (a format others will write, a published extension name). Source: section 5.

**Options and their costs:**

- A. **A minimal glTF asset** whose forward graph carries a `BENTLEY_curvilinear_function` extension object (inputs by role, outputs, parameters, inverse, accuracy, id, version); in memory, the same graph object. The format's version is the extension's name; the function's own `id` and `version` are for people; the cache key is the runtime's hash. Costs: a published extension name and shape; about ten lines of wrapper per file.
- B. **The bare graph object** in a JSON wrapper of our own. Costs: a format of our own that no glTF tool opens; a second form once functions travel in content.
- C. **A's file form without an extension:** roles by variable `name`, outputs by a fixed `event/onStart` and `variable/set` pattern. Costs: variable names "are not used for graph execution" in the spec, so the meaning rests on a convention; flow nodes in the reader.

**Recommended: A.** One form on disk, validated by KHR's own schemas, openable by any glTF tool, and ready for functions carried in content. B is a format of our own anyway. C leans on what the spec says isn't for execution.

### 13.3 Bounded iteration: a call, not a decision

Fixed unrolling in the file (section 6, option A) is this note's call (section 12, reversible): it adds no extension and publishes nothing, so a file written under it is plain `KHR_interactivity`, and the node cap bounds it (the five-step foot point's iteration is 175 nodes as a tree). A `BENTLEY_` iterate operation (section 6, option B) would publish an operation and a schema, so it would come to the owner as a public commitment, and only if a real function's unrolled graph is shown to hurt, with its node count in hand. A restricted `flow/for` pattern (option C) stays out, against CS-59's refusal of flow nodes.

### 13.4 How do applications author functions?

**Question.** Restricted JavaScript (decision 1 of 2026-11-11) was the form; KHR is now. Does the JavaScript stay as sugar that writes a graph? Basis: public commitment (the API applications write in) and rule change (option A narrowly reverses CS-1538 B's drop of the writer). Source: section 9.

**Options and their costs:**

- A. **Restricted JavaScript as sugar:** today's API, parsed as today, written to a KHR graph by a narrow writer for functions only. Costs: a writer to keep in step; `hypot` is written losslessly as `math/length`, but `expm1` and `log1p` have no node and are written as guarded formulas over `exp` and `log` (within 2 ulps of V8's in a quick check, section 9) or as `BENTLEY_` operations, with the record showing any difference.
- B. **A builder API** (typed calls that build the graph). Costs: a new public API; verbose functions.
- C. **Tools only** (files). Costs: today's API and its users change; small maps need a tool.

**Recommended: A.** Files from tools are read under every option.

### 13.5 Are application functions content, accepted from any source?

**Question.** Is an application function treated as untrusted declarative content (like a style attached to content), read by the runtime's front end in its worker and drawn by 2.0's route compiler from any source, including fetched files and, later, content? Today only an application's own JavaScript reaches 2.0's WGSL writer. Taking functions from content means 2.0 makes a shader from content, which reopens "No shader is ever made from a style" (the owner's "Runtime drives GPU") and the security reason behind CS-1778 ("bringing content sourced shaders into automatically is too much of a security risk to the engines"), this time for 2.0's route compiler. Basis: security (a trust boundary: graphs from content reaching 2.0's WGSL writer, 2.0's TypeScript reader on the engine's thread and the runtime's reader) and rule change (option A reopens two of the owner's answers). The parallel is CS-1906, which asks the same of a kernel the runtime would generate from a style, as a rule change; related is wgsl-input.md, section 4.6 (shader trust for fetched content, carried from the fetch provider to the sink), which would say which fetched content counts as the host's. Source: section 11.

**Options and their costs:**

- A. **Content, from any source:** untrusted, bounded by construction (section 4.3), fuzzed, read in the worker; 2.0's route compiler writes WGSL from it as it does from an application's JavaScript today, with every loop bounded by a constant and every index clamped. Costs: a shader made from content, which reopens "No shader is ever made from a style" and CS-1778's reason for 2.0's route compiler; the safety rests on the writer's bounds and the readers' limits, and for the runtime styling-pipeline.md and CS-1906 hold that a bounded writer working from checked programs still reopens both answers. 2.0's TypeScript reader parses content on the engine's thread, outside CS-1792's worker sandbox and CS-1452's fuzzing, so it needs its own limits, hostile tests and fuzzing (section 11).
- B. **The host's only:** the runtime and 2.0 accept a function only through the host's API call (the host may load it from any file it chooses), never from content directly. Costs: a model or tileset can't carry its own warp until this is asked again.
- C. **Content, but never to a shader writer:** functions from content run only on the CPU and through the runtime's interpreter, and 2.0 draws such content through a fitted map (today's fallback for functions the compiler can't take). Costs: fitted maps are approximate and cost a fit per draw; two drawing paths.

**Recommended: A**, staged as B until a content inlet exists: the classification and the limits are A's from the start, and the first release takes functions only through the host's API, because nothing carries them in content yet. The step from B to A is the rule change above, and is asked again, with CS-1906's answer and section 4.6's trust design in hand, before any content inlet carries a function.

## 14. Build items, and notes for existing items

### 14.1 New items, for the main session to file

| # | Kind | Parent | Title | Needs |
| --- | --- | --- | --- | --- |
| 1 | work | CS-1648 | The style tree's forward-mode autodiff (Jacobians and Hessians as programs), kinks and steps, interval evaluation and first-order Taylor models, ported from 2.0's ir/ad.ts, kinks.ts, interval.ts and taylor.ts, checked against them on a vector record | decision 13.1 |
| 2 | work | CS-1648 | Application curvilinear functions as edges in cesium-runtime's reference-frame graph: evaluated through the style tree with their Jacobians and accuracy, Newton inverses with a constant iteration cap, refusals by node index | item 1, CS-59 (rescoped), CS-1929, CS-1932, decision 13.1 |
| 3 | work | CS-17 | 2.0's KHR_interactivity function reader into the route compiler's IR, beside parse.ts and behind lazyIr.ts, with the reader's limits of section 4.3; under decision 13.1 A or B, checked against cesium-runtime's reader on the shared curvilinear record; done when the handbook's Transform graph tab says how a function can be given as a graph | decisions 13.1 and 13.2; CS-59 (rescoped) under 13.1 A or B |
| 4 | work | CS-17 | The narrow KHR_interactivity writer for application functions: restricted JavaScript parsed to the IR and written as a graph with its extension object (hypot as math/length, expm1 and log1p as guarded formulas), checked on the shared record | item 3, decisions 13.2 and 13.4 |
| 5 | work | CS-1648 | The built-in curvilinear kinds written as KHR_interactivity graphs: the shared record's graphs, checked against CS-1932's hand-written forms, and the interpreter programs the executor runs for warped content | CS-59 (rescoped), CS-1908, CS-1932, decisions 13.1 and 13.2 |

Item 5 can come before items 1 and 2: it needs the reader, the program format (CS-1908) and CS-1932's forms to check against, not the tree's autodiff. Its programs run on the GPU only once CS-1911's interpreter exists, whose conformance vectors take them (section 14.2); CS-1911 isn't a need, since the graphs and programs are checked on the CPU first.

Under decision 13.1 B, items 1 and 2 are dropped and items 3 to 5 remain: 2.0 still reads graphs, and the runtime still reads them for the executor's warps (section 10.2). Under C, the runtime evaluates no curvilinear map, so items 1, 2 and 5 are dropped with CS-1932, and so is CS-59's rescope for functions. Item 3 stays, since KHR is the form either way, but with no runtime reader to agree with: its record check falls away, and it is checked against `parse.ts`'s IR of the same functions, written as graphs, instead. Warped positions inside styling stages (section 10.2) then have no runtime form, which goes back to CS-1907's stage catalog as a question. Under 13.4 B or C, item 4 becomes a builder API or is dropped.

### 14.2 Notes for existing items (this branch edits none of them)

- **CS-59, brought forward and rescoped** (it is the reader this design needs): from "a glTF's math and type nodes lower to the private tree, later" to "application curvilinear functions in the container of decision 13.2: the reader of section 4 (math and type nodes, matrix lowering, refusal by node index, the limits of section 4.3), the extension object's roles and outputs, the canonical hash of section 5.3, in the session's worker, fuzzed under CS-1452, with the shared record's graphs as its tests". Its needs become CS-1643 (done) and decision 13.2; CS-1459 is done. It moves from CS-10 (committed into CS-1771, styling's later work, for alpha.1) to CS-1648, and its wait ends when 13.1 is answered A or B. CS-60's array variables stay out until a function needs tables (section 4.2).
- **CS-1926:** replaced by decision 13.1, or restated with 13.1's options in its body.
- **CS-1932:** it waits on 13.1 (A or B) as well as on its needs CS-1929 (the graph) and CS-1827 (the projections). Under 13.1 A, its done-when's second bullet ("a route returns an application function's edge as a step for its viewer") holds only until item 2 lands, when the runtime evaluates that edge itself. Its hand-written forms are the built-ins' reference, and item 5's graphs are checked against them (section 8.2).
- **CS-1452** (fuzzing the runtime's parsers): under 13.1 A or B, its cargo-fuzz targets grow the function reader (section 4), seeded from the shared record's hostile graphs, with the section 4.3 limits as properties: every input is refused by node index or read within the caps. 2.0's TypeScript reader isn't in its reach (section 11).
- **CS-1907** (the stage catalog): a stage's inputs include a route's warp as a program, run before `generate`, `aggregate`, `collide` and `emit` for content under a curvilinear node (section 10.2).
- **CS-1911** (the interpreter): its conformance vectors include the built-ins' graphs from item 5, at the size classes they need.
- **CS-1909 or a new review item:** the JSON crate the reader takes, reviewed under CS-1792 once for every JSON front end (section 11).

## 15. Sources

- **S1.** Khronos Group, "glTF 2.0 Interactivity Extension Specification" (`KHR_interactivity`, `Specification.adoc`), https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_interactivity/Specification.adoc, status "Complete, Ratified by the Khronos Group"; the extension's last change on main is `a7963af6dc` (2026-10-19, "Fix example & animation typos"). Read 2026-12-05. Line numbers (L…) are in that file at that commit.
- **S2.** The extension's JSON schemas, https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_interactivity/schema (`graph.schema.json`, `glTF.KHR_interactivity.schema.json`), at the same commit. Read 2026-12-05.
- **S3.** glTF pull request 2637, "Update extensions registry", merged 2026-08-30, which moved the extension to the ratified list (https://github.com/KhronosGroup/glTF/pull/2637). Its merge date read 2026-12-05.

## 16. Not decided here

- **The four decisions** of section 13 (13.1, 13.2, 13.4 and 13.5), and a `BENTLEY_` iterate operation if one is ever asked (13.3).
- **CS-1932's built-in kinds as CPU edges:** common to 13.1 A and B, and waiting on that answer, CS-1929 and CS-1827.
- **Whether a shader may be made from content:** 13.5's rule change, for 2.0's route compiler, beside CS-1906's for the runtime.
- **CS-1904's, CS-1905's and CS-1778's answers:** unchanged. Nothing here moves the executor, the device or what reaches a renderer's shaders.
- **Moving the route compiler into the runtime** (CS-1535 C): asked again on its own terms; this note keeps it TypeScript.
- **Tables in functions** (CS-56, CS-60): no form in KHR yet (section 4.2).
- **Affine arithmetic** for geodetic bounds (section 7.3).
- **Warped geometry for a viewer with no route compiler** (section 10.1): CS-1793's renderer-agnostic output.
- **Which authoring tools write math-only graphs:** not surveyed.
- **Any measurement:** the interpreter's cost for warps is CS-1915's; a single-point column's overhead is _can't tell_.
- **The handbook:** its Transform graph tab describes today's restricted JavaScript, which stays true until 13.4 and item 3 land; item 3 updates it.
