---
id: CS-1462
title: Is Slang the expressive styling language, and how do its discrete results reach the CPU?
kind: decision
state: done
created: 2026-11-27
project: CS-10
decider: owner
answer: A
answered_at: 2026-11-28T04:26:21.210Z
answered_via: main-session
answered_by: owner
---

## Question

Under CS-1458, cesium-runtime takes several styling languages. Is Slang the expressive one, replacing CS-1140's "an experimental language of our own"? And how do a Slang style's discrete results (show, filter, class) reach the CPU, where picks, labels, culling and queries need them without a GPU readback?

Raised by the owner on 2026-11-28, in the main session: "and probably want to use .slang as the styling language, too".

## Options and recommendation

Slang suits styling: a style is a type implementing an interface (`show()`, `color()`, `width()`), modules and generics share code, and attributes declare controls as CustomShader's already do. The simpler front ends (3D Tiles styling, MapLibre expressions, shapefile layers) still lower into cesium-runtime's private Rust tree. The options are for the CPU half:

- A. Interpret on the CPU, for a pure subset. The style's WGSL is parsed by the naga the engine already loads for validation (CS-1460). A small interpreter in cesium-runtime evaluates only the discrete functions, by columns over feature tables. The subset is pure math on scalars and vectors: no textures and no derivatives. A spike first measures the interpreter's size and its speed against B's readback.
- B. GPU only: picks from the ID pass, label collision on the GPU, and a compute pass plus readback for queries.
- C. Compile to the CPU offline, through slangc's C++ output built to WebAssembly per style. This only works for styles authored offline.

Recommended by the chief of staff: A, with B as the fallback for anything outside the pure subset.

## Answer

Recorded in the front matter. The owner, on 2026-11-28: "and probably want to use .slang as the styling language, too", then "A, spike first", in answer to "Slang as the styling language, with which CPU path?"

This supersedes CS-1140's "an experimental language of our own in 2.0" for the expressive language. CS-1140's front end for the 1.x styling language stands. CS-1463 is the spike.

## Superseded (2026-11-30)

The owner, 2026-11-30, answered A on CS-1671: content and third-party styling is declarative only; Slang and WGSL are for trusted code (engine authoring, a host application's own custom shaders). Decided in CS-1671; the declarative language is designed in CS-1672.
