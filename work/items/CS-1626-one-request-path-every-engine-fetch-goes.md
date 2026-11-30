---
id: CS-1626
title: "One request path: every engine fetch goes through one function that applies the owner's credential choices"
kind: work
state: done
created: 2026-11-29
project: CS-191
needs: [CS-1617]
claimed_by: orch-11-CS-1626
---

> **Planned** from CS-1617's design (`docs/design/request-path.md`, "The implementation item"), relayed by orch-11 on 2026-11-29 after its fix round checked clean. It replaces every earlier request-path item text. CS-279, CS-1565 and CS-1618 need it.

The full done-when and touches are the design note's "The implementation item" section, as merged with CS-1617; that text governs where this summary is shorter.

## Done when

- Every engine fetch site in the note's "Every fetch site" table goes through `fetchResource` (a new `io/requestPath.ts`), which applies the timers itself. `test/fetchSeam.test.ts` scans `packages/ui/src` too, and fails, naming the line, on any fetch call outside `io/requestPath.ts` except the scope-less sites it lists with their reasons; a planted bypass fails it.
- The decoders' WebAssembly is fetched through the page, not from inside the worker, and a decode job carries its resolver's credential through its scope.
- A planted test per path (3D Tiles root, external tileset and content; glTF in a worker; terrain on a second host; imagery templates, `fetchTile` providers, ion's TMS and Bing; and the rest of the table, `tiles/fullDetail.ts` among them), each with a canary key in the root's query and a canary header.
- The hook's kit rows hold: one shared `onAuthFailure` call per origin with per-origin answers; waiters survive a canceled first waiter; a renewable credential's 401 renews it without the hook; at most two sends per request; a new root reaches nested grandchildren and terrain tiles; a root with another origin or path is refused and reported; a bare proxy makes no call.
- `Credential.query` is gone; Bing's key is in its metadata URL; every request sends `referrerPolicy: "no-referrer"`, with an origin rule's policy applied per hop.
- `displayUrl` passes its table, guarded by `test/displaySeam.test.ts`, with its mutation failing the seam test.
- A tile's identity is its own address (CS-1585's note): unchanged by a new root's query and the root's keys; a tileset's source identity keeps ion's `v`.
- A mutation of the fix for each engine rule (inheritance across origins, the retry's bound, the per-origin answers, the shared call's waiters).
- `npm run surface` with `api/surface.txt` committed, a changeset naming `@cesium/core`, `@cesium/ui` and `@cesium/crs`, and the handbook's architecture tab saying what is built.

## Touches

The note's "Every fetch site" table; `packages/core/src/io/` (`fetchProvider.ts`, `fetchBytes.ts`, `fetchFailure.ts`, `workerFetch.ts`, `resolveUri.ts`, `redirects.ts`, `WorkerPool.ts`, `decoderWasm.ts`, new `requestPath.ts` and `displayUrl.ts`); `globe/ImageryProvider.ts` and `TerrainProvider.ts`; `source/types.ts` and `runtime.ts`; `streaming/tilesetUpload.ts`, `scene/HeightClamping.ts` and `scene/SceneItem.ts`; `packages/crs/src/engineering/georeferenceTileset.ts`; `packages/ui/src/viewerGlobe.ts` and `Viewer.ts`; their tests, `api/surface.txt` and the handbook's architecture tab.

## Not decided here

- The folder provider's `parent` check: CS-1565.
- ion's adapter: CS-1618.
- Shader trust for fetched content: CS-1587.
- Expired presigned child addresses: a stated limit (CS-1585's note); no reload is built here.
