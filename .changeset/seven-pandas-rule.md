---
"@cesium/core": patch
---

The glare kernel, star maps and sky packs now load behind the content you can see, and stop loading when the engine is destroyed or when a newer star map or sky pack replaces them. A star map or sky pack's download no longer holds a worker's CPU slot while it waits on the network. A destroyed engine no longer warns about a sky pack it canceled.
