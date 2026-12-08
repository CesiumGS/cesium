import * as Cesium from "cesium";
import Sandcastle from "Sandcastle";

const viewer = new Cesium.Viewer("cesiumContainer", {
  terrain: Cesium.Terrain.fromWorldTerrain(),
  infoBox: false,
  selectionIndicator: false,
});

// The current state. Each control changes one value and calls updateArea().
let areaCenter; // Cartographic, in radians
let halfSizeMeters = 50.0;
let useRange = false; // A fixed geometric error, or a range
let geometricError; // Used when useRange is false
let minimumGeometricError; // Used when useRange is true
let maximumGeometricError; // Used when useRange is true
let enableArea = true; // Whether the area affects the tiles
let showOutline = true; // Whether the yellow outline is drawn

let tileset;
let area; // The current Cesium3DTilesetAreaSelection
let outline; // The yellow outline entity

// Replaces the area with one built from the current state, and moves the outline.
// Areas have no setters yet, so a change means removing the old area and adding a new one.
function updateArea() {
  if (!Cesium.defined(tileset) || !Cesium.defined(areaCenter)) {
    return;
  }
  if (Cesium.defined(area)) {
    tileset.areaSelections.remove(area);
  }

  // Convert meters to radians. Longitude lines get closer toward the poles,
  // so divide by cos(latitude) to keep the area square on the ground.
  const halfLatitude = halfSizeMeters / 6378137.0;
  const halfLongitude = halfLatitude / Math.cos(areaCenter.latitude);
  const rectangle = new Cesium.Rectangle(
    areaCenter.longitude - halfLongitude, // west
    areaCenter.latitude - halfLatitude, // south
    areaCenter.longitude + halfLongitude, // east
    areaCenter.latitude + halfLatitude, // north
  );

  // The area is a region: the rectangle, between the default minimum and maximum heights
  const options = {
    area: { rectangle: rectangle },
    show: enableArea,
  };
  if (useRange) {
    options.minimumGeometricError = minimumGeometricError;
    options.maximumGeometricError = maximumGeometricError;
  } else {
    options.geometricError = geometricError;
  }
  area = Cesium.Cesium3DTilesetAreaSelection.fromGeometricError(options);
  tileset.areaSelections.add(area);

  const positions = Cesium.Cartesian3.fromRadiansArray([
    rectangle.west,
    rectangle.south,
    rectangle.east,
    rectangle.south,
    rectangle.east,
    rectangle.north,
    rectangle.west,
    rectangle.north,
    rectangle.west,
    rectangle.south, // Back to the start to close the loop
  ]);

  if (!Cesium.defined(outline)) {
    // Yellow outline of the area, draped over the model
    outline = viewer.entities.add({
      show: showOutline,
      polyline: {
        positions: positions,
        clampToGround: true,
        width: 3,
        material: Cesium.Color.YELLOW,
      },
    });
  } else {
    outline.polyline.positions = positions;
  }
}

// --- Geometric error sliders ---

// Geometric errors usually halve at each level, so the sliders move over
// log2(geometricError) to space the levels evenly.
function createSlider(text, onChange) {
  const input = document.createElement("input");
  input.type = "range";
  input.step = "0.01";

  const label = document.createElement("span");

  const row = document.createElement("div");
  row.appendChild(input);
  row.appendChild(label);
  document.getElementById("toolbar").appendChild(row);

  function updateLabel() {
    label.textContent = `${text} ${slider.value.toPrecision(3)}`;
  }

  const slider = {
    row: row,
    get value() {
      return Math.pow(2.0, Number(input.value));
    },
    // The browser clamps the value to the slider's range
    set value(value) {
      input.value = String(Math.log2(value));
      updateLabel();
    },
    setRange: function (minimum, maximum) {
      input.min = String(Math.log2(minimum));
      input.max = String(Math.log2(maximum));
      updateLabel();
    },
  };

  input.addEventListener("input", function () {
    updateLabel();
    onChange(slider.value);
  });

  return slider;
}

function showSliders(fixedSlider, maximumSlider, minimumSlider) {
  fixedSlider.row.style.display = useRange ? "none" : "block";
  maximumSlider.row.style.display = useRange ? "block" : "none";
  minimumSlider.row.style.display = useRange ? "block" : "none";
}

// Computes the ends of the sliders from the tileset.
// The top end is just above the coarsest tile, where the whole model stops at one tile.
// The bottom end is just below the finest tile, where every tile in the area refines.
function computeSliderRange() {
  // Skip wrapper tiles with a single child, like the root of this tileset
  let top = tileset.root;
  while (top.children.length === 1) {
    top = top.children[0];
  }

  let finest = top.geometricError;
  const stack = [top];
  while (stack.length > 0) {
    const tile = stack.pop();
    if (tile.geometricError > 0.0 && tile.geometricError < finest) {
      finest = tile.geometricError;
    }
    stack.push(...tile.children);
  }

  const maximum = top.geometricError * 1.1;
  const minimum = Math.min(finest / 1.5, maximum / 2.0);
  return { minimum: minimum, maximum: maximum };
}

