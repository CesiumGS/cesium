---
id: CS-1843
title: "The tile pipeline's session in cesium-runtime: a stateful handle, the tick's inputs and outputs as versioned payload formats, the browser binding in a dedicated pool worker, and the engine's adapter in a tree source, with the tile table from CS-1437"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1833, CS-1437, CS-1795]
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.1, item 3, and section 6, with the owner's answers on 2026-12-05 (CS-1833 A, CS-1834 A, CS-1835 A).

## Done when

- cesium-runtime has a tile pipeline session: a stateful handle, one per engine, that holds the tile table (CS-1437) and per-tile state, called by one thread at a time (CS-1833 A).
- The tick's inputs (views, interest regions, the grant, the renderer's feedback, arrived index data) and outputs (draws per view, ordered requests, cancels, evictions, stats) are plain data in typed arrays, each a versioned payload format (CS-1779), as section 6.1 lists.
- The browser binding runs the session in a dedicated worker the engine's pool gives it; a native host calls the same handle in place. Decoding stays pure jobs on the pool.
- The engine's adapter is a thin `tree` source (`content-source-seam.md`) whose `update` posts the tick and applies its outputs, in the order of section 6.3. The engine's `BudgetArbiter` stays the one ledger and the session is one client (CS-1834 A); the session orders one deduplicated request list and the host's request path paces it per origin (CS-1835 A).
- Section 8.4's gates are measured with run IDs: the session's tick latency in `motionFlip` and time to settle against today, beyond Dyno's noise band, goes back to the owner as CS-1833 says.
- The session runs every round a reader asks for (a tile step that answers with needs and a state, `TileStep::Index`, fed until `Ready`, then the tile asked again, at most 3 rounds), so an app developer asks for a tile and gets it, and supplies only fetch. The owner, on CS-1798 (2026-12-05): "A + session runs rounds (Recommended)".
