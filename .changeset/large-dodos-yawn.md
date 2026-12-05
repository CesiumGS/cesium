---
"@cesium/core": patch
---

Every asynchronous call now settles: View.readHdr rejects when its readback fails, its view is removed or the engine is destroyed (and renders on demand), Engine.create rejects if the device is lost while it starts, a content worker that fails ends at once and fails its jobs, and a tileset's ray queries and a clamp's whenSettled reject with an AbortError when the engine is destroyed.

Teardown now rejects with an AbortError everywhere, with no exception. Three calls that resolved on teardown reject instead, so a caller that relied on the resolution must handle the rejection (`error.name === "AbortError"`): `View.pick`, `pickPosition` and `pickPoint` (they resolved to undefined when the view was removed, its world destroyed or the engine destroyed; a pick that finds nothing, or runs on a disabled view, still resolves to undefined), `World.castRays` (it resolved with no hits when its world was destroyed while it waited for its kernels), and `Clamp.whenSettled` (it resolved when the clamp was removed, and now rejects).

Other behavior changes come with it: an error that escapes a content worker ends the worker and fails the other jobs on it, and `Tileset3D.destroy` rejects its pending ray queries. The contract covers the engine and its views, worlds and tilesets; the async calls of `@cesium/ui`, `@cesium/measure` and `@cesium/ion` weren't audited.
