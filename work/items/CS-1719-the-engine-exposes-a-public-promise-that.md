---
id: CS-1719
title: The engine exposes a public promise that settles when every pipeline is made, beside Engine.create
kind: work
state: planned
created: 2026-12-01
project: CS-389
needs: [CS-1711]
---

## Done when

- A public promise (its name settled in the item, for example `Engine.pipelinesReady` or `engine.ready`) settles once every pipeline the engine made at startup, CS-1711's later round included, is made. It rejects, naming the pipeline, if one fails, as kind "pipeline" in `Engine.errors`. A rebuilt context after a lost device gives a new one.
- It's `@experimental`, with `npm run surface` and `api/surface.txt` in the same change. The merge comes to the owner.
- The handbook's Public API tab and the engine's startup docs say what `Engine.create`, this signal and `whenReady` each promise.
- Tests use `test/fakeGpu.ts`: it settles after the last later compile, rejects on a failed one, and renews on a rebuilt context.

## Notes

The owner, 2026-12-01, on CS-1711's question (CS-1717): "Add a public signal". The known limit stays as CS-1711 documents it (CS-1718 A).

Not decided here: which pipelines are in the first round (CS-1711); deferring feature kernels (CS-1720).
