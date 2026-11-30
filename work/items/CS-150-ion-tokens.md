---
id: CS-150
title: ion tokens
kind: work
state: dropped
reason: "Merged into CS-1618 (ion's credential adapter on CS-1626's request-path hook), which takes its renewal, no-leak and 403 checks."
created: 2026-11-13
project: CS-16
needs: [CS-147, CS-847, CS-1626]
touches: [packages/core/src/io/ion.ts, packages/core/src/globe/ImageryProvider.ts, packages/core/src/streaming/tilesetLoad.ts, packages/core/src/scene/Engine.ts]
---

ion tokens.

## Done when

- 50 simultaneous 401s cause one token refresh.
- A refresh never loops.
- No token or query string appears in any output.
- The 403 refresh is kept or dropped according to what the real Cesium ion service returns for a stale token, measured with a token the owner supplies.
- The token tests cover the first three.
- The credential renewal's endpoint request is timed, so a hung single-flight renewal can't make every later 401 wait out the first-byte timer (tested). Added 2026-11-25 from CS-145's review.

## Plan

`docs/superpowers/plans/2026-11-13-streaming-robustness.md`, its milestone table.

Needs CS-1626 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: ion token renewal (50 simultaneous 401s, one refresh, renewal endpoint timed) is specified again in CS-1626's hook and single-flight rows; CS-1618 puts ion's adapter on it.
