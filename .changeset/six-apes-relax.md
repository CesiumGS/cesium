---
"@cesium/core": patch
---

@cesium/core ships the styling runtime's WebAssembly package as two files of its own, the module and its job types. Each worker imports the job types when the engine first asks for the runtime, and fetches the module, through the engine's request provider, on its first job; nothing runs one yet.
