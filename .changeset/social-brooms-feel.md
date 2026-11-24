---
"@cesium/core": minor
---

The transform graph's math vocabulary gains asinh, acosh, atanh, expm1, log1p, hypot and the remainder operator. A transform function written in restricted JavaScript can now call Math.asinh, Math.acosh, Math.atanh, Math.expm1 and Math.log1p and use % (truncated, with the sign of the dividend, as in JavaScript). Each op has float64, derivative, interval, WGSL, GLSL, double-float and residual forms; the float32 forms keep their accuracy for small arguments, where the shading languages' built-ins lose it.
