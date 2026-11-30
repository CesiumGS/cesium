---
id: CS-156
title: "Request options at 1.x parity: proxies, inherited query parameters and headers, credentials for trusted origins"
kind: work
state: planned
created: 2026-11-13
project: CS-16
needs: [CS-145, CS-1626]
touches: [packages/core/src/io/requestOptions.ts, packages/core/src/io/fetchBytes.ts, packages/core/src/io/worker.ts, packages/core/src/streaming/tilesetLoad.ts, packages/core/src/streaming/Tile.ts, packages/core/src/globe/TerrainSource.ts, packages/core/src/globe/ImageryProvider.ts, packages/core/src/io/ion.ts, packages/core/src/scene/Engine.ts]
---

Request options at 1.x parity: proxies (prefix and function), inherited query parameters and headers, credentials for trusted origins (owner, 2026-11-13). Needs CS-145. The app's auth-refresh hook is CS-157, split out because it waits for ion tokens (CS-150).

## Done when

- A proxy prefix routes every content, terrain, imagery, sub-resource and metadata request (tested with the fault harness).
- A function proxy runs on the main thread and reaches worker fetches as resolved URLs and headers.
- Query parameters reach external tilesets and their content.
- Credentials go only to trusted origins.
- No option value appears in any diagnostic.

## Plan

`docs/superpowers/plans/2026-11-13-streaming-robustness.md`, its milestone table.

Needs CS-1626 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: Its proxy and credentials-for-trusted-origins rules must reach every content, terrain, imagery and worker request, which is only one place once CS-1626 routes every fetch through fetchResource.

## Scope after CS-1626 and CS-1585

From the owner's overlap pass (2026-11-30: "Resolve, show me after"). CS-1626's request path now carries credentials for trusted origins, the auth hook and the bare-proxy rule. CS-1585 A settles query inheritance: a child inherits the parent's query on the same origin only, and `Credential.query` is gone. What is left here is proxies (prefix and function) and request headers at 1.x parity, built on CS-1626, and the external-tileset query cases checked against CS-1585's rule.