try {
  tileset = await Cesium.Cesium3DTileset.fromIonAssetId(40866);
  viewer.scene.primitives.add(tileset);
  viewer.zoomTo(tileset);
} catch (error) {
  console.log(`Error loading tileset: ${error}`);
}

if (Cesium.defined(tileset)) {
  // Give each tile a random color and draw its bounding volume, so the level of detail is visible
  tileset.debugColorizeTiles = true;
  tileset.debugShowBoundingVolume = true;

  // Fixed mode uses one slider. Range mode uses two that push each other,
  // so that the minimum stays at or below the maximum.
  const fixedSlider = createSlider("Geometric error", function (value) {
    geometricError = value;
    updateArea();
  });

  const maximumSlider = createSlider(
    "Maximum geometric error",
    function (value) {
      maximumGeometricError = value;
      if (minimumGeometricError > value) {
        minimumGeometricError = value;
        minimumSlider.value = value;
      }
      updateArea();
    },
  );

  const minimumSlider = createSlider(
    "Minimum geometric error",
    function (value) {
      minimumGeometricError = value;
      if (maximumGeometricError < value) {
        maximumGeometricError = value;
        maximumSlider.value = value;
      }
      updateArea();
    },
  );

  const range = computeSliderRange();
  fixedSlider.setRange(range.minimum, range.maximum);
  maximumSlider.setRange(range.minimum, range.maximum);
  minimumSlider.setRange(range.minimum, range.maximum);

  // Start at a geometric error of about a tenth of the area's size,
  // and the range two levels on each side of it. Read back the clamped values.
  fixedSlider.value = halfSizeMeters / 10.0;
  geometricError = fixedSlider.value;
  maximumSlider.value = geometricError * 4.0;
  maximumGeometricError = maximumSlider.value;
  minimumSlider.value = geometricError / 4.0;
  minimumGeometricError = minimumSlider.value;

  showSliders(fixedSlider, maximumSlider, minimumSlider);

  // Start with the area at the center of the tileset
  areaCenter = Cesium.Cartographic.fromCartesian(tileset.boundingSphere.center);
  updateArea();

  // Click on the model to move the area there
  const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
  handler.setInputAction(function (click) {
    const position = viewer.scene.pickPosition(click.position);
    if (!Cesium.defined(position)) {
      return;
    }
    areaCenter = Cesium.Cartographic.fromCartesian(position);
    updateArea();
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

  // The first option is the default and must match the initial state above
  Sandcastle.addToolbarMenu([
    {
      text: "Fixed geometric error",
      onselect: function () {
        useRange = false;
        showSliders(fixedSlider, maximumSlider, minimumSlider);
        updateArea();
      },
    },
    {
      text: "Geometric error range",
      onselect: function () {
        useRange = true;
        showSliders(fixedSlider, maximumSlider, minimumSlider);
        updateArea();
      },
    },
  ]);

  // Half the width of the area, in meters. The first option is the default.
  const sizes = [
    { text: "Medium area", meters: 50.0 },
    { text: "Small area", meters: 20.0 },
    { text: "Large area", meters: 100.0 },
  ];
  Sandcastle.addToolbarMenu(
    sizes.map(function (size) {
      return {
        text: size.text,
        onselect: function () {
          halfSizeMeters = size.meters;
          updateArea();
        },
      };
    }),
  );

  // Turns the area selection on and off. The outline stays, so the same
  // view can be compared with and without the area.
  Sandcastle.addToggleButton("Enable area", enableArea, function (checked) {
    enableArea = checked;
    area.show = checked;
  });

  Sandcastle.addToggleButton("Show outline", showOutline, function (checked) {
    showOutline = checked;
    outline.show = checked;
  });

  Sandcastle.addToggleButton(
    "Colorize tiles",
    tileset.debugColorizeTiles,
    function (checked) {
      tileset.debugColorizeTiles = checked;
    },
  );

  Sandcastle.addToggleButton(
    "Show tile volumes",
    tileset.debugShowBoundingVolume,
    function (checked) {
      tileset.debugShowBoundingVolume = checked;
    },
  );

  // Label each tile with its geometric error, to compare with the sliders
  Sandcastle.addToggleButton(
    "Show geometric error",
    tileset.debugShowGeometricError,
    function (checked) {
      tileset.debugShowGeometricError = checked;
    },
  );
}
