---
id: CS-513
title: "Replayed networks in virtual time: a transport behind fetchResource serves a recording over a modeled link, and the Lab suites move to it"
kind: work
state: planned
created: 2026-11-15
project: CS-195
needs: [CS-1679, CS-1680]
---

The network a scene sees is simulated on the same clock: content is served with each network profile's latency and bandwidth (CS-328) in simulated time, so a faster-than-real-time run still waits for tiles as a real link would make it wait, in proportion.

## Done when

- **A design check** against the code at its base commit agrees with `docs/design/virtual-time-runs.md`'s Part 2, or names the difference.
- The replay transport and its link model are built: admission order, connections, latency, bandwidth, seeded failures and cancels.
- The fetch layer's timers fire in virtual time against it, and the same run twice gives the same arrival order and images.
- The lod, customShader, translucency, tracks, strokes and rayIds suites run in virtual time with no token, and the Lab's router counts requests that bypass the transport.
- The real-time replay paces the same model on the wall clock.
- Results record the recording, the network profile, the seed, and that the run was virtual.

Committed by the owner's release plan on 2026-11-17 (`docs/decisions/2026-11-17-release-plan-and-parity.md`).

## Note (2026-11-30, re-scoped from CS-1629's design)

CS-1629's design (`docs/design/virtual-time-runs.md`) puts this item's work in its Part 2, so this item takes that text and keeps its ID and the release plan's commitment. It needs the engine clock (CS-1679) and recorded networks (CS-1680) instead of CS-328: the link model is the replay's own, and CS-328's link-shaping server stays for live runs. The re-scope was the system's call (`hitld rights who`: system), recommended by CS-1629's executor.

Not decided here: which streamed content a recording may hold, and Lab parity against 1.x in virtual time (CS-1629's two owner decisions).
