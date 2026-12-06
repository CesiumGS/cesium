---
id: CS-1848
title: The session and the decode jobs through the C interface, with CS-1781's C test program ticking one tileset and decoding its tiles
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1843, CS-1844, CS-1781, CS-1833]
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.1, item 11, and section 9, with the owner's answer on CS-1833 ("A: session in a worker"), which amends CS-1779's answer to take a session type beside the job types.

## Done when

- cesium-runtime's C interface (CS-1781) carries the session type beside the job types: open a session, add contents with a policy and its options, tick with views, interest regions, a grant and feedback, and read draw lists, requests and evictions. A native host calls the handle in place, one thread at a time.
- The payload decode jobs (CS-1844) are callable through the C interface.
- The session's tick inputs and outputs are versioned payload formats under CS-1779's versioning answer, in the cbindgen header CI checks.
- CS-1781's C test program ticks one tileset and decodes its tiles.
- Through the C interface, the session runs every index round a reader asks for, so a native host supplies only its fetch and gets decoded tiles back. Only a host that calls the raw source jobs sees the rounds. The owner, on CS-1798 (2026-12-05): "A + session runs rounds (Recommended)".

CS-1781 builds the C interface over job types; this item adds the session type to it.
