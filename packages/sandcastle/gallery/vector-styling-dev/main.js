import * as Cesium from "cesium";
import Sandcastle from "Sandcastle";

// To try other data, change these values.
// Alternative: "../../SampleData/Cesium3DTiles/Layers/models/tileset.json" with modelScale 8.0.
const tilesetUrl = "../../SampleData/Cesium3DTiles/Layers/geojson/tileset.json";
// Hidden until toggled on.
const initiallyHiddenLayers = ["Mixed SE"];
// Feature property holding the model url.
const modelProperty = "model";
// Model urls to draw, e.g. "id=[0-9]*[05]$"; other points are circles.
const modelPattern = ".*";
const modelScale = 3.0;
// [longitude, latitude, height] to look at; if undefined, zooms to the tileset.
const viewTarget = undefined;
const viewRange = 400.0;
const mvtUrl = "https://demotiles.maplibre.org/tiles/{z}/{x}/{y}.pbf";
// Line and polygon colors by layer name.
const layerColors = {
  "Lines NE": "gold",
  "Polygons SW": "rgba(50, 205, 50, 0.5)",
  "Mixed SE": "rgba(30, 144, 255, 0.6)",
  countries: "wheat",
  geolines: "cyan",
};
const defaultLayerColor = "rgba(255, 255, 255, 0.5)";
const lineWidth = 3.0;

const viewer = new Cesium.Viewer("cesiumContainer");
const scene = viewer.scene;
const logElement = document.getElementById("log");
const requestsElement = document.getElementById("requests");
const requests = { tiles: 0, models: 0 };

function showRequests() {
  requestsElement.textContent = `Tile requests: ${requests.tiles}, model requests: ${requests.models}`;
}

// Requests under this directory count as tile requests.
let tileDirectory;

function directoryOf(url) {
  return new URL(".", new URL(url.split("{")[0], window.location.href)).href;
}

const truckUrl = new URL(
  "../../SampleData/models/CesiumMilkTruck/CesiumMilkTruck.glb",
  window.location.href,
).href;

const options = {
  showStyle: true,
  models: true,
  terrain: false,
};

let source;

// VectorStyle has no line or polygon symbolizers yet.
function createLayerStyle() {
  const defaultColor = Cesium.Color.fromCssColorString(defaultLayerColor);
  const colors = new Map(
    Object.entries(layerColors).map(([name, color]) => [
      name,
      Cesium.Color.fromCssColorString(color),
    ]),
  );
  // The styling language cannot read a feature's layer.
  const evaluate = (feature, result) =>
    Cesium.Color.clone(
      colors.get(feature.featureLayer?.name) ?? defaultColor,
      result,
    );
  return new Cesium.Cesium3DTileStyle({
    color: { evaluate, evaluateColor: evaluate },
    lineWidth: lineWidth,
  });
}

// Opaque layers are drawn in zIndex order.
function haloAndPoint(color) {
  return [
    new Cesium.SymbologyLayer({
      zIndex: -1,
      blendOption: Cesium.BlendOption.OPAQUE,
      symbolizers: [
        new Cesium.CircleSymbolizer({ radius: 12, color: "color('white')" }),
      ],
    }),
    new Cesium.SymbologyLayer({
      blendOption: Cesium.BlendOption.OPAQUE,
      symbolizers: [
        new Cesium.CircleSymbolizer({
          radius: 7,
          color: color,
          outlineColor: "color('black')",
          outlineWidth: 1,
        }),
      ],
    }),
  ];
}

function modelOrCircle(modelOptions, color) {
  return options.models
    ? [new Cesium.ModelSymbolizer(modelOptions)]
    : [new Cesium.CircleSymbolizer({ radius: 6, color: color })];
}

function addLayerToggle(layer) {
  Sandcastle.addToggleButton(
    layer.name,
    layer.show,
    function (checked) {
      layer.show = checked;
    },
    "layerToggles",
  );
}

function compile(layer) {
  const group = source.createStyle().compile(layer);
  group.show = options.showStyle;
  scene.primitives.add(group);
  source.groups.push(group);
  return group;
}

