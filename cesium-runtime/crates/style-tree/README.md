# cesium-style-tree

The runtime's style tree: the small form its language front ends lower styles to, and its writers and evaluator read.

**The tree is private.** It has no serialized form and no version, and it may change in any release. Nothing outside `cesium-runtime` may read, write or depend on it, and there is no promise that it moves to a repository of its own. (It used to be `cesium-ir`; the name "Cesium IR" is retired, CS-1539 A.)

**Empty for now.** Its types come with the first front end (`docs/design/wgsl-input.md`, section 6.2, in Cesium 2.0's repository).

It depends on no other crate here. The front ends and the styling runtime depend on it.
