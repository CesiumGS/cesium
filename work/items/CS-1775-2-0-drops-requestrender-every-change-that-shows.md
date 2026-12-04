---
id: CS-1775
title: "2.0 drops requestRender(): every change that shows wakes the engine through a dirty flag"
kind: work
state: planned
touches: [packages/core/src, packages/ui/src, packages/frames/src, examples, api/surface.txt, test, handbook/src/tabs]
created: 2026-12-04
project: CS-13
---

> **Committed by the owner (2026-12-04):** "also file an issue for us to remove requestRender() from 2.0, that should all be unnecessary now (might need to add a few more dirty flags, that's fine)".

## Why

In on-demand mode, `Engine.requestRender()` asks for a frame for changes the engine can't see (`Engine.renderMode`'s doc lists them): `sunDirection` set in place, a camera's `position`, `direction` or `up` written without `version++`, and state outside the view's fingerprint (`View.shadows`, `fxaa`, `overlays`, `icrfToFixed`, the sky). Each is a missing dirty flag, not a reason for the method. About 70 calls in `packages/*/src` and about 30 example files use it today.

## Done when

- `Engine.requestRender()` is gone from 2.0's public API. `api/surface.txt` is regenerated, and the API review's moves record the removal.
- Every engine-side change that can show wakes the on-demand loop itself:
  - the state the doc lists today gets a setter, a version or a fingerprint entry (`sunDirection`, a camera's vectors, `View.shadows`, `fxaa`, `overlays`, `icrfToFixed`, the sky);
  - so does whatever else the internal callers reach for it for (post stages, exposure, translucency, occlusion, render features, height captures, the source runtime, vectors and point sources, the Viewer, the recorder and `attachSky`).
- The internal callers use the same dirty flags, not a private requestRender.
- `wake()` either goes the same way or stays only for a stated reason that the item records. Writes made in place to fingerprinted state either bump their version through a setter or are fingerprinted.
- No example calls it, and the examples still update on demand with no visible lag.
- A test fails when a public setter changes what's drawn without waking the on-demand loop, over each public object a host can change. A test also fails if `requestRender` comes back as a public name.
- Lab parity on demand matches continuous rendering for the gallery's interactive pages. The handbook tab on the engine loop says how on-demand rendering knows what changed.

## Notes

- CS-104 (writes reshaped as commands, alpha.2) says "no public write needs `requestRender()` to show". This item removes the method and adds the dirty flags now. CS-104 keeps its commands.
- Release: alpha.1, the owner's choice ("alpha.1"), in CS-621's c3 (core's public entry holds only public API). It changes `api/surface.txt`, so its merge is the owner's.
