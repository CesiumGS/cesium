# @cesium/ion

Cesium ion for Cesium 2.0: an asset resolver for the content-source seam, ion's own imagery, the Bing Maps lookup ion serves, and the Moon's map from Cesium Moon Terrain.

Ion is one module behind interfaces the engine owns. The engine imports none of it, so a host application can leave it out or replace it with a resolver of its own. It is one of Cesium 2.0's packages, which all release together at one version. Install it alone, or install the umbrella package, whose `ion` entry point re-exports it and whose Viewer loads it on demand.

```sh
npm install @cesium/ion
```

```js
import { ionProfile, ionResolver } from "@cesium/ion";

// The Viewer's default content from ion:
const viewer = await Viewer.create(element, { content: ionProfile({ token }) });

// Or ion's resolver alone, for the engine:
engine.sources.addResolver(ionResolver({ token }));
const content = await engine.open({ ion: 96188 });
```

Never write an access token into code, logs or URLs: an application reads its own from its configuration.

Cesium 2.0 is in prerelease: its API can change from one release to the next until beta.1. What changed in each release is in [CHANGELOG.md](CHANGELOG.md).

## License

Apache 2.0. See [LICENSE.md](LICENSE.md).
