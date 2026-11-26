---
id: CS-1436
title: Where is a tileset's JSON parsed off the main thread?
kind: decision
state: done
created: 2026-11-25
project: CS-12
decider: owner
answer: B
answered_at: 2026-11-26T01:35:17.665Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-87 (tile decodes on Jobs), its fourth done-when: where is a tileset's JSON parsed off the main thread? A parsed object posted back from a worker is structured-cloned, which costs about as much as parsing it.

## Options and recommendation

- A. Parse in a worker and post the object back, as written.
- B. Parse and flatten in a worker, and send the tile tree back as transferable typed arrays plus a string table.
- C. Keep the parse on the page as one Jobs slice in the apply phase.

Recommended (the executor and orch-11): B, as its own item.

## Answer

Recorded in the front matter. The owner asked: "tile decoding will move into the cesium-runtime rust create/wasm wrapper. does that impact our tradeoffs here?" The chief of staff answered that it settles the choice for B, done in the runtime. Rust parses into flat arrays in WebAssembly memory, so only typed arrays and a string table cross, without copying. It runs as one of the runtime's job types, since WebAssembly on the main thread still blocks a tick. And the flattened tile table becomes a defined, versioned plain-data format between the runtime and the engine. The owner answered "Yes, in the runtime".
