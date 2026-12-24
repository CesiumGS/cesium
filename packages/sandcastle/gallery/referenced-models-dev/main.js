import * as Cesium from "cesium";
import Sandcastle from "Sandcastle";

// To try other data, change these five values.
// A tileset whose point features name a glTF model in a property. Model urls
// are relative to the GeoJSON content that references them.
const tilesetUrl = "../../SampleData/Cesium3DTiles/Layers/models/tileset.json";
// The feature property that holds the model url.
const modelProperty = "model";
const modelScale = 8.0;
// Layers whose name contains one of these strings are hidden, and not loaded.
const hiddenLayers = [];
// Where to look, as [longitude, latitude, height] in degrees and meters, and
// the distance to view it from. When undefined, the whole tileset is shown.
const viewTarget = undefined;
const viewRange = 400.0;

const viewer = new Cesium.Viewer("cesiumContainer");
const logElement = document.getElementById("log");

// Features that reference a model are drawn as that model, and other point
// features as circles.
const style = new Cesium.VectorStyle({
  rules: [
    new Cesium.VectorStyleRule({
      condition: `\${${modelProperty}} !== undefined && \${${modelProperty}} !== ''`,
      symbolizers: [
        new Cesium.ModelSymbolizer({
          url: `\${${modelProperty}}`,
          scale: modelScale,
        }),
      ],
    }),
    new Cesium.VectorStyleRule({
      symbolizers: [
        new Cesium.CircleSymbolizer({ radius: 6, color: Cesium.Color.ORANGE }),
      ],
    }),
  ],
});

let tileset;
let groups = [];
let modelRequests = 0;
const modelUrls = new Set();

async function load() {
  for (const group of groups) {
    viewer.scene.primitives.remove(group);
  }
  groups = [];
  viewer.scene.primitives.remove(tileset);
  modelRequests = 0;
  modelUrls.clear();

  tileset = await Cesium.Cesium3DTileset.fromUrl(tilesetUrl, {
    vectorGeoJson: true,
  });
  for (let i = 0; i < tileset.featureLayers.length; i++) {
    const layer = tileset.featureLayers.get(i);
    if (hiddenLayers.some((name) => layer.name.includes(name))) {
      layer.show = false;
    } else {
      groups.push(viewer.scene.primitives.add(style.compile(layer)));
    }
  }
  viewer.scene.primitives.add(tileset);
  if (Cesium.defined(viewTarget)) {
    viewer.camera.lookAt(
      Cesium.Cartesian3.fromDegrees(
        viewTarget[0],
        viewTarget[1],
        viewTarget[2],
      ),
      new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-35), viewRange),
    );
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
  } else {
    viewer.zoomTo(tileset);
  }
}

// Models wait while their server has as many active requests as
// RequestScheduler allows. Turn throttling off to request every model at once.
Sandcastle.addToggleButton(
  "Throttle requests",
  Cesium.RequestScheduler.throttleRequests,
  function (checked) {
    Cesium.RequestScheduler.throttleRequests = checked;
  },
);
Sandcastle.addToolbarButton("Reload", load);

// A model requested more than once was unloaded and loaded again.
new PerformanceObserver(function (list) {
  for (const entry of list.getEntries()) {
    if (/\.(glb|gltf)(\?|$)/.test(entry.name)) {
      modelRequests++;
      modelUrls.add(entry.name);
    }
  }
  logElement.textContent = `Model requests completed: ${modelRequests} (${modelUrls.size} distinct)`;
}).observe({ type: "resource" });

load();
