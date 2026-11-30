---
"@cesium/next": patch
---

Builds and packed packages now fail if they carry Open CASCADE: its WebAssembly, its glue, a package of it or a URL that fetches it. The examples still load it at run time from the setup store.
