---
id: CS-1775
title: "2.0 drops requestRender(): every change that shows wakes the engine through a dirty flag"
kind: work
state: in-progress
created: 2026-12-04
project: CS-13
claimed_by: orch-11-CS-1775
touches: [packages/core/src, packages/ui/src, packages/frames/src, examples, api/surface.txt, test, handbook/src/tabs]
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

## Outcome

Partial. The code that ships is complete: `requestRender()` is gone and every change that shows wakes the loop. Two done-whens are still open, and they wait on a harness mode (the follow-up item the main session files: the Lab's parity harnesses run on demand as well as continuously, needs CS-1775):

- Lab parity on demand against continuous rendering for the gallery's interactive pages. The Lab's harnesses call `renderFrame()`, so they don't exercise the on-demand path.
- "The examples still update on demand with no visible lag". Nothing has checked it yet. The pages whose calls became `wake()` or were removed are the cases to compare: clipping, clip-effects, csg, design-globe, frames-explorer, night-sky, the transform-graph scenes (assembly, bimSite, exaggeration, lens, planProfile, seismic, split, subsidence), translucency, vertical-exaggeration and brep-first-look.

What landed:

- The dirty flags are at three levels. A view's fingerprint holds `View.revision`, which every drawing setter counts up when its value changes. A world marks the views its changes reach. The engine fingerprints `sunDirection`, `icrfToFixed` and the Moon, and keeps named revisions for the rest of its own state (`packages/core/src/scene/revisions.ts`).
- Overlays keep today's contract (the owner, CS-1846 "Retire overlays", 2026-12-05): after changing an overlay or `view.overlays` outside a tick, call `engine.wake()`; the next tick draws the view. There is no `Overlay.version`. Values written into `positions` in place show at the wake, as today. The engine never modifies the host's overlay, so frozen, sealed and class overlays work. Internally the view's fingerprint compares each overlay's `count`, `positions` array (by identity), color and a weighted sum of the positions' values (so in-place writes show); a link's footprint, written in the tick, counts up its target's `View.revision`. `View.overlays` and `Overlay` are `@deprecated`, to be removed by CS-1858 once apps draw lines and points as vector content in the overlay slot.
- `wake()` stays, for a stated reason. It runs a tick for an application's own work in its tick listeners (`onTick`, `onAfterTick`), such as labels placed over the canvas or work sliced across ticks. It also runs one after a camera's vectors are written in place, which the fingerprint holds without `version++`. A wake draws nothing by itself: a tick draws a view only when a dirty flag moved.
- `test/onDemandSetters.test.ts` makes each public mutation member's change on a settled engine (the thread protocol's `mutation` rows). `test/noRequestRender.test.ts` fails if `requestRender` is public again.
