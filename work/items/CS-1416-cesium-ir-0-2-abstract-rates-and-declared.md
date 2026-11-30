---
id: CS-1416
title: Abstract rates and declared output rates in a stage's declarations
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1459]
---

> **Planned through CS-1407.** Source: CS-1407's design (`docs/design/ir-composition.md`, section 12), relayed by orch-11 on 2026-11-25. The design is committed by the owner ("yep, lets do that design").

## Done when

- A stage's declarations carry abstract rates and declared output rates (`docs/design/wgsl-input.md`, section 3.1), and the engine maps them onto stages.
- An undeclared output rate is refused by name.
- Instances are a declared rate on the stage's instance declarations (CS-1418, merged here).
- No format version.

## Note (2026-11-25): lessons from PTX

The owner asked what PTX, NVIDIA's virtual instruction set, teaches Cesium IR, and asked for these notes. For the rate and input model:

- No ambient state: every input is declared, including thread and element indices. There is no clock input; time comes only through the declared time inputs (CS-1415, CS-1419).
- Functions are first-order and never recursive, so every program stays total.
- Capabilities a program needs, such as float16 behind WebGPU's `shader-f16`, subgroups and a transcendental precision contract (CS-1414), are declared in its header. The reader refuses an unknown one by name, as PTX's `.version` and `.target` do.
- Front ends carry source spans through to diagnostics, as PTX's `.loc` does, so a refused construct points at the source line.
- A compiled program is cached by its hash, so it compiles once per device.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): rates are declarations on a stage, not a format version. It takes CS-1418 and no longer needs CS-1208's conformance vectors.
