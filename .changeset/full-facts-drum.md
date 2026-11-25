---
"@cesium/core": patch
---

A curvilinear route with 16 or more draws remakes its center records on the GPU only where a self-test, run once per device, shows the df64 pass keeps 10⁻⁷ m at the Earth's surface. Elsewhere the CPU makes them in float64, and the support report's paths say which. On an Apple M2 under Chrome the pass was off by up to 1.2 m, and by up to 184 m for flatten, so the CPU makes them there.
