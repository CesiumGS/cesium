# Cesium ion in a host application

A host that shows Cesium ion assets imports ion from one place: the same build of the engine that it already imports. Which import that is depends on how the host loads the engine.

| The host loads the engine… | It imports ion from… |
| --- | --- |
| From the npm packages, with its own bundler (Vite, for example) | `cesium/ion` |
| From the browser build, as files a page loads with no build step | `cesium-ion.mjs`, beside `cesium.mjs` |

A host that depends on `cesium` imports ion as `cesium/ion`, so everything comes from one install. A bundler that builds for browsers resolves every entry point of `cesium` to the browser build's files (the `browser` export condition, `core-name-clash.md`), which share their chunks, so `cesium` and `cesium/ion` are one copy of the engine. `@cesium/ion` is a different file: it imports the engine's `@cesium/core` from that package's own `dist/`, which is a second copy next to the browser build. A host that uses the engine through `@cesium/core` alone, with no `cesium`, imports ion from `@cesium/ion`, which depends on that same `@cesium/core`; it doesn't import `cesium` at all.

## Why one import

An ion asset's `headers` are a `Credential`: its token renews itself after a 401 (ion's asset tokens last about an hour). The engine finds the `Credential` behind a `headers` record by identity, in its own copy of the request path and credential code. If ion comes from a different copy of the engine, the `headers` it hands over belong to a `Credential` class the engine has never seen. The engine then sends the first token as a plain header, and after an hour every tile request is refused and stays refused. Nothing throws at load time: the page works, and then it stops.

So ion and the engine must be one copy of the code, not two. The same holds for `FetchProvider.default` (a host sets it once, and ion's endpoint requests use it too) and for the request path's other state.

## The two loads

**With a bundler.** Import both from the packages:

```ts
import { Engine, Tileset3D } from "cesium";
import { resolveIonAsset } from "cesium/ion";

const asset = await resolveIonAsset(assetId, { accessToken });
const engine = await Engine.create({ canvas });
const tileset = await Tileset3D.load(engine, engine.createWorld(), asset.url, {
  headers: asset.headers,
});
```

Importing ion on demand (`await import("cesium/ion")`) is fine: the bundler gives it a chunk of its own that imports the engine's chunk, not a copy of it. The repository builds such an app (`test/fixtures/ionApp`) and checks that the build holds the request path once (`test/ionFixtureApp.test.ts`).

**From the browser build.** `cesium-ion.mjs` is built in the same build as `cesium.mjs`, so the two share their chunks under `assets/`:

```html
<script type="module">
  import { Engine, Tileset3D } from "https://host/cesium/cesium.mjs";
  import { resolveIonAsset } from "https://host/cesium/cesium-ion.mjs";
</script>
```

A page loads these files with `<script type="module">`, and 2.0 sets no global: 1.x's `Cesium` global can share the page with it. There is no classic script for a page that can't load modules.

The build fails if any entry carries its own copy of the request path, credentials or fetch provider (`scripts/build/oneCopy.ts`), and `test/browserIonEntry.test.ts` shows renewal reaching the engine's tile requests through these entries, with a fake ion and a fake clock.

## What never to do

- Never import ion from a second build of the engine. Examples: `@cesium/ion` next to `cesium` in a bundler's build (the second is the browser build, the first a copy from `dist/`), `cesium/ion` from the packages next to `cesium.mjs` from the browser build served as a file, an ion bundle a host built apart, or two versions of `@cesium/core` in one `node_modules` (for instance, `@cesium/ion` resolving a `@cesium/core` the engine's import doesn't).
- Never load two builds of the engine on one page, such as `cesium.mjs` from the browser build next to a copy a bundler built: each carries its own copy of everything.
- Never copy the token out of `asset.headers` into a header of your own. A copy doesn't renew. Pass `asset.headers` itself as the content's `headers`.

A host that can't tell which copy it has can check one thing: `Credential.of(asset.headers)` from the engine's import is the credential (not `undefined`) when both come from one copy.
