import * as Cesium from "cesium";
import Sandcastle from "Sandcastle";

// Manual acceptance checks for ScreenSpaceZoomCameraController. Results are logged to the console;
// use "Report" for totals. To run all scenarios automatically with Playwright, see
// scripts/zoom-acceptance.js (npm start, then: node scripts/zoom-acceptance.js --headed).
//
// Sample Copilot (agent mode) prompt to run the Playwright checks in a visible browser window:
//
//   Run the camera zoom acceptance tests in scripts/zoom-acceptance.js with Playwright in a
//   headed browser window. Steps:
//   1. Run `npm run build-sandcastle` so the camera-zoom-acceptance-dev example is built.
//   2. Start the dev server with `npm start` as a background process and leave it running.
//      Wait until http://localhost:8080/ responds before continuing. Don't stop the server.
//   3. If Playwright's Chromium isn't installed, run `npx playwright install chromium`.
//   4. Run `node scripts/zoom-acceptance.js --headed` and wait for it to finish
//      (it takes several minutes).
//   5. Summarize the results as a table with one row per scenario showing the
//      overshoot count and underground frame count. Any nonzero overshoot is a controller bug.
//      For underground frames, compare the logged camera, terrain, and picked target heights
//      to say whether the cause is a bad pick or the controller passing its target.
//      Screenshots are in /tmp/zoom-*.png.
//   6. If a scenario fails because of a selector or timeout, fix the script and rerun it;
//      don't change the controller source without asking.

const viewer = new Cesium.Viewer("cesiumContainer", {
  terrain: Cesium.Terrain.fromWorldTerrain(),
});
const { scene, camera } = viewer;
const globe = scene.globe;
globe.depthTestAgainstTerrain = true;

// Replace the default zoom with the modular controllers.
scene.screenSpaceCameraController.enableInputs = false;
scene.screenSpaceCameraController.enableCollisionDetection = false;

viewer.addController(new Cesium.HybridScreenSpacePanCameraController());
viewer.addController(new Cesium.ScreenSpaceTiltOrbitCameraController());
const zoomController = new Cesium.ScreenSpaceZoomCameraController();
zoomController.usePointerPosition = true;
viewer.addController(zoomController);

// Pick terrain/tiles from the depth buffer, falling back to the ellipsoid.
function pickTerrain(scene, windowPosition, result) {
  if (scene.pickPositionSupported) {
    const position = scene.pickPosition(windowPosition, result);
    if (Cesium.defined(position)) {
      return position;
    }
  }
  const ray = scene.camera.getPickRay(windowPosition);
  return Cesium.defined(ray) ? scene.globe.pick(ray, scene, result) : undefined;
}
const defaultPick = zoomController.pickWorldPosition;

// Matterhorn
camera.setView({
  destination: Cesium.Cartesian3.fromDegrees(7.6586, 45.9763, 6500.0),
  orientation: {
    heading: 0.0,
    pitch: Cesium.Math.toRadians(-35.0),
  },
});

/* --- Overshoot tripwire --- */

// After each controller update, check whether the camera crossed the target it zoomed toward,
// or went below the terrain surface.
const before = new Cesium.Cartesian3();
const after = new Cesium.Cartesian3();
const target = new Cesium.Cartesian3();
let picked = false;
let overshoots = 0;
let underground = 0;

// Record the target picked this frame, and the camera's offset to it before the controller moves the camera.
function instrumentPick(pick) {
  return (scene, windowPosition, result) => {
    const position = pick(scene, windowPosition, result);
    picked = Cesium.defined(position);
    if (picked) {
      Cesium.Cartesian3.clone(position, target);
      Cesium.Cartesian3.subtract(target, scene.camera.positionWC, before);
    }
    return position;
  };
}
zoomController.pickWorldPosition = instrumentPick(pickTerrain);

scene.preUpdate.addEventListener(() => {
  picked = false;
});
scene.postUpdate.addEventListener(() => {
  if (!picked) {
    return;
  }
  Cesium.Cartesian3.subtract(target, camera.positionWC, after);
  const moved = Cesium.Cartesian3.distance(before, after);
  if (moved === 0.0) {
    return;
  }
  if (
    Cesium.Cartesian3.dot(before, after) < 0.0 &&
    Cesium.Cartesian3.magnitude(before) > zoomController.minimumZoomDistance
  ) {
    overshoots++;
    console.warn(
      `Overshoot #${overshoots}: moved ${moved.toFixed(2)} m, ` +
        `distance before ${Cesium.Cartesian3.magnitude(before).toFixed(2)} m`,
    );
  }

  const carto = camera.positionCartographic;
  const ground = globe.getHeight(carto);
  if (Cesium.defined(ground) && carto.height < ground) {
    underground++;
    const targetHeight =
      Cesium.Cartographic.fromCartesian(target)?.height ?? Number.NaN;
    console.warn(
      `Underground #${underground}: camera ${carto.height.toFixed(2)} m, ` +
        `terrain ${ground.toFixed(2)} m, picked target ${targetHeight.toFixed(2)} m`,
    );
  }
});

/* --- Slow frame simulation --- */

let slowFrameMs = 0;
scene.preRender.addEventListener(() => {
  if (slowFrameMs > 0) {
    const end = performance.now() + slowFrameMs;
    while (performance.now() < end) {
      // Busy-wait to stall the frame.
    }
  }
});

/* --- Toolbar --- */

Sandcastle.addToggleButton("Translucent globe", false, (checked) => {
  globe.translucency.enabled = checked;
  globe.translucency.frontFaceAlpha = 0.4;
  globe.translucency.backFaceAlpha = 0.4;
});

Sandcastle.addToggleButton("Pick terrain", true, (checked) => {
  zoomController.pickWorldPosition = instrumentPick(
    checked ? pickTerrain : defaultPick,
  );
});

Sandcastle.addToggleButton("Use pointer position", true, (checked) => {
  zoomController.usePointerPosition = checked;
});

Sandcastle.addToggleButton("Inertia", false, (checked) => {
  zoomController.inertiaEnabled = checked;
});

Sandcastle.addToggleButton("Damping", true, (checked) => {
  zoomController.dampingEnabled = checked;
});

Sandcastle.addToolbarMenu([
  { text: "Frame time: normal", onselect: () => (slowFrameMs = 0) },
  { text: "Frame time: +100 ms", onselect: () => (slowFrameMs = 100) },
  { text: "Frame time: +250 ms", onselect: () => (slowFrameMs = 250) },
  { text: "Frame time: +1000 ms", onselect: () => (slowFrameMs = 1000) },
]);

Sandcastle.addToolbarMenu([
  {
    text: "Minimum zoom distance: 0 m",
    onselect: () => (zoomController.minimumZoomDistance = 0.0),
  },
  {
    text: "Minimum zoom distance: 50 m",
    onselect: () => (zoomController.minimumZoomDistance = 50.0),
  },
  {
    text: "Minimum zoom distance: 500 m",
    onselect: () => (zoomController.minimumZoomDistance = 500.0),
  },
]);

Sandcastle.addToolbarButton("Reset counters", () => {
  overshoots = 0;
  underground = 0;
  console.log("Counters reset.");
});

Sandcastle.addToolbarButton("Report", () => {
  console.log(`Overshoots: ${overshoots}, underground frames: ${underground}`);
});
