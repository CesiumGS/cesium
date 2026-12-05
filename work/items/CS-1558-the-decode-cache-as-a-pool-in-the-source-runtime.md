---
id: CS-1558
title: The decode cache as a pool in the source runtime
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-1511, CS-1512, CS-1554]
---

> **Planned** from CS-572's scene-model design (`docs/design/scene-model.md`) and CS-1049's Appendix D row 9, relayed by orch-11 on 2026-11-29.

## Done when

- An optional `cache: { key }` field on `SourceJobs.submit`, with single-flight counted use.
- A measured byte charge, bounded by a stated limit (`MAX_CACHE_BYTES`, a working name), and the cache's annotation in CS-1512's format.
- Invalidation drops every entry of a name from the runtime's one invalidation path, with an epoch per name.
- The pool's own retention counts as one use (CS-1049 rule 4, as amended by CS-1556).
- Its ten named tests, and a measurement of a second open's saving.

Overlap noted on 2026-11-30 (the owner's overlap pass (2026-11-30: "Resolve, show me after")): The decode cache's home depends on CS-1649 (decoding may move into cesium-runtime); its design should read this item.

## Note (2026-12-05, CS-1649's design)

The decode cache stays the engine's (the design's section 4.4), with the engine's arbiter as the one ledger (CS-1834, answered A). cesium-runtime's session (CS-1843) holds no decoded tiles. Source: `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.3.
