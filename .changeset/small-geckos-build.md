---
"@cesium/core": patch
---

A custom shader's, post stage's or style's uniform name must now be a WGSL identifier (a letter or underscore, then letters, digits or underscores, not starting with two underscores); any other name is refused when the shader is made, since the name is written into the shader's code.
