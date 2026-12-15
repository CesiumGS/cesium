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
let useDepth = false; // Levels by geometric error, or by depth in the tree
let useRange = false; // A fixed level, or a range
let geometricError; // Used for a fixed geometric error
let minimumGeometricError; // Used for a geometric error range
let maximumGeometricError; // Used for a geometric error range
let depth; // Used for a fixed depth
let minimumDepth; // Used for a depth range
let maximumDepth; // Used for a depth range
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

  // The area is a region: the rectangle, between a minimum and a maximum height.
  // Use a height range that covers the entire model.
  const options = {
    area: new Cesium.BoundingRegion(rectangle, -1000.0, 10000.0),
    show: enableArea,
  };
  if (useDepth) {
    if (useRange) {
      options.minimumDepth = minimumDepth;
      options.maximumDepth = maximumDepth;
    } else {
      options.depth = depth;
    }
    area = Cesium.Cesium3DTilesetAreaSelection.fromDepth(options);
  } else {
    if (useRange) {
      options.minimumGeometricError = minimumGeometricError;
      options.maximumGeometricError = maximumGeometricError;
    } else {
      options.geometricError = geometricError;
    }
    area = Cesium.Cesium3DTilesetAreaSelection.fromGeometricError(options);
  }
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

// --- Sliders ---

// Geometric errors usually halve at each level, so geometric error sliders
// move over log2(geometricError) to space the levels evenly. Depth sliders
// move one whole level at a time.
function createSlider(text, onChange, isDepth) {
  const input = document.createElement("input");
  input.type = "range";
  input.step = isDepth ? "1" : "0.01";

  function toPosition(value) {
    return isDepth ? value : Math.log2(value);
  }
  function fromPosition(position) {
    return isDepth ? position : Math.pow(2.0, position);
  }

  const label = document.createElement("span");

  const row = document.createElement("div");
  row.appendChild(input);
  row.appendChild(label);
  document.getElementById("toolbar").appendChild(row);

  function updateLabel() {
    const value = isDepth ? String(slider.value) : slider.value.toPrecision(3);
    label.textContent = `${text} ${value}`;
  }

  const slider = {
    row: row,
    get value() {
      return fromPosition(Number(input.value));
    },
    // The browser clamps the value to the slider's range
    set value(value) {
      input.value = String(toPosition(value));
      updateLabel();
    },
    setRange: function (minimum, maximum) {
      input.min = String(toPosition(minimum));
      input.max = String(toPosition(maximum));
      updateLabel();
    },
  };

  input.addEventListener("input", function () {
    updateLabel();
    onChange(slider.value);
  });

  return slider;
}

// Shows only the sliders of the current mode
function showSliders(sliders) {
  function show(slider, visible) {
    slider.row.style.display = visible ? "block" : "none";
  }
  show(sliders.geometricError, !useDepth && !useRange);
  show(sliders.maximumGeometricError, !useDepth && useRange);
  show(sliders.minimumGeometricError, !useDepth && useRange);
  show(sliders.depth, useDepth && !useRange);
  show(sliders.minimumDepth, useDepth && useRange);
  show(sliders.maximumDepth, useDepth && useRange);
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

// Computes the ends of the depth sliders, with the root at depth 0 as in fromDepth.
// The top end skips the wrapper tiles. They draw nothing, so an area that stops
// on one would hide the whole model. The bottom end is the deepest tile.
function computeDepthRange() {
  let top = tileset.root;
  let minimum = 0;
  while (top.children.length === 1) {
    top = top.children[0];
    ++minimum;
  }

  let maximum = minimum;
  const stack = [{ tile: top, depth: minimum }];
  while (stack.length > 0) {
    const entry = stack.pop();
    maximum = Math.max(maximum, entry.depth);
    for (const child of entry.tile.children) {
      stack.push({ tile: child, depth: entry.depth + 1 });
    }
  }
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

  // After switching between 3D, 2D, and Columbus view, fly back to the tileset
  viewer.scene.morphComplete.addEventListener(function () {
    viewer.zoomTo(tileset);
  });

  // The home button flies to the tileset instead of the whole globe
  viewer.homeButton.viewModel.command.beforeExecute.addEventListener(
    function (event) {
      event.cancel = true;
      viewer.zoomTo(tileset);
    },
  );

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

  // The same for depth. Depth grows toward finer tiles, so the coarse end
  // of a depth range is its minimum, and its slider comes first.
  const depthSlider = createSlider(
    "Depth",
    function (value) {
      depth = value;
      updateArea();
    },
    true,
  );

  const minimumDepthSlider = createSlider(
    "Minimum depth",
    function (value) {
      minimumDepth = value;
      if (maximumDepth < value) {
        maximumDepth = value;
        maximumDepthSlider.value = value;
      }
      updateArea();
    },
    true,
  );

  const maximumDepthSlider = createSlider(
    "Maximum depth",
    function (value) {
      maximumDepth = value;
      if (minimumDepth > value) {
        minimumDepth = value;
        minimumDepthSlider.value = value;
      }
      updateArea();
    },
    true,
  );

  const depthRange = computeDepthRange();
  depthSlider.setRange(depthRange.minimum, depthRange.maximum);
  minimumDepthSlider.setRange(depthRange.minimum, depthRange.maximum);
  maximumDepthSlider.setRange(depthRange.minimum, depthRange.maximum);

  // Start at the middle depth, and the range two levels on each side of it.
  // Read back the clamped values.
  depthSlider.value = Math.round((depthRange.minimum + depthRange.maximum) / 2);
  depth = depthSlider.value;
  minimumDepthSlider.value = depth - 2;
  minimumDepth = minimumDepthSlider.value;
  maximumDepthSlider.value = depth + 2;
  maximumDepth = maximumDepthSlider.value;

  const sliders = {
    geometricError: fixedSlider,
    maximumGeometricError: maximumSlider,
    minimumGeometricError: minimumSlider,
    depth: depthSlider,
    minimumDepth: minimumDepthSlider,
    maximumDepth: maximumDepthSlider,
  };
  showSliders(sliders);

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
  const modes = [
    { text: "Fixed geometric error", useDepth: false, useRange: false },
    { text: "Geometric error range", useDepth: false, useRange: true },
    { text: "Fixed depth", useDepth: true, useRange: false },
    { text: "Depth range", useDepth: true, useRange: true },
  ];
  Sandcastle.addToolbarMenu(
    modes.map(function (mode) {
      return {
        text: mode.text,
        onselect: function () {
          useDepth = mode.useDepth;
          useRange = mode.useRange;
          showSliders(sliders);
          updateArea();
        },
      };
    }),
  );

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
