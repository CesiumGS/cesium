---
id: CS-1876
title: "Which native host carries 2.0 first: Node on Dawn for tests, Electron for desktop, or another?"
kind: decision
state: done
created: 2026-12-05
project: CS-1456
decider: owner
answer: "Node on Dawn for tests first (Recommended in session): the native-host seams are built for Node on Dawn first, so engine and Lab tests run on a real GPU in Node and CI; Electron for desktop apps; the windowed viewer's host is chosen after the Deno run"
answered_at: 2026-12-05T08:36:31Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1782's round 2: Node on Dawn rendered 2.0 headless with only navigator.gpu handed in, and the parity scene's images matched the browser's bit for bit; Dawn's package has no window. Electron ran with no change but ships Chromium. Deno (a window surface over FFI, no 2D canvas) hasn't run. Options: Deno on wgpu; Node on Dawn; Electron; our own host on wgpu-native; a Rust viewer on wgpu.

## Answer (the owner, 2026-12-05)

Asked first, the owner said: "don't understand, which helps us test best?" Told that Node on Dawn lets engine tests and the Lab's parity suites run on a real GPU inside Node and CI, with images identical to Chrome's and no browser to drive, the owner chose "Node on Dawn for tests first (Recommended)". Electron serves desktop apps now. The windowed viewer's host is chosen after the Deno run (2.9.6, CS-1875). The engine seams are CS-1877.
