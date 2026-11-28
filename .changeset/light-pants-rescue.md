---
"@cesium/core": patch
---

Fallbacks that were silent are now support notices on engine.errors: a World capacity asked for past what the device holds, a tileset's screen-space error or shadow-caster scale raised over its budget, and a world's imagery slices at their ceiling or out of GPU memory. Each warns once and throws under strict, and those that cost accuracy say how; 32-bit moments that fall back to 16-bit now report as unsupported instead of unmet.
