---
"cesium": major
"@cesium/core": patch
---

The classic-script build is gone: `npm run build` no longer writes `cesium-next.js`, and 2.0 sets no page global (`CesiumNext` is removed). A page without a build step loads the ES modules in `dist/browser/` with `<script type="module">`, for example `import { Engine } from "https://host/cesium/cesium.mjs"`, and the other entry points as `cesium-time.mjs`, `cesium-ion.mjs` and so on. Because 2.0 sets no global, 1.x's `Cesium` global can share a page with it.
