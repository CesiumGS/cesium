import {
  Cartesian2,
  Cartesian3,
  Ellipsoid,
  Math as CesiumMath,
  getTimestamp,
} from "@cesium/core";
import {
  FeatureDetection,
  KeyboardEventModifier,
  MouseButton,
  ScreenSpaceTiltOrbitCameraController,
  ScreenSpaceZoomCameraController,
} from "../../../index.js";
import createCamera from "../../../../../Specs/createCamera.js";
import DomEventSimulator from "../../../../../Specs/DomEventSimulator.js";

describe("Scene/Controllers/ScreenSpaceCameraControllers", function () {
  const canvas = { clientWidth: 512, clientHeight: 384 };

  function createScene(camera) {
    return {
      canvas,
      camera,
      ellipsoid: Ellipsoid.WGS84,
    };
  }

  // Looks east, level with the ellipsoid surface.
  function createLevelCamera(height) {
    const camera = createCamera({ canvas });
    const position = Cartesian3.fromDegrees(-123.0, 44.0, height);
    const up = Ellipsoid.WGS84.geodeticSurfaceNormal(
      position,
      new Cartesian3(),
    );
    const direction = Cartesian3.normalize(
      Cartesian3.cross(Cartesian3.UNIT_Z, up, new Cartesian3()),
      new Cartesian3(),
    );
    camera.position = position;
    camera.direction = direction;
    camera.up = up;
    camera.right = Cartesian3.cross(direction, up, new Cartesian3());
    return camera;
  }

  function prepareUpdate(controller) {
    // Ensure a nonzero time step.
    controller._lastUpdateTime = getTimestamp() - 16.0;
  }

  describe("ScreenSpaceZoomCameraController", function () {
    function updateWithScroll(controller, camera) {
      controller._handleZoomPosition({ endPosition: new Cartesian2(10, 20) });
      controller._handleZoom(1.0);
      prepareUpdate(controller);
      controller.update(createScene(camera));
    }

    it("zooms toward the center of the screen by default", function () {
      const controller = new ScreenSpaceZoomCameraController();
      const pick = spyOn(controller, "pickWorldPosition").and.returnValue(
        undefined,
      );

      updateWithScroll(controller, createLevelCamera(100.0));

      expect(pick).toHaveBeenCalled();
      expect(pick.calls.mostRecent().args[1]).toEqual(
        new Cartesian2(canvas.clientWidth / 2.0, canvas.clientHeight / 2.0),
      );
    });

    it("zooms toward the pointer with usePointerPosition", function () {
      const controller = new ScreenSpaceZoomCameraController();
      controller.usePointerPosition = true;
      const pick = spyOn(controller, "pickWorldPosition").and.returnValue(
        undefined,
      );

      updateWithScroll(controller, createLevelCamera(100.0));

      expect(pick).toHaveBeenCalled();
      expect(pick.calls.mostRecent().args[1]).toEqual(new Cartesian2(10, 20));
    });

    describe("connected input events", function () {
      let element;
      let controller;

      beforeEach(function () {
        element = document.createElement("div");
        element.disableRootEvents = true;
        document.body.appendChild(element);
        if (FeatureDetection.supportsPointerEvents()) {
          spyOn(element, "setPointerCapture");
        }
      });

      afterEach(function () {
        controller.disconnectedCallback(element);
        document.body.removeChild(element);
      });

      function mouseEvent(type, position, shiftKey = false) {
        const rect = element.getBoundingClientRect();
        const options = {
          button: 1,
          clientX: rect.left + position.x,
          clientY: rect.top + position.y,
          pointerType: "mouse",
          shiftKey: shiftKey,
        };
        if (FeatureDetection.supportsPointerEvents()) {
          DomEventSimulator[`firePointer${type}`](element, options);
        } else {
          DomEventSimulator[`fireMouse${type}`](element, options);
        }
      }

      function expectScrollPick(options) {
        controller = new ScreenSpaceZoomCameraController(options);
        controller.usePointerPosition = true;
        const pick = spyOn(controller, "pickWorldPosition").and.returnValue(
          undefined,
        );
        controller.connectedCallback(element);
        mouseEvent("Move", new Cartesian2(10, 20));
        DomEventSimulator.fireWheel(element, { deltaY: -1 });
        prepareUpdate(controller);
        controller.update(createScene(createLevelCamera(100.0)));

        expect(pick).toHaveBeenCalled();
        expect(pick.calls.mostRecent().args[1]).toEqual(new Cartesian2(10, 20));
      }

      it("uses the mouse position for wheel zoom with default drag bindings", function () {
        expectScrollPick();
      });

      it("uses the mouse position for wheel zoom without drag bindings", function () {
        expectScrollPick({ dragInputs: [] });
      });

      it("preserves middle drag zoom and uses the drag start position", function () {
        controller = new ScreenSpaceZoomCameraController();
        controller.usePointerPosition = true;
        const pick = spyOn(controller, "pickWorldPosition").and.returnValue(
          undefined,
        );
        controller.connectedCallback(element);

        mouseEvent("Down", new Cartesian2(30, 40));
        mouseEvent("Move", new Cartesian2(30, 60));
        prepareUpdate(controller);
        controller.update(createScene(createLevelCamera(100.0)));

        expect(pick).toHaveBeenCalled();
        expect(pick.calls.mostRecent().args[1]).toEqual(new Cartesian2(30, 40));
        mouseEvent("Up", new Cartesian2(30, 60));
      });

      it("preserves drag bindings with modifiers", function () {
        controller = new ScreenSpaceZoomCameraController({
          dragInputs: [
            {
              button: MouseButton.MIDDLE,
              modifier: KeyboardEventModifier.SHIFT,
            },
          ],
        });
        controller.usePointerPosition = true;
        const pick = spyOn(controller, "pickWorldPosition").and.returnValue(
          undefined,
        );
        controller.connectedCallback(element);

        mouseEvent("Down", new Cartesian2(30, 40), true);
        mouseEvent("Move", new Cartesian2(30, 60), true);
        prepareUpdate(controller);
        controller.update(createScene(createLevelCamera(100.0)));

        expect(pick).toHaveBeenCalled();
        expect(pick.calls.mostRecent().args[1]).toEqual(new Cartesian2(30, 40));
        mouseEvent("Up", new Cartesian2(30, 60), true);
      });
    });

    it("zooms forward when nothing is picked below the ellipsoid's maximum radius", function () {
      // At 44 degrees latitude, the ellipsoid's surface is about 11 km below its maximum radius.
      const camera = createLevelCamera(100.0);
      expect(Cartesian3.magnitude(camera.positionWC)).toBeLessThan(
        Ellipsoid.WGS84.maximumRadius,
      );

      const controller = new ScreenSpaceZoomCameraController();
      controller.dampingEnabled = false;
      controller.pickWorldPosition = () => undefined;
      const start = Cartesian3.clone(camera.positionWC);
      const direction = Cartesian3.clone(camera.directionWC);

      updateWithScroll(controller, camera);

      const moved = Cartesian3.subtract(
        camera.positionWC,
        start,
        new Cartesian3(),
      );
      expect(Cartesian3.dot(moved, direction)).toBeGreaterThan(0.0);
    });

    describe("minimumZoomDistance", function () {
      const frameTime = 1000.0 / 60.0;

      // Scrolls for two seconds, then coasts, and returns the smallest signed distance remaining
      // to the target along the initial view direction. Negative means the camera passed the target.
      function zoomTowardTarget(minimumZoomDistance, wheelDelta) {
        const camera = createLevelCamera(100.0);
        const target = Cartesian3.add(
          camera.positionWC,
          Cartesian3.multiplyByScalar(
            camera.directionWC,
            1000.0,
            new Cartesian3(),
          ),
          new Cartesian3(),
        );

        const direction = Cartesian3.clone(camera.directionWC);
        const controller = new ScreenSpaceZoomCameraController();
        controller.minimumZoomDistance = minimumZoomDistance;
        controller.pickWorldPosition = (scene, windowPosition, result) =>
          Cartesian3.clone(target, result);
        const scene = createScene(camera);

        let closest = Number.POSITIVE_INFINITY;
        for (let i = 0; i < 600; i++) {
          if (i < 120 && i % 3 === 0) {
            controller._handleZoom(wheelDelta);
          }
          controller._lastUpdateTime = getTimestamp() - frameTime;
          controller.update(scene);
          const remaining = Cartesian3.subtract(
            target,
            camera.positionWC,
            new Cartesian3(),
          );
          closest = Math.min(closest, Cartesian3.dot(remaining, direction));
        }
        return closest;
      }

      it("does not zoom past the target with momentum", function () {
        const closest = zoomTowardTarget(0.0, 100.0);
        expect(closest).toBeGreaterThanOrEqual(0.0);
        expect(closest).toBeLessThan(10.0);
      });

      it("stops at the minimum zoom distance with momentum", function () {
        const closest = zoomTowardTarget(500.0, 100.0);
        expect(closest).toBeGreaterThanOrEqual(500.0 - CesiumMath.EPSILON3);
        expect(closest).toBeLessThan(510.0);
      });

      it("zooms out from inside the minimum zoom distance", function () {
        const camera = createLevelCamera(100.0);
        const target = Cartesian3.add(
          camera.positionWC,
          Cartesian3.multiplyByScalar(
            camera.directionWC,
            100.0,
            new Cartesian3(),
          ),
          new Cartesian3(),
        );
        const controller = new ScreenSpaceZoomCameraController();
        controller.minimumZoomDistance = 500.0;
        controller.dampingEnabled = false;
        controller.pickWorldPosition = (scene, windowPosition, result) =>
          Cartesian3.clone(target, result);

        controller._handleZoom(-1.0);
        prepareUpdate(controller);
        controller.update(createScene(camera));

        expect(Cartesian3.distance(camera.positionWC, target)).toBeGreaterThan(
          100.0,
        );
      });
      it("does not throw when the camera is at the target", function () {
        const camera = createLevelCamera(100.0);
        const target = Cartesian3.clone(camera.positionWC);
        const controller = new ScreenSpaceZoomCameraController();
        controller.pickWorldPosition = (scene, windowPosition, result) =>
          Cartesian3.clone(target, result);

        controller._handleZoom(-1.0);
        prepareUpdate(controller);

        expect(() => controller.update(createScene(camera))).not.toThrow();
      });
    });

    // Acceptance checks adapted from swissgeol-viewer-app PR #2069 (docs/camera-zoom.md).
    describe("approach limits", function () {
      // Runs a scripted zoom and returns the smallest signed distance remaining to the target
      // along the initial view direction, measured after every frame.
      function runZoom(options) {
        const {
          minimumZoomDistance = 0.0,
          wheelDelta = 100.0,
          frameTime = 1000.0 / 60.0,
          frames = 600,
          scrollFrames = 120,
          scrollEvery = 3,
          targetDistance = 1000.0,
          targetApproachPerFrame = 0.0,
          inertiaEnabled = false,
          dampingEnabled = true,
        } = options;

        const camera = createLevelCamera(100.0);
        const direction = Cartesian3.clone(camera.directionWC);
        const target = Cartesian3.add(
          camera.positionWC,
          Cartesian3.multiplyByScalar(
            direction,
            targetDistance,
            new Cartesian3(),
          ),
          new Cartesian3(),
        );
        const step = Cartesian3.multiplyByScalar(
          direction,
          -targetApproachPerFrame,
          new Cartesian3(),
        );

        const controller = new ScreenSpaceZoomCameraController();
        controller.minimumZoomDistance = minimumZoomDistance;
        controller.inertiaEnabled = inertiaEnabled;
        controller.dampingEnabled = dampingEnabled;
        controller.pickWorldPosition = (scene, windowPosition, result) =>
          Cartesian3.clone(target, result);
        const scene = createScene(camera);

        let closest = Number.POSITIVE_INFINITY;
        let crossed = false;
        const before = new Cartesian3();
        const after = new Cartesian3();
        for (let i = 0; i < frames; i++) {
          if (i < scrollFrames && i % scrollEvery === 0) {
            controller._handleZoom(wheelDelta);
          }
          // Simulates the picked surface moving toward the camera, e.g. terrain tiles refining.
          if (i < scrollFrames) {
            Cartesian3.add(target, step, target);
          }
          Cartesian3.subtract(target, camera.positionWC, before);
          controller._lastUpdateTime = getTimestamp() - frameTime;
          controller.update(scene);
          Cartesian3.subtract(target, camera.positionWC, after);
          // The controller must never carry the camera past the target it picked this frame.
          if (
            Cartesian3.dot(before, after) < 0.0 &&
            Cartesian3.magnitude(before) > minimumZoomDistance
          ) {
            crossed = true;
          }
          closest = Math.min(closest, Cartesian3.dot(after, direction));
        }
        return options.returnCrossed ? crossed : closest;
      }

      it("does not overshoot on a single very large scroll", function () {
        const closest = runZoom({ wheelDelta: 1.0e6, scrollFrames: 1 });
        expect(closest).toBeGreaterThanOrEqual(0.0);
      });

      it("does not overshoot with slow frames", function () {
        // 4 fps with continuous heavy scrolling.
        const closest = runZoom({
          frameTime: 250.0,
          frames: 80,
          scrollFrames: 40,
          scrollEvery: 1,
          wheelDelta: 1000.0,
        });
        expect(closest).toBeGreaterThanOrEqual(0.0);
      });

      it("does not overshoot with a single very long frame", function () {
        const closest = runZoom({
          frameTime: 5000.0,
          frames: 5,
          scrollFrames: 5,
          scrollEvery: 1,
          wheelDelta: 1000.0,
        });
        expect(closest).toBeGreaterThanOrEqual(0.0);
      });

      it("respects the minimum zoom distance with slow frames", function () {
        const closest = runZoom({
          minimumZoomDistance: 200.0,
          frameTime: 250.0,
          frames: 80,
          scrollFrames: 40,
          scrollEvery: 1,
          wheelDelta: 1000.0,
        });
        expect(closest).toBeGreaterThanOrEqual(200.0 - CesiumMath.EPSILON3);
      });

      it("does not overshoot with inertia enabled", function () {
        const closest = runZoom({ inertiaEnabled: true, wheelDelta: 1000.0 });
        expect(closest).toBeGreaterThanOrEqual(0.0);
      });

      it("does not overshoot with damping disabled", function () {
        const closest = runZoom({ dampingEnabled: false, wheelDelta: 1000.0 });
        expect(closest).toBeGreaterThanOrEqual(0.0);
      });

      it("does not overshoot when the picked surface moves toward the camera", function () {
        const crossed = runZoom({
          wheelDelta: 1000.0,
          targetApproachPerFrame: 1.0,
          frames: 300,
          returnCrossed: true,
        });
        expect(crossed).toBe(false);
      });

      it("does not zoom below the ellipsoid when nothing is picked", function () {
        const height = 1000.0;
        const camera = createCamera({ canvas });
        const position = Cartesian3.fromDegrees(-123.0, 44.0, height);
        const up = Ellipsoid.WGS84.geodeticSurfaceNormal(
          position,
          new Cartesian3(),
        );
        camera.position = position;
        camera.direction = Cartesian3.negate(up, new Cartesian3());
        camera.up = Cartesian3.clone(Cartesian3.UNIT_Z);
        camera.right = Cartesian3.normalize(
          Cartesian3.cross(camera.direction, camera.up, new Cartesian3()),
          new Cartesian3(),
        );
        camera.up = Cartesian3.cross(
          camera.right,
          camera.direction,
          new Cartesian3(),
        );

        const controller = new ScreenSpaceZoomCameraController();
        controller.pickWorldPosition = () => undefined;
        const scene = createScene(camera);

        let lowest = Number.POSITIVE_INFINITY;
        for (let i = 0; i < 300; i++) {
          if (i < 120) {
            controller._handleZoom(1000.0);
          }
          controller._lastUpdateTime = getTimestamp() - 1000.0 / 60.0;
          controller.update(scene);
          lowest = Math.min(
            lowest,
            Ellipsoid.WGS84.cartesianToCartographic(camera.positionWC).height,
          );
        }
        expect(lowest).toBeGreaterThanOrEqual(-CesiumMath.EPSILON3);
        expect(lowest).toBeLessThan(height);
      });
    });

    it("re-enabling discards zoom input and inertia", function () {
      const controller = new ScreenSpaceZoomCameraController();

      controller.enabled = false;
      controller._handleZoom(1.0);
      controller._zoomInputVelocity = 1.0;
      controller.zoomVelocity = 1.0;
      controller.enabled = true;

      expect(controller._scrollDelta).toBe(0.0);
      expect(controller._zoomInputVelocity).toBe(0.0);
      expect(controller.zoomVelocity).toBe(0.0);
    });

    it("setting enabled to its current value keeps inertia", function () {
      const controller = new ScreenSpaceZoomCameraController();
      controller.zoomVelocity = 1.0;

      controller.enabled = true;

      expect(controller.zoomVelocity).toBe(1.0);
    });
  });

  describe("ScreenSpaceTiltOrbitCameraController", function () {
    function updateWithDrag(controller, dx, dy) {
      const target = Cartesian3.fromDegrees(-123.0, 44.0, 0.0);
      controller.pickWorldPosition = (scene, windowPosition, result) =>
        Cartesian3.clone(target, result);
      controller._dragInputState = { isDragging: true };
      controller._dragDelta.x = dx;
      controller._dragDelta.y = dy;
      prepareUpdate(controller);
      controller.update(createScene(createLevelCamera(100.0)));
    }

    function getOrbitAndTiltAmounts(controller) {
      const orbit = spyOn(controller, "orbit");
      const tilt = spyOn(controller, "tilt");
      updateWithDrag(controller, 10.0, 5.0);
      return {
        orbit: orbit.calls.mostRecent().args[3],
        tilt: tilt.calls.mostRecent().args[3],
      };
    }

    it("orbits and tilts in the drag direction by default", function () {
      const controller = new ScreenSpaceTiltOrbitCameraController();

      const amounts = getOrbitAndTiltAmounts(controller);

      expect(amounts.orbit).toBeGreaterThan(0.0);
      expect(amounts.tilt).toBeGreaterThan(0.0);
    });

    it("a negative orbitMagnitude reverses the orbit direction", function () {
      const controller = new ScreenSpaceTiltOrbitCameraController();
      controller.orbitMagnitude = -2.0;

      const amounts = getOrbitAndTiltAmounts(controller);

      expect(amounts.orbit).toBeLessThan(0.0);
      expect(amounts.tilt).toBeGreaterThan(0.0);
    });

    it("a negative tiltMagnitude reverses the tilt direction", function () {
      const controller = new ScreenSpaceTiltOrbitCameraController();
      controller.tiltMagnitude = -2.0;

      const amounts = getOrbitAndTiltAmounts(controller);

      expect(amounts.orbit).toBeGreaterThan(0.0);
      expect(amounts.tilt).toBeLessThan(0.0);
    });

    it("negative magnitudes use a positive maximum speed when damping", function () {
      const controller = new ScreenSpaceTiltOrbitCameraController();
      controller.dampingEnabled = true;
      controller.orbitMagnitude = -2.0;
      controller.tiltMagnitude = -2.0;
      const smoothDamp = spyOn(CesiumMath, "smoothDamp").and.callThrough();

      expect(function () {
        updateWithDrag(controller, 10.0, 5.0);
      }).not.toThrow();

      expect(smoothDamp).toHaveBeenCalledTimes(2);
      for (const call of smoothDamp.calls.all()) {
        expect(call.args[4]).toBeGreaterThan(0.0);
      }
    });

    it("disabling cancels a drag in progress", function () {
      const controller = new ScreenSpaceTiltOrbitCameraController();
      controller._dragInputState = { isDragging: true };

      controller.enabled = false;

      expect(controller.isDragging).toBe(false);
    });

    it("re-enabling discards drag input and inertia", function () {
      const controller = new ScreenSpaceTiltOrbitCameraController();

      controller.enabled = false;
      controller._handleDrag({
        startPosition: new Cartesian2(0, 0),
        endPosition: new Cartesian2(10, 20),
      });
      controller.orbitVelocity = 1.0;
      controller.tiltVelocity = 1.0;
      controller.enabled = true;

      expect(controller._dragDelta).toEqual(Cartesian2.ZERO);
      expect(controller.orbitVelocity).toBe(0.0);
      expect(controller.tiltVelocity).toBe(0.0);
    });
  });
});
