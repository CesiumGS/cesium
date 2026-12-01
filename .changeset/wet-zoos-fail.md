---
"cesium": major
---

The umbrella package is named `cesium`, not `@cesium/next`. In a host application, change the dependency from `@cesium/next` to `cesium`, and every import from `@cesium/next` to `cesium`: `cesium/time`, `cesium/frames`, `cesium/crs`, `cesium/measure`, `cesium/ui`, `cesium/gpu` and `cesium/ion` take the same subpaths as before. The browser files are renamed to match: `cesium.mjs` and `cesium-time.mjs`, `cesium-frames.mjs`, `cesium-crs.mjs`, `cesium-measure.mjs`, `cesium-ui.mjs` and `cesium-gpu.mjs`, where they were `cesium-next.mjs` and `cesium-next-<entry>.mjs`. The classic script keeps its name, `cesium-next.js`. In a packed set, the umbrella is `cesium-<version>-<commit>.tgz`, and the `overrides` in the manifest must name it, so a host never installs 1.x's `cesium` from the public registry.
