---
"@cesium/core": patch
---

Every tile request and tileset JSON request the engine makes itself now times out instead of waiting forever: 15 s to the response headers, 10 s between chunks of the body, and a deadline for the whole body from its stated size. A failed request reports what went wrong (a network error, a timeout, an HTTP status), and a timeout is never taken for a cancel.
