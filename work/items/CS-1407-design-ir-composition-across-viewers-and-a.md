---
id: CS-1407
title: "Design: IR composition across viewers and a tiling pipeline: abstract rates, baked and live parts, named outputs, one budget per draw"
kind: work
state: dropped
reason: "Closed on the owner's word (2026-11-28): CS-1458 makes Cesium IR a private lowering, so this design for a public IR's composition doesn't merge. CS-1459 carries forward its rates, baked and live parts, named outputs and per-draw budget, reading branch hitld/CS-1407-ir-composition."
created: 2026-11-25
project: CS-190
needs: [CS-1400]
---

> **Committed by the owner (2026-11-25): "yep, lets do that design".** It came from a discussion of CS-1205's StyleOutputs reservation. The owner asked what gives users of the engine and the shared styling runtime the right flexibility for custom shaders and styling languages, and asked that Cesium IR also serve as the input to a composable tiling pipeline. Under CS-1400, user Slang and WGSL reach the engine only through Cesium IR, so every custom stage is IR and can travel anywhere IR does.

## What the discussion settled

- **Named outputs, never stage slots.** WebGPU passes at most 16 four-float values between a shader's vertex and fragment stages, and the engine's own surface shader uses 13 of them (`CustomShader.ts`, about lines 195-202). A contract that names slots binds every consumer to one viewer's pipeline; a tiling pipeline has no stages at all. The IR and the plan format name outputs with rates, and each consumer chooses its own transport.
- **Per-feature values live in per-feature columns, read by feature ID.** That's a storage buffer on WebGPU and a texture lookup on WebGL 2, as 1.x's batch-table texture works. A style's color, opacity, show and size then take nothing from the between-stage budget. A tiling pipeline writes the same columns into a tile's feature tables.
- **Push as much as possible into IR.** Only IR runs in the viewer, on WebGL 2, on the CPU, in other viewers of the runtime and in a tiling pipeline.

## Done when

A design note (in `docs/design/styling-runtime.md`, or one it links to, with `core-ir.md` amended where it changes) says, each point checked against today's code:

1. **Abstract rates.** The IR's rates are uniform, per feature, per element (vertex or point) and per sample. A viewer maps them onto its pipeline stages, and a tiling pipeline onto its loops. Today's `ir/rates.ts` vocabulary (uniform, feature, vertex, fragment) becomes one viewer's mapping.
2. **Split by input availability (partial evaluation).** A program declares its inputs, and the viewer inputs are already declared (styling-runtime.md, section 4.3). Whatever reads no viewer-only input can be evaluated ahead of time and baked. The rest is a smaller residual program for the viewer. The same style then runs all live, mostly baked, or anywhere between, with no second language.
3. **Named outputs mapped by each consumer.** The plan format carries named, typed outputs with rates and no locations. The note says how a viewer chooses its transport: per-feature columns, packed values between stages, or recomputation in the fragment stage.
4. **Custom stages as IR.** A custom shader is an IR stage after the style. It reads `StyleOutputs` as typed inputs, declares any other inputs by name (a per-feature column, an attribute, a uniform, a viewer input), and writes `MaterialOutput`. How a value arrived is invisible to it.
5. **One between-stage budget, allocated per draw.** The compiler fills it from what a draw uses. When the budget runs out, it first moves values to a cheaper transport, and then fails with a message that names what didn't fit. Nothing is reserved globally.
6. **Exact, reproducible semantics, and provenance.** The Rust runtime's evaluator is the reference, and the conformance vectors define each operation (±0, NaN, float32 against float64). A baked result records the IR version, the program's hash and its inputs' versions, so it can be invalidated and reproduced.
7. **Time as declared inputs** (the owner's CS-1247, 2026-11-25): phase over a declared period and elapsed time since a declared start, each computed in float64 on the CPU per tick. User shaders and styles see no absolute time.
8. **Where data stages fit.** How CS-1345's data stages and this composition meet: a tiling stage is a data stage.

It lists, for the main session to file:

- a spike measuring whether a visibility-buffer path frees most of the engine's own 13 between-stage values;
- the WebGL 2 path for per-feature columns;
- the bake-provenance format;
- changes to CS-1108 (per-feature state), CS-1206 (viewer inputs) and the plan format.

## Not covered here

- CS-1205's change, which lands in its own round: names, types and composition order stay pinned, and the fixed 6-float reservation goes.
- Writing the code.
