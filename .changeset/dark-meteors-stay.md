---
"@cesium/core": patch
---

Retires the 0.1 JSON form of the internal expression program: its spec, schema, extension registry and reader and writer. No entry point ever exported them, so nothing public changes for users.
