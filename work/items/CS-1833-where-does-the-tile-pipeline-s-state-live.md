---
id: CS-1833
title: Where does the tile pipeline's state live?
kind: decision
state: done
created: 2026-12-04
project: CS-1648
decider: owner
answer: "A: session in a worker (Recommended). A stateful session per engine, in its own worker in browsers, called in place natively. It amends CS-1779's answer (job types plus one session type), CS-1457's section 4.3 (a stateful handle) and CS-1755's section 3.3 (the session may hold a source's state). Gated by section 8.4's measurements."
answered_at: 2026-12-05T07:46:36Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 10.1 (and section 6.2).

## Question

Selection's state lives across ticks, and the runtime's jobs today are pure functions with no state kept between them. A stateful session changes the runtime's contract with every viewer, and that contract is already settled in three places:

- **CS-1779's answer** (the owner, 2026-12-04): "A C interface over the same job types and plain-data payloads as the WebAssembly module". A session is not a job type.
- **CS-1457's note, section 4.3** (`docs/design/cesium-runtime-and-cesium-native.md`): every call runs to completion on the caller's thread, and a job is a pure function, so canceling means not running it or dropping its result.
- **CS-1755's note, section 3.3** (`docs/design/outside-sources-in-cesium-runtime.md`): a worker never holds a source's state between jobs.

## Options

- **A. A session: a stateful handle, in a dedicated worker in browsers** (the note's recommendation). The tree and per-tile state stay in the session's module memory. The tick sends views, interests, the grant and feedback, and returns draws, requests and evictions, one tick behind the camera at most. A native host calls the same handle in place. Decoding stays pure jobs. Amends CS-1779's answer, CS-1457's section 4.3 and CS-1755's section 3.3.
- **B. Pure jobs, with the tree and its state passed in and out every tick.** Amends nothing, and pays a copy of the tree both ways every tick.
- **C. The session on the engine's thread, in place.** Amends CS-1779's answer and CS-1457's section 4.3 as A does, without the dedicated worker. Selection's time stays in the engine's tick, and untrusted trees are walked outside the worker's sandbox.
- **D. A, with shared memory where the page is isolated.** Amends what A amends. Later, if A's messages measure as a cost.

Recommended: A. Its cost is one tick of latency in requests and in draws, covered by prediction and draw lists widened by one tick of predicted motion. It is gated by section 8.4's measurements: tick latency in `motionFlip` and time to settle.

## Answer (the owner, 2026-12-05)

"A: session in a worker (Recommended)". A stateful session per engine, in its own worker in browsers, called in place natively. Gated by section 8.4's measurements.

## What it amends

- **CS-1779's answer:** job types plus one session type, in the WebAssembly module and the C interface alike. The session's tick inputs and outputs are versioned payload formats under the same versioning answer.
- **CS-1457's note, section 4.3** (`docs/design/cesium-runtime-and-cesium-native.md`): a stateful handle. A session call still runs to completion on the caller's thread, but the handle keeps state between calls, is called by one thread at a time, and in browsers holds one dedicated worker for its life. Section 4.4 holds as written.
- **CS-1755's note, section 3.3** (`docs/design/outside-sources-in-cesium-runtime.md`): the session may hold a source's state, such as a transcoded source's index.

CS-1843 builds the session. CS-1781 builds the C interface over job types, and CS-1848 adds the session type to it.
