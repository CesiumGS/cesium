---
id: CS-1512
title: Outcomes as annotations on the schema, one byte unit, and the capability walk
kind: work
state: done
created: 2026-11-28
project: CS-191
needs: [CS-1188, CS-1049, CS-1406]
claimed_by: orch-11-CS-1512
---

> **Planned** from CS-1049's design (`docs/design/lifetime-and-boundary.md`, Appendix D, row 5), merged on 2026-11-29 on the owner's CS-1481 A. The appendix lists what this row builds and its tests.

## Done when

- The annotation format lives in CS-1188's schema module: byte charge, refusal, after-end and apply. It's on every node that needs one, and the table is generated into `trust-boundary.md`.
- Strings are charged at copy-in, every inlet has a byte budget, samples are counted in bytes, and the queue budget is checked against the push budget at load.
- Tests: `test/capabilityWalk.test.ts`, `test/publishedTypes.test.ts` with the content seam's probes, `test/inletTable.test.ts`, and the `test/sourceSeam.test.ts` cases for today's annotations.
