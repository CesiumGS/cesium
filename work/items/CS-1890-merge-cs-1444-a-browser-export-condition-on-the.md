---
id: CS-1890
title: "Merge CS-1444: a browser export condition on the cesium package's 13 entry points, with its sideEffects and a one-copy warning"
kind: decision
state: done
created: 2026-12-05
project: CS-199
decider: owner
answer: "A: merge it (Recommended): browser hosts resolve cesium to its browser build, and two-copy setups get a console warning"
answered_at: 2026-12-05T16:36:40Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1444 into main? packages/cesium/package.json gains a `browser` condition on all 13 entry points (order: @cesium/source, types, browser, default), so browser bundlers resolve cesium to its browser build (dist/browser); `sideEffects` gains `./dist/browser/**/*.mjs` so bundlers keep the chunks that install the b-rep draw path and the dispose polyfill. The @cesium/core name clash with 1.x's types is documented with three host options. It comes to you because it changes a published package's manifest.

A host that imports an @cesium/* package next to cesium in a browser bundle gets a second copy of the engine (a Credential from one copy given to the other's sources never renews); hosts are told to use cesium's own entry points, and the engine now warns once in the console when two copies load, naming each copy's build (a build define and a random token: no file path, so nothing of the host's build leaks; a frozen global skips the check). checkBundle builds a page through the browser condition and checks one copy, the installers kept and the content worker emitted (it passed on the replay). Reviews: Opus (three Importants fixed) and a scoped re-check (one Important: a file path leaking through webpack, fixed); green in merge train EEEEE (full suite) on 2026-12-05; the host fixture (CS-1471) builds a Vite host through the browser condition: the host build emits the .mjs content worker and the styling runtime's wasm, and the host serves cesium's dist/browser/assets for the decoders' wasm, as docs/hosts/core-name-clash.md says. The change also reaches @cesium/core (the one-copy check, internal).

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: Browser hosts resolve cesium to its browser build; two-copy setups get a console warning.
- B. B. Merge without the one-copy warning: A round removes the check from @cesium/core; the docs warning stays.
- C. C. Hold it: cesium keeps resolving to its node-style build in browsers.

Recommended: A. Merge it. It's the export map the item asked for, checked by building a page through it, and the warning turns a silent token failure into a message.

If unanswered by 2026-12-07T12:00:00Z: C. Hold it.

## Answer

The owner chose A through the question tool on 2026-12-05.
