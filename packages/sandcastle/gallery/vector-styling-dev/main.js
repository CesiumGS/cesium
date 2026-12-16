import * as Cesium from "cesium";
import Sandcastle from "Sandcastle";

// To try other data, change these values.
const layeredTilesetUrl =
  "../../SampleData/Cesium3DTiles/Layers/geojson/tileset.json";
// Layers that start hidden; their tiles are requested once toggled on.
const initiallyHiddenLayers = ["Mixed SE"];
const modelsTilesetUrl =
  "../../SampleData/Cesium3DTiles/Layers/models/tileset.json";
// The feature property that holds the model url.
const modelProperty = "model";
// Model urls that match are drawn as models, and the rest as circles.
const modelPattern = "id=[0-9]*[05]$";
const mvtUrl = "https://demotiles.maplibre.org/tiles/{z}/{x}/{y}.pbf";
// The MVT feature property `_layer` holds the name of the feature's layer.
const mvtPolygonLayer = "countries";
const mvtLineLayer = "geolines";

const viewer = new Cesium.Viewer("cesiumContainer");
const scene = viewer.scene;
const logElement = document.getElementById("log");
const requestsElement = document.getElementById("requests");
const requests = { tiles: 0, models: 0 };

function showRequests() {
  requestsElement.textContent = `Tile requests: ${requests.tiles}, model requests: ${requests.models}`;
}

// Requests under the directory of the loaded tileset or tile url template are tile requests.
let tileDirectory;

function directoryOf(url) {
  return new URL(".", new URL(url.split("{")[0], window.location.href)).href;
}

const truckUrl = new URL(
  "../../SampleData/models/CesiumMilkTruck/CesiumMilkTruck.glb",
  window.location.href,
).href;
const balloonUrl = new URL(
  "../../SampleData/models/CesiumBalloon/CesiumBalloon.glb",
  window.location.href,
).href;

const options = {
  showStyle: true,
  models: true,
  terrain: false,
};

let source;

// A white halo below a point. Opaque layers are ordered by zIndex.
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

// A compiled style can't be changed, so compile a new one.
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

async function loadLayeredTileset() {
  reset();
  tileDirectory = directoryOf(layeredTilesetUrl);
  // Lines and polygons are draped on the globe and terrain; points are not clamped yet.
  const tileset = await Cesium.Cesium3DTileset.fromUrl(layeredTilesetUrl, {
    vectorGeoJson: true,
    heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
    scene: scene,
  });
  // Lines and polygons use Cesium3DTileStyle until VectorStyle has line and polygon symbolizers.
  tileset.style = new Cesium.Cesium3DTileStyle({
    color: {
      conditions: [
        ["${kind} === 'road'", "color('gold')"],
        ["${kind} === 'path'", "color('white')"],
        ["${kind} === 'fence'", "color('saddlebrown')"],
        ["${kind} === 'parcel'", "color('limegreen', 0.4)"],
        ["${kind} === 'water'", "color('dodgerblue', 0.6)"],
        ["${kind} === 'boundary'", "color('red', 0.3)"],
        ["true", "color('white')"],
      ],
    },
    lineWidth: {
      conditions: [
        ["${kind} === 'road'", "6.0"],
        ["${kind} === 'fence'", "3.0"],
        ["true", "2.0"],
      ],
    },
  });
  source = {
    primitive: scene.primitives.add(tileset),
    groups: [],
    styledLayers: [],
    createStyle: () =>
      new Cesium.VectorStyle({
        rules: [
          new Cesium.VectorStyleRule({
            condition: "${kind} === 'well'",
            symbolizers: modelOrCircle(
              { url: new Cesium.Resource({ url: balloonUrl }), scale: 3.0 },
              "color('dodgerblue')",
            ),
          }),
          new Cesium.VectorStyleRule({
            condition: "${kind} === 'hydrant'",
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

  viewer.zoomTo(
    tileset,
    new Cesium.HeadingPitchRange(0, -Cesium.Math.PI_OVER_TWO, 0),
  );
}

// Each point references its own model url.
async function loadReferencedModels() {
  reset();
  tileDirectory = directoryOf(modelsTilesetUrl);
  const tileset = await Cesium.Cesium3DTileset.fromUrl(modelsTilesetUrl, {
    vectorGeoJson: true,
  });
  source = {
    primitive: scene.primitives.add(tileset),
    groups: [],
    styledLayers: [],
    createStyle: () =>
      new Cesium.VectorStyle({
        rules: [
          new Cesium.VectorStyleRule({
            condition: `regExp('${modelPattern}').test(\${${modelProperty}})`,
            symbolizers: modelOrCircle(
              { url: `\${${modelProperty}}`, scale: 8.0 },
              "color('orange')",
            ),
          }),
          new Cesium.VectorStyleRule({
            symbolizers: [
              new Cesium.CircleSymbolizer({
                radius: 6,
                color: "color('orange')",
              }),
            ],
          }),
        ],
      }),
  };

  const layers = tileset.featureLayers;
  for (let i = 0; i < layers.length; i++) {
    const layer = layers.get(i);
    source.styledLayers.push(layer);
    addLayerToggle(layer);
    compile(layer);
  }

  viewer.zoomTo(tileset);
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
  provider.tileset.style = new Cesium.Cesium3DTileStyle({
    color: {
      conditions: [
        [`\${_layer} === '${mvtPolygonLayer}'`, "color('wheat')"],
        [`\${_layer} === '${mvtLineLayer}'`, "color('cyan')"],
        ["true", "color('white')"],
      ],
    },
    lineWidth: "2.0",
  });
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
    {
      text: "3D Tiles (layered GeoJSON content)",
      onselect: loadLayeredTileset,
    },
    { text: "3D Tiles (referenced models)", onselect: loadReferencedModels },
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
