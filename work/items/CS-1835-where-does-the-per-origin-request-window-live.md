---
id: CS-1835
title: Where does the per-origin request window live?
kind: decision
state: done
created: 2026-12-04
project: CS-1648
decider: owner
answer: "A: what in runtime, pace in host (Recommended). The session orders one deduplicated request list across every view and world sharing its cache; the host's request path paces it per origin on its own network timings, and the engine's arbiter reads that one count of requests in flight."
answered_at: 2026-12-05T07:46:36Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 10.3 (and section 4.5).

## Question

Where does the per-origin request window live: how many requests are in flight to each origin, from protocol, throughput and latency?

## Options

- **A. The host's request path keeps it** (the note's recommendation): protocol, throughput, latency, `Retry-After` and backoff on the host's clock and network. The session orders requests; the host issues them as each window allows.
- **B. The window's model moves into the runtime** as plain arithmetic, fed with the host's timings each tick, so every viewer shares one model.

Recommended: A now, with B open later. The window reads the host's network (Resource Timing in browsers, a native stack elsewhere), and each viewer's network differs. Under CS-1834's A and this A, the host's window is the one count of requests in flight per origin: the engine's arbiter reads it instead of keeping its own `slotsPerOrigin`.

## Answer (the owner, 2026-12-05)

Asked first, the owner said: "i don't quite understand the tradeoffs here. if we're designing for tile caches that can be shared between views in the same world, what's the right design here? what's the elegant solution?"

Offered the split "what in the runtime, pace in the host", the owner chose "A: what in runtime, pace in host (Recommended)":

- The session orders one deduplicated request list across every view and world sharing its cache.
- The host's request path paces it per origin on its own network timings.
- The engine's arbiter reads that one count of requests in flight.