// Compiled styles are immutable.
function restyle() {
  for (const group of source.groups) {
    scene.primitives.remove(group);
  }
  source.groups = [];
  for (const layer of source.styledLayers) {
    compile(layer);
  }
}

function reset() {
  if (Cesium.defined(source)) {
    for (const group of source.groups) {
      scene.primitives.remove(group);
    }
    if (Cesium.defined(source.primitive)) {
      scene.primitives.remove(source.primitive);
    }
  }
  source = undefined;
  tileDirectory = undefined;
  requests.tiles = 0;
  requests.models = 0;
  showRequests();
  document.getElementById("layerToggles").innerHTML = "";
  logElement.textContent = "Click a point to see its properties.";
}

async function loadGeoJson() {
  reset();
  source = {
    groups: [],
    styledLayers: [],
    createStyle: () =>
      new Cesium.VectorStyle({
        rules: [
          new Cesium.VectorStyleRule({
            condition: "${kind} === 'vehicle'",
            symbolizers: modelOrCircle(
              {
                url: new Cesium.Resource({ url: truckUrl }),
                heading: "radians(${heading})",
                scale: 2.0,
              },
              "color('orange')",
            ),
          }),
          new Cesium.VectorStyleRule({
            condition: "${kind} === 'station'",
            symbologyLayers: haloAndPoint("color('crimson')"),
          }),
          new Cesium.VectorStyleRule({
            condition: "${kind} === 'tree'",
            symbolizers: [
              new Cesium.CircleSymbolizer({
                radius: "3.0 + ${height} / 4.0",
                color: "color('forestgreen', 0.7)",
              }),
            ],
          }),
          new Cesium.VectorStyleRule({
            symbolizers: [
              new Cesium.CircleSymbolizer({
                radius: 4,
                color: "color('gray')",
              }),
            ],
          }),
        ],
      }),
  };

  const kinds = ["station", "tree", "tree", "hydrant"];
  const vehicles = [];
  const places = [];
  for (let row = 0; row < 12; row++) {
    for (let column = 0; column < 12; column++) {
      const i = row * 12 + column;
      const vehicle = (row + column) % 5 === 0;
      const kind = vehicle ? "vehicle" : kinds[i % kinds.length];
      (vehicle ? vehicles : places).push({
        type: "Feature",
        properties: {
          name: `${kind} ${i}`,
          kind: kind,
          height: (i * 7) % 20,
          heading: (i * 36) % 360,
        },
        geometry: {
          type: "Point",
          coordinates: [-75.5985 + column * 0.0004, 40.0375 + row * 0.0003, 2],
        },
      });
    }
  }

  for (const { name, features } of [
    { name: "Vehicles", features: vehicles },
    { name: "Places", features: places },
  ]) {
    const provider = Cesium.GeoJsonFeatureLayerProvider.fromGeoJson(
      { type: "FeatureCollection", features: features },
      { name: name },
    );
    const layer = provider.featureLayers.get(0);
    source.styledLayers.push(layer);
    addLayerToggle(layer);
    compile(layer);
  }

  viewer.camera.flyTo({
    destination: Cesium.Cartesian3.fromDegrees(-75.5963, 40.0352, 250),
    orientation: {
      heading: 0.0,
      pitch: Cesium.Math.toRadians(-40),
    },
    duration: 0.0,
  });
}

async function loadTileset() {
  reset();
  tileDirectory = directoryOf(tilesetUrl);
  // Points are not clamped.
  const tileset = await Cesium.Cesium3DTileset.fromUrl(tilesetUrl, {
    vectorGeoJson: true,
    heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
    scene: scene,
  });
  tileset.style = createLayerStyle();
  source = {
    primitive: scene.primitives.add(tileset),
    groups: [],
    styledLayers: [],
    createStyle: () =>
      new Cesium.VectorStyle({
        rules: [
          new Cesium.VectorStyleRule({
            condition: `\${${modelProperty}} !== undefined && regExp('${modelPattern}').test(\${${modelProperty}})`,
            symbolizers: modelOrCircle(
              { url: `\${${modelProperty}}`, scale: modelScale },
              "color('dodgerblue')",
            ),
          }),
          new Cesium.VectorStyleRule({
            symbologyLayers: haloAndPoint("color('crimson')"),
          }),
        ],
      }),
  };

  const layers = tileset.featureLayers;
  for (let i = 0; i < layers.length; i++) {
    const layer = layers.get(i);
    layer.show = !initiallyHiddenLayers.includes(layer.name);
    source.styledLayers.push(layer);
    addLayerToggle(layer);
    compile(layer);
  }

  if (Cesium.defined(viewTarget)) {
    viewer.camera.lookAt(
      Cesium.Cartesian3.fromDegrees(
        viewTarget[0],
        viewTarget[1],
        viewTarget[2],
      ),
      new Cesium.HeadingPitchRange(
        0.0,
        Cesium.Math.toRadians(-35.0),
        viewRange,
      ),
    );
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
  } else {
    viewer.zoomTo(tileset);
  }
}

