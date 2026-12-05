---
id: CS-970
title: Feature IDs and feature counts from content are checked, so one tile can't name another item's features
kind: work
state: planned
created: 2026-11-22
project: CS-191
---

> **Committed by the owner (2026-11-22), for alpha.1.** Source: an outside review of security (2026-11-22).

## Done when

- Feature IDs and feature counts read from content are checked against the content's own tables before they reach picks, the ID image or metadata.
- An out-of-range ID or a count that doesn't match is refused by name, and never names another item's features or breaks feature IDs for the world.
- Tests cover both, with a hostile tile.

Overlap noted on 2026-11-30 (the owner's overlap pass (2026-11-30: "Resolve, show me after")): Its feature-ID checks sit in decoders that CS-1651 may move into cesium-runtime; CS-1649 says where they live.

## Note (2026-12-05, CS-1649's design)

Its checks sit in cesium-runtime's payload decoder (the design's section 5.2), built by CS-1844, so every viewer gets checked tiles. The engine's trust boundary still reads the decoded tile once by schema. Source: `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.3.
