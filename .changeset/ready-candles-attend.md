---
"@cesium/core": patch
"@cesium/next": patch
---

Pages without a build step: `npm run build` also writes a classic script, `cesium-next.js` (the global `CesiumNext`), beside the ES modules in the umbrella's `dist/browser/`. `Engine.create` takes `workerUrl`, the content workers' script served from your own origin, so a page that loads the library from a CDN can keep WebAssembly out of its Content Security Policy. A bundled app serves `@cesium/core`'s `dist/assets/` itself and names `assets/worker-<version>.js` (with `@cesium/core`'s version) in `workerUrl`; beside the browser builds the worker is `assets/worker-<version>.mjs`.
