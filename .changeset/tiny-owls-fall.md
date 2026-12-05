---
"@cesium/core": major
"cesium": major
"@cesium/frames": patch
"@cesium/ui": patch
---

On-demand rendering no longer needs a request: `Engine.requestRender()` is gone, and every change that can show wakes the loop by itself, except a change to an overlay (below). `sunDirection`, `icrfToFixed`, `moonPosition` and `moonAxes` are now set by assigning (`engine.sunDirection = [x, y, z]`); they copy what they are given and read as arrays that can't be written in place, so an array written after it was assigned no longer shows: assign it again. A view's `shadows`, `fxaa`, clips and its other settings count up the new `View.revision` when their value changes; they, a point source's `delay` and the sky's settings all show at the next tick. A camera's vectors written in place show after `version++`, which wakes the loop. After changing an overlay or `view.overlays` outside a tick, call `engine.wake()`; the next tick draws the view. The engine never modifies an overlay, so frozen, sealed and class overlays work. `View.overlays` and the `Overlay` type are deprecated, to be removed by CS-1858 once apps draw lines and points as vector content in the overlay slot. `Engine.wake()` stays, for an application's own work in its tick listeners and for overlays, and draws nothing by itself. The tick reason `requested` is now `state`.
