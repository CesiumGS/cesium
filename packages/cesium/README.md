# cesium

Cesium 2.0: a WebGPU engine for 3D geospatial content in the browser. This is the umbrella package. One install gives you the engine, the Viewer and the libraries for time, reference frames, coordinate systems and measuring, all at one version.

Cesium 2.0 is in prerelease: its API can change from one release to the next until beta.1. What changed in each release is in [CHANGELOG.md](CHANGELOG.md).

## Install

```sh
npm install cesium
```

`cesium` is also the name of CesiumJS 1.x on npm. Make sure the version you install is a 2.0 one. If you install single packages instead, install the whole set at one version: the packages depend on each other by exact version.

## A first example

A page needs an element to draw in and a browser with WebGPU. The Viewer composes the engine, a globe and the credits.

```js
import { Viewer } from "cesium/ui";

const viewer = await Viewer.create(document.querySelector("#view"));
```

With no options, the Viewer shows the WGS84 ellipsoid and makes no request for content. To load imagery and terrain from Cesium ion, pass a content profile with your own access token, which your application reads from its configuration. Never write a token into code, logs or URLs.

```js
import { Viewer } from "cesium/ui";
import { ionProfile } from "cesium/ion";

const viewer = await Viewer.create(document.querySelector("#view"), {
  content: ionProfile({ token }),
});

// When the page is done with it:
viewer.destroy();
```

The engine alone, with no widgets, is the package's main entry: `import { Engine } from "cesium"`.

## Entry points

Import only from `cesium` and `cesium/*`. A browser bundler resolves each one to the browser build, which holds every package inside.

| Entry                 | What it holds                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------- |
| `cesium`              | The engine: worlds, views, the camera, the renderer, streaming, the globe, queries, styling |
| `cesium/ui`           | The Viewer and its widgets, the inspector and the credits                                   |
| `cesium/ion`          | Cesium ion as a module: asset resolver, imagery and the Moon's map                          |
| `cesium/time`         | Instants, time scales and leap seconds                                                      |
| `cesium/frames`       | Reference frames, trajectories and the frame tree                                           |
| `cesium/crs`          | Coordinate reference systems and engineering frames                                         |
| `cesium/measure`      | Measuring between points, with an accuracy statement                                        |
| `cesium/gpu`          | The GPU device and its limits, for hosts that share a device                                |
| `cesium/brep`         | B-reps: the render form, exact evaluation, a builder and a validator                        |
| `cesium/caps`         | Clip caps, exact for b-reps and for meshes                                                  |
| `cesium/georeference` | The geo transforms of a curvilinear frame: height offsets, exaggeration, projections        |
| `cesium/geometry`     | Geometry queries per object: meshes, b-reps and distance fields                             |
| `cesium/transforms`   | The function maps of a curvilinear frame: scaling, blends, bends, twists and corridors      |

The packages also install under their own names (`@cesium/core`, `@cesium/ui`, `@cesium/ion`, `@cesium/time`, `@cesium/frames`, `@cesium/crs`, `@cesium/measure`). Don't import them next to `cesium` in a browser bundle: that loads a second copy of the engine, which warns once in the console.

**`./internal` is unsupported.** `@cesium/core`, `@cesium/crs` and `@cesium/frames` each have an `./internal` entry. It holds what the packages import from one another. It is outside the stable API, not for applications, and it may change in any release. The `cesium` package has no such entry.

## Browsers and renderers

The engine draws with WebGPU only. A WebGL 2 renderer is planned and is not built yet, so a browser without WebGPU can't run it.

- Chrome and Edge: WebGPU since 113 on Windows (x86-64), macOS and ChromeOS. Android and Linux depend on the GPU and the version.
- Safari: WebGPU is on by default since Safari 26.
- Firefox: WebGPU since 141 on Windows, and on macOS in 145 and 147 (by macOS version). It is off by default on Linux and Android.

The engine is built and tested in Chrome and Edge. Results in other browsers aren't checked yet.

## Known issues

- **Intel integrated GPUs aren't tested.** Intel reports a hang with indirect draw calls on UHD 7xx and Iris Xe GPUs under Windows 11, and the engine draws with indirect draws by default. Results so far come from an NVIDIA RTX 3000 Ada laptop, an Apple M2 and one newer Intel adapter, with none from AMD.
- **The sky and glare figures are measured on an Apple M2 only.** Intel figures are owed.
- **The API can change** until beta.1, as said above.

## Examples

The repository's `examples/` folder holds the examples, among them a globe with design coordinates, a frames explorer, a night sky, real-time tracks, clipping and b-rep scenes, and a Slang shader playground. The repository is [github.com/CesiumGS/cesium](https://github.com/CesiumGS/cesium).

## Documentation

The repository's `docs/` folder holds the documentation:

- `docs/hosts/` is for applications that embed the engine: how a host loads the browser build, shows Cesium ion assets and installs a prerelease.
- `docs/design/` holds the design of each part of the engine.
- `docs/modules/` has notes on frames and trajectories, measuring, engineering frames, the observer and the builds.

## License

Apache 2.0. See [LICENSE.md](LICENSE.md).
