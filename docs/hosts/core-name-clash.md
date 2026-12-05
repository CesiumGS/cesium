# Two packages named `@cesium/core`

A host application can have two packages named `@cesium/core` in one install. 2.0's engine is `@cesium/core`, and `cesium` depends on it. 1.x's registry package of the same name (0.1.x, math and geometry primitives) arrives with 1.x tooling, often transitively: a 1.x tiles validator brings `cesium` 1.147, which brings `@cesium/engine` 26.5, which brings `@cesium/core` 0.1.1 (unless npm `overrides` replace it: option 3 below). The two share nothing but the name. The owner's naming decision is CS-616, and the 1.x team's answer is CS-629's agenda.

## Running code: the browser condition

The `cesium` package's `exports` give each entry point a `browser` condition that points at the browser build (`dist/browser/cesium.mjs` for `cesium`, `cesium-time.mjs` for `cesium/time`, and so on, one per entry point). A bundler that builds for browsers picks it, and the browser build holds every 2.0 package in its own files. The host's bundler never resolves `@cesium/core` for an import of `cesium`, so 1.x's copy can't be the one that runs.

- Condition order is `@cesium/source` (this repository's own tools), `types`, `browser`, `default`. A Node program, a server-side build or a bundler that doesn't set `browser` gets `default`, `dist/index.js`, which imports `@cesium/core` by name: there the install must hold the right copy (see below).
- All entry points of one install share the browser build's chunks, so `cesium` and `cesium/ion` are one copy of the engine, as `ion.md` asks.
- A bundler re-bundles the browser build's files and emits the workers they start, but not the wasm files a worker fetches beside itself. So the host serves `cesium`'s `dist/browser/assets` folder itself and points `Engine.create`'s `workerUrl` at the content worker there (`worker-<version>.mjs`), as it does with core's `dist/assets` on the `dist/` route.
- Never import `@cesium/core`, `@cesium/ion` or another `@cesium/*` package next to `cesium` in a browser bundle: those resolve to each package's `dist/`, a second copy of the engine. Use `cesium`'s entry points: `cesium/ion`, `cesium/time`, `cesium/frames`, `cesium/crs`, `cesium/measure` and `cesium/ui`. A second copy warns once in the console, naming where both were loaded from, when it makes an engine or a `Credential`.
- Some test and edge environments set `browser` on purpose: Jest's jsdom environment, Cloudflare's workerd and Next.js's edge runtime. There a host's code loads the browser build too.

## Types: `paths`

The `browser` condition doesn't reach TypeScript. `cesium`'s declarations (`dist/types`) re-export `@cesium/core` by name, because the six content-source seam types are declared only there. TypeScript finds 2.0's copy by looking in `cesium`'s own `node_modules` first.

1.x's `@cesium/core` is a script file whose whole body is `declare module "@cesium/core" { … }`: an ambient module. Once any file in the host's TypeScript program imports `@cesium/core` and resolves it to 1.x's copy (an import of its own, or 1.x's `@cesium/engine` declarations), that ambient module takes the name for the whole program, including the import inside `cesium`'s declarations. Then `cesium` appears to lack its exports, with errors such as `Module '"cesium"' has no exported member 'Engine'`. This was reproduced with a stand-in 2.0 package next to the real 1.x `@cesium/core` 0.1.0.

A host resolves it in one of three ways, most direct first:

1. **Map the name to 2.0's copy** in the tsconfig that holds 2.0 code, so 1.x's file is never the target of the name:

   ```json
   {
     "compilerOptions": {
       "paths": {
         "@cesium/core": ["./node_modules/cesium/node_modules/@cesium/core/dist/types/index.d.ts"],
         "@cesium/core/*": ["./node_modules/cesium/node_modules/@cesium/core/dist/types/*.d.ts"]
       }
     }
   }
   ```

   The path is wherever the install put 2.0's `@cesium/core`, which is the nested copy when 1.x's holds the top-level slot; its declarations are in `dist/types`, one file per entry point. The second line covers the subpath entries (`@cesium/core/brep` and the others), which `cesium`'s own subpath declarations re-export. A host that also compiles 1.x code in that same program gives 1.x's declarations 2.0's module under that name, so keep them apart (the next option).

2. **Keep 1.x and 2.0 in separate TypeScript projects** (separate tsconfig files, with no file of one importing the other's packages). Each program then sees one `@cesium/core`.
3. **Keep one copy in the install.** When no 1.x package is in the tree, there is nothing to clash. For a packed set, the `overrides` in `packed-builds.md` point every `@cesium/*` name, and `cesium`, at the set's tarballs everywhere in the tree. They replace 1.x tooling's own `@cesium/core` and `cesium` too, so 1.x's copy can't be installed, and that 1.x tooling then runs on 2.0's packages, which it wasn't written for.

A check that a host's program has the right copy: `import type { ContentSource } from "cesium"` compiles (2.0's seam types come from the 2.0 `@cesium/core`).
