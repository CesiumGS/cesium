# cesium-style-tree

The runtime's style tree: the small form its language front ends lower styles to, and its writers and evaluator read.

**The tree is private.** It has no serialized form and no version, and it may change in any release. Nothing outside `cesium-runtime` may read, write or depend on it, and there is no promise that it moves to a repository of its own. (It used to be `cesium-ir`; the name "Cesium IR" is retired, CS-1539 A.)

It holds the tree, a column evaluator over feature tables, the math module and the WGSL writer (`docs/design/wgsl-input.md`, sections 6.2 to 6.4, in Cesium 2.0's repository; CS-1643). The workspace's README says what each part is and how each is checked.

It depends on one crate here, the runtime's math crate (`cesium-math`), whose elementary functions (through pxfm) it re-exports as its math module, and on no third-party crate. The front ends and the styling runtime depend on it.
