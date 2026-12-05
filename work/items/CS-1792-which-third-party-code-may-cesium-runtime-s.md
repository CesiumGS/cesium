---
id: CS-1792
title: "Which third-party code may cesium-runtime's source readers use?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "Existing, battle-tested crates wherever they exist, each reviewed for security before it's taken, since they parse untrusted input; and maybe run in a sandbox"
answered_at: 2026-12-05T02:49:41Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1755's question 12.6 (`docs/design/outside-sources-in-cesium-runtime.md`, sections 4 and 6.4, S15).

## Options

- A. Own readers for MVT, PMTiles, CZML and GeoJSON; crates for the large formats (parquet, zip, quick-xml), each heavy format in its own lazily loaded WebAssembly module; 3d-tiles-validator as a test dependency only (recommended).
- B. Crates throughout, MVT and PMTiles included.
- C. No third-party crates.

## Answer (the owner, 2026-12-05)

In the owner's words: "my instinct here is to rely on the existing crates as much as possible where they are battle tested, we don't need to reinvent the wheel, but we should review any crate we're taking as a dependency for security, since they'll be touching untrusted input files (and maybe should thus run in a sandbox?)".

So, closest to B:

- Readers use existing, battle-tested crates wherever they exist, MVT and PMTiles included, and own code only where no good crate exists.
- Every crate gets a security review before it's added: maintenance and advisories (RustSec), unsafe code, fuzzing history, and its license and wasm32 build. The review is recorded in the item that adds it. Adding a crate stays the owner's merge, since it widens trust.
- Readers parse untrusted input, so they run sandboxed. In the browser, that's the runtime's WebAssembly in a worker, inside the trust boundary's limits (CS-1188). How a native host sandboxes them (CS-1781's C interface runs them in-process) is open, and comes back to the owner from CS-1781's work.
- Each heavy format still loads as its own WebAssembly module on first use, and 3d-tiles-validator stays a test dependency only.
