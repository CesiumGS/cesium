---
id: CS-1437
title: A tileset's JSON parsed and flattened in the runtime's decoder, as a defined tile-table format
kind: work
state: done
created: 2026-11-25
project: CS-12
needs: [CS-1436, CS-87, CS-1324]
claimed_by: orch-11-CS-1437
---

> **Committed by the owner (2026-11-25), through CS-1436: "Yes, in the runtime".** It takes over CS-87's fourth done-when, so CS-87 closes as done.

## Done when

- The runtime's 3D Tiles decoder, a Rust crate built to WebAssembly, parses a tileset's JSON in a job. It flattens the tile tree into a defined tile-table format: a struct of arrays (bounds, geometric error, refinement, child ranges, content keys, and the other fields the engine reads) plus a string table.
- Only typed arrays and the string table cross to the engine, transferred, never structured-cloned.
- The engine builds its tiles from the table in the apply phase, within the tick budget, and stops parsing tileset JSON on the page.
- The tile-table format is written down with a version, as a plain-data interface between the runtime and the engine that other consumers can read. A conformance test decodes the same tilesets through both the old and the new paths and gets the same tiles.
- Dyno measures a large external tileset's load against the commit before, cited by run ID: main-thread time per tick and time to first tiles.

Overlap noted on 2026-11-30 (the owner's overlap pass (2026-11-30: "Resolve, show me after")): Its tile-table format and CS-272's implicit tiling must agree; CS-1649 decides whether the table is built in cesium-runtime.

## Note (2026-12-05, CS-1649's design)

Under the one pipeline and CS-1833's answer (a session in a worker), the tile table carries terrain's and transcoded sources' trees too, not only 3D Tiles (the design's section 4.1), and cesium-runtime's session (CS-1843) walks it. CS-272's tree parts (implicit tiling, subtrees, S2 and cylinder volumes) go in it. CS-97 merged into this item (CS-1840, "A: retire it"). Source: `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.3.
