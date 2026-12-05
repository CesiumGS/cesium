---
id: CS-1858
title: View.overlays is removed once apps draw their lines and points as vector content in the overlay slot
kind: work
state: planned
created: 2026-12-05
project: CS-13
---

> **Source:** the owner, 2026-12-05, on CS-1775's merge decision (CS-1846). Asked about an overlay fingerprint contract, the owner said: "i don't quite understand the overlay thing. what's the elegant architectural design here? anything we can learn from other engines? that seems like an abstraction break to me as you've stated it", then "handles with setters sounds right, but why do we need overlays at all?", and chose "Retire overlays". The owner decided on 2026-11-13 that `View.overlays` becomes strokes in the vector path's overlay slot (`docs/design/vector-drawing.md`, section 9).

## Done when

- Apps draw their lines and points as vector content in the overlay slot, through the vector path's handles, which wake the loop by themselves. The examples and the Viewer that use `View.overlays` move to it.
- `View.overlays` and the `Overlay` type are removed from the public API, with the API moves recorded and `api/surface.txt` regenerated. Its merge is the owner's.
- Until this lands, overlays keep today's behavior: a change made outside a tick needs `engine.wake()`.
