---
"@cesium/core": patch
"@cesium/ui": patch
---

Engine.create({ emulate }) now takes the WebGPU personas too (intel-uhd-4k, swiftshader, no-float32-blendable and others): the device gets only what both have, so you can see your look on weaker hardware. The inspector has a Profile section (the device's facts, the paths chosen, and each feature asked, given and why), names an emulated persona in its header, and lists support notices in Problems.
