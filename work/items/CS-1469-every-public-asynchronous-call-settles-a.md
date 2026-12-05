---
id: CS-1469
title: "Every public asynchronous call settles: a contract, with fault injection across workers, readbacks and loads"
kind: work
state: done
created: 2026-11-27
project: CS-191
claimed_by: orch-11-CS-1469
---

> **Proposal** (CS-686). Source: the chief of staff's review of a host application's findings, asked for by the owner on 2026-11-28 ("do they point to architectural shortcomings we should address?"). Why now: two of the findings were hangs, not errors. CS-1440 is a content worker that fails to load, so its requests never settle. CS-1442 is a pick whose readback callback threw, so its promise never settled. Each was found by a host, not by a test. Size: medium. Decider: the owner (an API contract). Filed: 2026-11-28.

## Done when

- **A stated contract:** every public asynchronous call (picks, loads, readbacks, worker requests, jobs, `Engine.create`) settles. It resolves, rejects, or resolves to undefined with a report in `Engine.errors`, on success, on failure, on cancellation and on teardown. Nothing is left pending.
- **One mechanism enforces it:** a wrapper or a registry of pending operations, so a throw inside a callback, a worker that dies or a device lost settles everything it held. `Engine.destroy` settles what's still pending.
- **Fault injection in tests:** a worker that fails to start or dies mid-request, a readback that throws, a device lost, and teardown during a load. Each test checks that every pending call settles within a bound.
- The API reference states the contract once, and each asynchronous call says how it settles on failure.

## Note (2026-12-05, committed)

Committed into CS-560 (alpha.1) on the owner's word, triaging host-found proposals: "Commit all four (Recommended)".

## Closed (2026-12-05)

- **The contract** is stated once, in `Engine`'s documentation ("Every asynchronous call settles"), and in the handbook's Public API tab. Each call's documentation says how it settles on failure.
- **One mechanism:** `PendingOperations` (`packages/core/src/scene/pendingOperations.ts`) gained a reject path and `close`, which settles what is pending and rejects what is opened after. Picks already used it; `View.readHdr` now does too.
- **Hangs the harness found, now fixed:** `View.readHdr` (a readback that failed, a removed view, a destroyed engine, a WebGL 2 engine, and an idle on-demand loop); `Tileset3D.queryRays` and so `sampleHeightMostDetailed` (the tileset or the engine destroyed while tiles load); `Clamp.whenSettled` (the engine destroyed, or called after `remove`); a content worker whose script fails to load or that errors (its jobs waited 30 s for the watchdog; now they fail at once); a job submitted after `Jobs.destroy` (it started a fresh worker); `Engine.create` on a device lost while its compiles are held.
- **Tests:** `test/settles.test.ts`, on the harness in `test/settleHarness.ts`, and a WebGL 2 case in `test/webgl2Engine.test.ts`. Against the old sources 17 of its 24 cases fail.
- **Left as is:** a load whose main-thread request is in flight at a destroy (`loadTileset`, `addTileset`, `addTerrain`, `open`) settles by the request's own limits (a first-byte timer of 15 s, rearmed up to 60 s while the origin answers other requests; CS-146 sets limits per origin), with a timeout error rather than an `AbortError`. A follow-up would thread the engine's end into those requests.
- **Behavior changes beyond the calls** (owner's list): an error escaping a content worker ends it and fails the sibling jobs on it; `Tileset3D.destroy` rejects its pending ray queries.
- **Not audited:** `@cesium/ui`, `@cesium/measure` and `@cesium/ion`'s async calls; the contract covers the engine and its views, worlds and tilesets. A follow-up is proposed in the report.

## Owner's answer (2026-12-05, CS-1865: "B: all reject AbortError")

One rule for every asynchronous call, no exceptions: on teardown, a call rejects with an `AbortError`. Three calls that resolved on teardown now reject:

- `View.pick`, `pickPosition` and `pickPoint` reject when the view is removed, its world is destroyed or the engine is destroyed (a pick that finds nothing, runs on a disabled view, or fails with a report still resolves to undefined). This amends CS-1607's design, where a teardown resolved to undefined.
- `World.castRays` rejects when its world is destroyed while it waits for its kernels (it resolved with no hits).
- `Clamp.whenSettled` rejects when the clamp is removed, and when called after `remove()` (it resolved). The previous round's `whenSettled` after `remove()` resolves is reversed.

The owner also accepted the hang-to-reject changes listed above. `Engine`'s contract now has no exceptions; the handbook's Public API tab and each call's documentation say so. In-repo callers that fire these and forget handle the rejection (the viewer's `zoomTo` after a clamp, the bench and example pointer handlers, the standing query's casts). Three example handlers that `await` a pick inside an async listener (`csg`, `clipping`, `brep-first-look`) reject only if a destroy lands while a pick is in flight; they are left as is.
