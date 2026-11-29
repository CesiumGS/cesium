---
"@cesium/core": patch
---

Each origin's request timers now come from what it has delivered: after 8 requests, 4 times the 95th-percentile time to the response headers (within 5 to 30 s) and 4 times the 95th-percentile longest gap between a body's chunks (within 5 to 20 s). A request is given up only when it stops making progress, or after 180 seconds in all: a slow body that keeps delivering is never cut off. A 429, a 503 or a timeout narrows the origin's request window, and a Retry-After pauses requests to it for up to 60 seconds, with a warning on the tileset. A timeout waiting for headers backs the origin's header timer off until answers come back fast, so slow, uncached tiles still load.