// MVT layers are added as their tiles load.
async function loadMvt() {
  reset();
  tileDirectory = directoryOf(mvtUrl);
  const provider = await Cesium.MVTDataProvider.fromUrl(mvtUrl, {
    maxZoom: 6,
    heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
    scene: scene,
  });
  provider.tileset.style = createLayerStyle();
  source = {
    primitive: scene.primitives.add(provider),
    groups: [],
    styledLayers: [],
    createStyle: () =>
      new Cesium.VectorStyle({
        rules: [
          new Cesium.VectorStyleRule({
            symbolizers: [
              new Cesium.CircleSymbolizer({
                radius: 6,
                color: "color('dodgerblue')",
                outlineColor: "color('white')",
                outlineWidth: 2,
              }),
            ],
          }),
        ],
      }),
  };

  const currentSource = source;
  function onLayerAdded(layer) {
    if (source !== currentSource) {
      return;
    }
    source.styledLayers.push(layer);
    addLayerToggle(layer);
    compile(layer);
  }
  const layers = provider.featureLayers;
  for (let i = 0; i < layers.length; i++) {
    onLayerAdded(layers.get(i));
  }
  layers.layerAdded.addEventListener(onLayerAdded);

  viewer.camera.flyTo({
    destination: Cesium.Cartesian3.fromDegrees(10.0, 48.0, 6.0e6),
    duration: 0.0,
  });
}

Sandcastle.addToolbarMenu(
  [
    { text: "GeoJSON", onselect: loadGeoJson },
    { text: "3D Tiles", onselect: loadTileset },
    { text: "Mapbox Vector Tiles", onselect: loadMvt },
  ],
  "sourceMenu",
);

Sandcastle.addToggleButton(
  "Style",
  options.showStyle,
  function (checked) {
    options.showStyle = checked;
    for (const group of source?.groups ?? []) {
      group.show = checked;
    }
  },
  "styleToggles",
);
Sandcastle.addToggleButton(
  "Draw models",
  options.models,
  function (checked) {
    options.models = checked;
    restyle();
  },
  "styleToggles",
);
Sandcastle.addToggleButton(
  "Terrain",
  options.terrain,
  async function (checked) {
    options.terrain = checked;
    viewer.terrainProvider = checked
      ? await Cesium.createWorldTerrainAsync()
      : new Cesium.EllipsoidTerrainProvider();
  },
  "styleToggles",
);

const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
handler.setInputAction(function (movement) {
  const picked = scene.pick(movement.position);
  if (!Cesium.defined(picked)) {
    logElement.textContent = "Click a point to see its properties.";
    return;
  }
  const properties = {};
  if (typeof picked.getPropertyIds === "function") {
    for (const id of picked.getPropertyIds()) {
      properties[id] = picked.getProperty(id);
    }
  } else if (Cesium.defined(picked.properties)) {
    Object.assign(properties, picked.properties);
  }
  logElement.textContent = JSON.stringify(properties, undefined, 2);
}, Cesium.ScreenSpaceEventType.LEFT_CLICK);

new PerformanceObserver(function (list) {
  for (const entry of list.getEntries()) {
    if (/\.(glb|gltf)(\?|$)/.test(entry.name)) {
      requests.models++;
    } else if (
      Cesium.defined(tileDirectory) &&
      entry.name.startsWith(tileDirectory)
    ) {
      requests.tiles++;
    }
  }
  showRequests();
}).observe({ type: "resource" });
