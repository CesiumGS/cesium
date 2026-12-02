---
id: CS-1719
title: The engine exposes a public promise that settles when every pipeline is made, beside Engine.create
kind: work
state: done
created: 2026-12-01
project: CS-389
needs: [CS-1711]
claimed_by: orch-11-CS-1719
---

## Done when

- A public promise (its name settled in the item, for example `Engine.pipelinesReady` or `engine.ready`) settles once every pipeline the engine made at startup, CS-1711's later round included, is made. It rejects, naming the pipeline, if one fails, as kind "pipeline" in `Engine.errors`. A rebuilt context after a lost device gives a new one.
- It's `@experimental`, with `npm run surface` and `api/surface.txt` in the same change. The merge comes to the owner.
- The handbook's Public API tab and the engine's startup docs say what `Engine.create`, this signal and `whenReady` each promise.
- Tests use `test/fakeGpu.ts`: it settles after the last later compile, rejects on a failed one, and renews on a rebuilt context.

## Notes

The owner, 2026-12-01, on CS-1711's question (CS-1717): "Add a public signal". The known limit stays as CS-1711 documents it (CS-1718 A).

Not decided here: which pipelines are in the first round (CS-1711); deferring feature kernels (CS-1720).

### Executor's notes (orch-11-CS-1719)

**Name and shape.** `engine.pipelinesReady`, a getter on `Engine` that returns a `Promise<void>`, `@experimental`. It is the render context's promise (`ctx.pipelines.laterMade()`, `LaterPipelines.made`), so a context made again gives a new one; the getter returns the same promise on every read until then. A WebGL 2 engine compiles nothing after `create`: it is resolved. Considered: `engine.ready` (too broad beside `whenReady` and `World.ready`, which mean "the frame is right"); a method `whenPipelinesReady()` (a method reads as starting work, as `whenReady(view)` does; a promise property follows `ContentSource.ready` and `GltfSource.ready`); a static on `Engine` (the promise is one engine's, not the class's).

**What it promises.** It resolves once every pipeline the later round makes is made (the first round is made before `create` resolves). It rejects at the first that fails, a task after the failure, once the "pipeline" error is in `engine.errors`, with the same message (it names the pipeline: `render pipeline "opaque.lines" failed …`), the compiler's error as `cause`. It rejects too if the device is lost, or the engine destroyed, before every pipeline is made, so it never hangs on a lost device. It is caught inside, so nothing is unhandled when no one awaits it. Pipelines made when first used (post stages, clipped variants, section caps, custom shaders') aren't in it.

**Docs.** `Engine.create`'s TSDoc (new) says what each of the three startup promises answers; `pipelinesReady`'s and `whenReady`'s TSDoc say how they differ; the handbook's Public API tab has a "Starting the engine" section (checked 2026-12-01).

**Surface.** `api/surface.txt` lists exports, not members, so `npm run surface` leaves it unchanged. The new member is in the thread protocol's members table (`test/registry/threadProtocol/members/CS-1719.ts`, a query: a promise property).

**Tests** (`test/engineCreateLater.test.ts`, "Engine.pipelinesReady", on `heldDevice`): it resolves only after the last later compile, the same promise on each read; it rejects at a failed compile with the error's message, already in `errors`, and nothing is unhandled whether or not it is awaited; it rejects on a lost device, and a context made again (a second engine, as CS-1711's test does) gives a new promise that waits for its own round; a destroy says so. Mutations, each failing a test: resolve on "settled" instead of "made"; reject before the report's task; no inner catch; no rejection on loss.
