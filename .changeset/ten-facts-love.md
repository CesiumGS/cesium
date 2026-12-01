---
"cesium": patch
---

The browser build gets an ion entry, `cesium-ion.mjs` (`cesium/ion` for a page with no build step). It shares the engine's chunks, so one copy of the request path and credentials serves both, and an ion asset's token renews in the engine's own tile requests. Import ion from the same build as the engine, never from a second one.
