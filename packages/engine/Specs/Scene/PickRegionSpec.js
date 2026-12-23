import {
  Cartesian2,
  Cartesian3,
  HeadingPitchRange,
  ShowGeometryInstanceAttribute,
} from "@cesium/core";
import { Cesium3DTileFeature, PickRegion } from "../../index.js";
import Cesium3DTilesTester from "../../../../Specs/Cesium3DTilesTester.js";
import createScene from "../../../../Specs/createScene.js";
import createCanvas from "../../../../Specs/createCanvas.js";
import loadAndZoomToModelAsync from "./Model/loadAndZoomToModelAsync.js";

describe("Scene/PickRegion", function () {
  describe("hideObjects", function () {
    const hideObjects = PickRegion._hideObjects;

    it("hides primitives and restores their previous visibility", function () {
      const shown = { show: true };
      const hidden = { show: false };
      const restore = hideObjects([shown, hidden, shown]);
      expect(shown.show).toBe(false);
      expect(hidden.show).toBe(false);
      restore();
      expect(shown.show).toBe(true);
      expect(hidden.show).toBe(false);
    });

    it("hides the primitive of a picked object", function () {
      const primitive = { show: true };
      const restore = hideObjects([{ primitive: primitive }]);
      expect(primitive.show).toBe(false);
      restore();
      expect(primitive.show).toBe(true);
    });

    it("hides a geometry instance through its show attribute", function () {
      const attributes = { show: ShowGeometryInstanceAttribute.toValue(true) };
      const primitive = {
        show: true,
        getGeometryInstanceAttributes: () => attributes,
      };
      const restore = hideObjects([{ primitive: primitive, id: "instance" }]);
      expect(attributes.show[0]).toBe(0);
      expect(primitive.show).toBe(true);
      restore();
      expect(attributes.show[0]).toBe(1);
    });

    it("ignores undefined entries and objects without visibility", function () {
      expect(hideObjects(undefined)).not.toThrow();
      expect(hideObjects([undefined, {}])).not.toThrow();
    });
  });

  describe("pickRegion", function () {
    function centerOf(scene) {
      return new Cartesian2(
        Math.floor(scene.canvas.clientWidth / 2),
        Math.floor(scene.canvas.clientHeight / 2),
      );
    }

    it("throws without windowPosition", function () {
      const fakeScene = {
        context: { colorBufferFloat: true },
        defaultView: {},
      };
      expect(function () {
        PickRegion.pickRegion(fakeScene, undefined);
      }).toThrowDeveloperError();
    });

    it("returns undefined when float color attachments are unsupported", function () {
      const fakeScene = {
        canvas: { clientWidth: 1, clientHeight: 1 },
        drawingBufferWidth: 1,
        drawingBufferHeight: 1,
        context: { colorBufferFloat: false },
        defaultView: {},
      };
      expect(
        PickRegion.pickRegion(fakeScene, new Cartesian2(0.0, 0.0)),
      ).toBeUndefined();
      expect(fakeScene.defaultView.snapFramebuffer).toBeUndefined();
    });

    it("returns no hits for an empty scene", function () {
      const scene = createScene();
      try {
        if (!scene.frameState.context.colorBufferFloat) {
          return;
        }
        scene.renderForSpecs();
        expect(scene.pickRegion(centerOf(scene))).toEqual([]);
      } finally {
        scene.destroyForSpecs();
      }
    });

    it("returns every pixel of a model with depth and position from the same render", async function () {
      const scene = createScene({ canvas: createCanvas(64, 64) });
      try {
        if (!scene.frameState.context.colorBufferFloat) {
          return;
        }
        const model = await loadAndZoomToModelAsync(
          { url: "./Data/Models/glTF-2.0/BoxTextured/glTF/BoxTextured.gltf" },
          scene,
        );
        const center = centerOf(scene);
        const hits = scene.pickRegion(center, { width: 5 });
        expect(hits.length).toBe(25);
        expect(hits[0].windowPosition).toEqual(center);

        const camera = scene.camera;
        const toHit = new Cartesian3();
        for (const hit of hits) {
          expect(hit.object.primitive).toBe(model);
          expect(hit.isEdge).toBe(false);
          expect(Math.abs(hit.windowPosition.x - center.x)).toBeLessThanOrEqual(
            2,
          );
          expect(Math.abs(hit.windowPosition.y - center.y)).toBeLessThanOrEqual(
            2,
          );
          expect(
            Cartesian3.distance(hit.position, model.boundingSphere.center),
          ).toBeLessThanOrEqual(model.boundingSphere.radius * 1.01);
          Cartesian3.subtract(hit.position, camera.positionWC, toHit);
          expect(Cartesian3.dot(toHit, camera.directionWC)).toEqualEpsilon(
            hit.depth,
            hit.depth * 1e-4,
          );
        }
      } finally {
        scene.destroyForSpecs();
      }
    });

    it("reports edges in SURFACES_ONLY mode", async function () {
      const scene = createScene({ canvas: createCanvas(64, 64) });
      try {
        if (!scene.frameState.context.colorBufferFloat) {
          return;
        }
        await loadAndZoomToModelAsync(
          {
            url: "./Data/Models/glTF-2.0/EdgeVisibility/glTF-Binary/EdgeVisibility.glb",
          },
          scene,
        );
        const hits = scene.pickRegion(centerOf(scene), { width: 25 });
        expect(hits.some((hit) => hit.isEdge)).toBe(true);
        expect(hits.some((hit) => !hit.isEdge)).toBe(true);
      } finally {
        scene.destroyForSpecs();
      }
    });

    it("measures the region in window pixels when the drawing buffer is scaled", async function () {
      const canvas = createCanvas(64, 64);
      canvas.style.width = "32px";
      canvas.style.height = "32px";
      const scene = createScene({ canvas: canvas });
      try {
        if (!scene.frameState.context.colorBufferFloat) {
          return;
        }
        await loadAndZoomToModelAsync(
          { url: "./Data/Models/glTF-2.0/BoxTextured/glTF/BoxTextured.gltf" },
          scene,
        );
        const center = centerOf(scene);
        // 3 window pixels at a scale of 2 is 6 drawing-buffer pixels, rounded up to 7.
        const hits = scene.pickRegion(center, { width: 3 });
        expect(hits.length).toBe(49);
        for (const hit of hits) {
          expect(Math.abs(hit.windowPosition.x - center.x)).toBeLessThanOrEqual(
            1.5,
          );
          expect(Math.abs(hit.windowPosition.y - center.y)).toBeLessThanOrEqual(
            1.5,
          );
        }
      } finally {
        scene.destroyForSpecs();
      }
    });

    it("sees through an excluded model and restores its visibility", async function () {
      const scene = createScene({ canvas: createCanvas(64, 64) });
      try {
        if (!scene.frameState.context.colorBufferFloat) {
          return;
        }
        const model = await loadAndZoomToModelAsync(
          { url: "./Data/Models/glTF-2.0/BoxTextured/glTF/BoxTextured.gltf" },
          scene,
        );
        const center = centerOf(scene);
        expect(scene.pickRegion(center, { exclude: [model] })).toEqual([]);
        expect(model.show).toBe(true);
        expect(scene.pickRegion(center).length).toBeGreaterThan(0);
      } finally {
        scene.destroyForSpecs();
      }
    });

    it("sees through excluded tileset features and restores their visibility", async function () {
      const scene = createScene();
      try {
        if (!scene.frameState.context.colorBufferFloat) {
          return;
        }
        const center = Cartesian3.fromRadians(-1.31968, 0.698874);
        scene.camera.lookAt(center, new HeadingPitchRange(0.0, -1.57, 15.0));
        await Cesium3DTilesTester.loadTileset(
          scene,
          "Data/Cesium3DTiles/Batched/BatchedWithBatchTable/tileset.json",
        );
        const windowPosition = centerOf(scene);
        const hits = scene.pickRegion(windowPosition);
        expect(hits.length).toBeGreaterThan(0);
        const feature = hits[0].object;
        expect(feature).toBeInstanceOf(Cesium3DTileFeature);

        const excludedHits = scene.pickRegion(windowPosition, {
          exclude: [feature],
        });
        expect(excludedHits.some((hit) => hit.object === feature)).toBe(false);
        expect(feature.show).toBe(true);
      } finally {
        scene.destroyForSpecs();
      }
    });
  });
});
