---
"@cesium/core": patch
---

What a content source puts in its sinks now counts against the engine's shared memory budget at the bytes the engine holds, until it is removed, and a put that doesn't fit beside what every source holds throws a `BoundaryRefusal` that says the shared budget is full. `release` no longer frees what a source's sinks hold: call the sink's `remove`. A settle counts only the source's own memory, at most its want's bytes, and `settle(key)` with no size counts 0, so a source that holds nothing of its own can settle without a size; settling at the size of what it put counts those bytes twice.
