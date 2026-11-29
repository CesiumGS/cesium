---
id: CS-1432
title: "How does FeatureStyle get Cesium IR: a load step, async members, or IR built in?"
kind: decision
state: done
created: 2026-11-25
project: CS-10
decider: owner
answer: E
answered_at: 2026-11-26T00:55:10.463Z
answered_via: main-session
answered_by: owner
---

## Question

CS-55 (styles on Cesium IR) broke CS-794's rule that a view with no style loads no Cesium IR (about 47 ms of cold start). FeatureStyle uses IR for three members: uniform literals, `evaluate(feature)` and `update(edit)`. Behind a lazy import, they can't run synchronously before IR has loaded. How should FeatureStyle get IR?

## Options and recommendation

- A. A load step: `FeatureStyle.create()` or `load()`, after which the members are synchronous.
- B. Asynchronous members: `evaluate` and `update` return promises.
- C. Inline literals first, swapped when IR arrives.
- D. IR members only behind a separate entry point.
- E. Load IR eagerly, retiring CS-794's rule for styling.

orch-11 recommended A, and the chief of staff A with background loading.

## Answer

The owner, 2026-11-25: "i think it's worth just depending on cesium-runtime and building it directly into cesiumjs 2.0, most apps are going to use the 3d tiles decoder, the ir, or the styling language or a customer shader...not super worried about globe only cases since that's not really an important use case." Then, to the refinement below: "yep, sounds good, also remember that cesium-runtime will move to its own repo at some point".

So E, refined:

- Cesium IR and the styling runtime are built into 2.0. They load during `Engine.create`, at the same time as GPU device creation and pipeline compilation, so the load overlaps work the app already waits on.
- After `Engine.create` resolves, FeatureStyle and every other IR user is synchronous, with no load step.
- CS-794's lazy-IR rule (`test/lazyIr.test.ts`) retires. In its place, Dyno measures what IR and the runtime add to time-to-first-frame.
- The runtime stays behind a package boundary: 2.0 imports it by package name, never by a path into its sources. When the workspace moves to its own repository (CS-1324), the change is a dependency, not a rewrite.

## Note (2026-11-29, the name)

Under CS-1458 and CS-1539, "Cesium IR" is retired as a public name: what is built in is cesium-runtime and its private expression tree. The answer stands with that wording.
